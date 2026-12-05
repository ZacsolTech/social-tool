"""Keeps jobs and uploads across restarts and deploys.

Each job's state is pickled to `state.pkl` in its own folder (uploads: `<id>.state` next to the file), written
atomically. The tools' files already live under DATA_DIR, so with DATA_DIR on a persistent disk (a Railway
Volume mounted at /.tmp) a restart loses nothing: finished work stays downloadable and editable, and work that
was in progress is queued again from its last saved step (a transcript is never transcribed twice).

When saving happens:
  * at once on important changes (a job submitted, finished, failed or cancelled; an upload completed);
  * every few seconds by a background saver, for jobs that are working or were used through the API in the
    last minute (so edits such as a changed transcript are kept). Unchanged state is not written again;
  * a final time when the server shuts down.

Only this module knows how state is stored: moving to Redis or Postgres later means changing it, not the tools.
"""

from __future__ import annotations

import hashlib
import logging
import os
import pickle
import threading
import time
import weakref
from collections.abc import Callable, Iterable
from dataclasses import MISSING, fields, is_dataclass
from pathlib import Path
from typing import Any

log = logging.getLogger("uvicorn.error")

FORMAT = 1
STATE = "state.pkl"              # a job's saved state, inside the job's folder
SAVE_EVERY_SEC = 5.0
RECENT_SEC = 60.0                # a job used through the API is watched for changes this long afterwards

closing = False                  # set while the server shuts down: no new work is accepted


class Store:
    """Saves the objects of one registry (a tool's `_jobs`, or the uploads) to disk."""

    def __init__(self, kind: str, registry: dict[str, Any], path_of: Callable[[str], Path], *,
                 transient: dict[str, Callable[[], Any]] | None = None, heavy: Iterable[str] = (),
                 active: Callable[[Any], bool] = lambda _o: False, guard: Callable[[Any], Any] | None = None):
        self.kind = kind
        self.registry = registry
        self.path_of = path_of
        self.transient = transient or {}       # not saved; made new on load (locks, events)
        self.heavy = tuple(heavy)              # big fields saved to their own file only when they change
        self.active = active
        self.guard = guard                     # lock to hold while reading an object, if it has one
        self._touched: dict[str, float] = {}
        self._digest: dict[str, bytes] = {}
        self._heavy_saved: dict[tuple[str, str], weakref.ref | None] = {}
        self._io = threading.Lock()

    # ------------------------------------------------------------ saving

    def touch(self, oid: str) -> None:
        """The object was used (and maybe changed): the saver looks at it for the next minute."""
        self._touched[oid] = time.monotonic()

    def save(self, obj: Any) -> bool:
        """Write the object now if it changed since the last save. Never raises."""
        if not enabled():
            return False
        oid = obj.id
        path = self.path_of(oid)
        try:
            if not path.parent.exists() or self.registry.get(oid) is not obj:
                return False             # deleted meanwhile: don't bring it back
            data = self._dump(obj)
            digest = hashlib.blake2b(data, digest_size=16).digest()
            with self._io:
                for name in self.heavy:
                    self._save_heavy(obj, path, name)
                if self._digest.get(oid) == digest and path.exists():
                    return False
                _write(path, data)
                self._digest[oid] = digest
            return True
        except Exception as e:  # noqa: BLE001
            log.warning("could not save %s %s: %s", self.kind, oid, e)
            return False

    def _dump(self, obj: Any) -> bytes:
        """The object's fields without the transient and heavy ones, pickled. Retried if a worker changes a
        dict while it's being read."""
        skip = set(self.transient) | set(self.heavy)

        def dump() -> bytes:
            state = {k: v for k, v in vars(obj).items() if k not in skip}
            return pickle.dumps((FORMAT, type(obj), state), protocol=pickle.HIGHEST_PROTOCOL)

        for attempt in range(5):
            try:
                if self.guard is not None:
                    with self.guard(obj):
                        return dump()
                return dump()
            except RuntimeError:         # "dictionary changed size during iteration"
                if attempt == 4:
                    raise
                time.sleep(0.01)
        raise AssertionError("unreachable")

    def _save_heavy(self, obj: Any, path: Path, name: str) -> None:
        value = getattr(obj, name, None)
        file = path.with_name(f"{path.stem}.{name}.pkl")
        key = (obj.id, name)
        ref = self._heavy_saved.get(key)
        if value is None:
            if ref is not None or file.exists():
                file.unlink(missing_ok=True)
            self._heavy_saved[key] = None
            return
        if ref is not None and ref() is value and file.exists():
            return                       # this exact object is already on disk
        _write(file, pickle.dumps(value, protocol=pickle.HIGHEST_PROTOCOL))
        try:
            self._heavy_saved[key] = weakref.ref(value)
        except TypeError:                # not weak-referenceable: save it every time it's looked at
            self._heavy_saved[key] = None

    def forget(self, oid: str) -> None:
        """The object is gone: drop its bookkeeping (and its state file when it isn't inside a deleted folder)."""
        self._touched.pop(oid, None)
        self._digest.pop(oid, None)
        for key in [k for k in self._heavy_saved if k[0] == oid]:
            self._heavy_saved.pop(key, None)
        path = self.path_of(oid)
        path.unlink(missing_ok=True)
        for name in self.heavy:
            path.with_name(f"{path.stem}.{name}.pkl").unlink(missing_ok=True)

    def due(self) -> list[Any]:
        """Objects the background saver should look at now."""
        now = time.monotonic()
        for oid, t in list(self._touched.items()):
            if now - t > RECENT_SEC:
                self._touched.pop(oid, None)
        return [o for oid, o in list(self.registry.items()) if oid in self._touched or self.active(o)]

    def save_all(self) -> int:
        return sum(self.save(o) for o in list(self.registry.values()))

    # ------------------------------------------------------------ loading

    def load(self, paths: Iterable[Path]) -> list[Any]:
        """Objects saved at these paths. A file that can't be read (damaged, or from code that changed too much)
        is skipped: its folder is removed by the usual 24 h cleanup."""
        out = []
        for path in paths:
            try:
                fmt, cls, state = pickle.loads(path.read_bytes())
                if fmt != FORMAT:
                    continue
                obj = cls.__new__(cls)
                obj.__dict__.update(state)
                for name, make in self.transient.items():
                    setattr(obj, name, make())
                for name in self.heavy:
                    file = path.with_name(f"{path.stem}.{name}.pkl")
                    value = None
                    if file.exists():
                        try:
                            value = pickle.loads(file.read_bytes())
                        except Exception as e:  # noqa: BLE001
                            log.warning("could not read %s of %s %s: %s", name, self.kind, path.parent.name, e)
                    setattr(obj, name, value)
                    if value is not None:
                        try:
                            self._heavy_saved[(obj.id, name)] = weakref.ref(value)
                        except TypeError:
                            pass
                fill_defaults(obj)
                out.append(obj)
            except Exception as e:  # noqa: BLE001
                log.warning("could not restore %s from %s: %s", self.kind, path, e)
        return out


def job_store(kind: str, registry: dict[str, Any], jobs_dir: Callable[[], Path], active: tuple[str, ...], *,
              transient: dict[str, Callable[[], Any]] | None = None, heavy: Iterable[str] = (),
              guard: Callable[[Any], Any] | None = None) -> Store:
    """A Store for a tool whose jobs each have a folder `jobs_dir()/<id>` and a `state` attribute."""
    return register(Store(kind, registry, lambda jid: jobs_dir() / jid / STATE,
                          transient={"cancel": threading.Event, **(transient or {})}, heavy=heavy,
                          active=lambda j: j.state in active, guard=guard))


def load_jobs(store: Store, jobs_dir: Path) -> list[Any]:
    """The jobs saved in jobs_dir, oldest first (the order they were queued in)."""
    if not enabled() or not jobs_dir.exists():
        return []
    jobs = [j for j in store.load(sorted(jobs_dir.glob(f"*/{STATE}"))) if Path(j.dir).is_dir()]
    jobs.sort(key=lambda j: j.created)
    return jobs


def _write(path: Path, data: bytes) -> None:
    """Atomic: a crash mid-write leaves the previous version, never half a file."""
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def fill_defaults(obj: Any, _seen: set[int] | None = None) -> None:
    """Give dataclass fields added since the state was saved their default values (on nested objects too),
    so a deploy that adds a field doesn't break the jobs saved before it."""
    seen = _seen if _seen is not None else set()
    if id(obj) in seen:
        return
    seen.add(id(obj))
    if is_dataclass(obj) and not isinstance(obj, type):
        d = vars(obj)
        for f in fields(obj):
            if f.name not in d:
                if f.default is not MISSING:
                    setattr(obj, f.name, f.default)
                elif f.default_factory is not MISSING:
                    setattr(obj, f.name, f.default_factory())
        children: Iterable[Any] = list(d.values())
    elif isinstance(obj, dict):
        children = list(obj.values())
    elif isinstance(obj, (list, tuple, set)):
        children = list(obj)
    else:
        return
    for c in children:
        if is_dataclass(c) or isinstance(c, (dict, list, tuple, set)):
            fill_defaults(c, seen)


# ---------------------------------------------------------------- the saver

_stores: list[Store] = []
_saver: threading.Thread | None = None
_stop = threading.Event()


def enabled() -> bool:
    from .config import get_settings
    return get_settings().persist_jobs


def register(store: Store) -> Store:
    _stores.append(store)
    return store


def _loop() -> None:
    while not _stop.wait(SAVE_EVERY_SEC):
        for store in list(_stores):
            for obj in store.due():
                store.save(obj)


def start() -> None:
    global _saver, closing
    closing = False
    if not enabled() or (_saver is not None and _saver.is_alive()):
        return
    _stop.clear()
    _saver = threading.Thread(target=_loop, daemon=True, name="persist-saver")
    _saver.start()


def shutdown() -> int:
    """Stop accepting work and save everything once more. Returns how many objects were written."""
    global closing
    closing = True
    _stop.set()
    if not enabled():
        return 0
    return sum(store.save_all() for store in list(_stores))
