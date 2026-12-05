"""Compressor jobs: a small queue with worker threads, progress/ETA, cancel, run again with other settings,
and cleanup. Sources: an upload, a pasted link, or a finished video of another Klyprima tool."""

from __future__ import annotations

import logging
import queue
import re
import secrets
import shutil
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from .. import persist
from ..config import DATA_DIR, get_settings
from ..reframe import jobs as rjobs
from ..reframe import uploads
from ..reframe.analyze import Cancelled
from ..reframe.media import MediaError, MediaInfo, probe
from . import encode
from .plan import Choice, Plan, PlanError, Source, make_plan

log = logging.getLogger("uvicorn.error")
JOBS_DIR = DATA_DIR / "compress"
_ID = re.compile(r"^[A-Za-z0-9_-]{12,40}$")
ACTIVE = ("queued", "importing", "compressing")


class JobError(Exception):
    def __init__(self, message: str, status: int = 422, extra: dict | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.extra = extra or {}


@dataclass
class Output:
    path: Path
    size: int
    name: str
    width: int
    height: int
    duration: float
    copied: bool = False   # the original streams, unchanged (it was already as small as it gets)


@dataclass
class Job:
    id: str
    ip: str
    choice: Choice
    source: dict[str, Any]            # {"type": "upload"|"link"|"reframe"|"captions"|"clip", ...}
    title: str
    dir: Path
    trim_start: float = 0.0
    trim_end: float | None = None
    created: float = field(default_factory=time.time)
    src_path: Path | None = None
    info: MediaInfo | None = None
    state: str = "queued"             # queued | importing | compressing | done | error | cancelled
    stage: str = "Waiting in line"
    progress: float = 0.0
    started: float | None = None
    finished: float | None = None
    error: str | None = None
    error_extra: dict = field(default_factory=dict)
    output: Output | None = None
    plan: Plan | None = None
    note: str | None = None           # already_small | not_smaller
    version: int = 0
    cancel: threading.Event = field(default_factory=threading.Event)
    upload_ref: str | None = None

    @property
    def duration(self) -> float:
        assert self.info is not None
        end = min(self.trim_end or self.info.duration, self.info.duration)
        return max(0.1, end - self.trim_start)

    def eta(self) -> float | None:
        if self.state not in ("compressing", "importing") or not self.started or self.progress < 0.04:
            return None
        spent = time.time() - self.started
        return max(1.0, spent / self.progress * (1 - self.progress))

    def public(self, position: int | None = None) -> dict[str, Any]:
        base = f"/api/compress/jobs/{self.id}"
        eta = self.eta()
        out = self.output if self.output and self.output.path.exists() else None
        return {
            "id": self.id,
            "state": self.state,
            "stage": self.stage,
            "progress": round(1.0 if self.state == "done" else self.progress, 4),
            "eta": round(eta) if eta else None,
            "queue_position": position,
            "error": self.error,
            **({"min_mb": self.error_extra["min_mb"]} if "min_mb" in self.error_extra else {}),
            "settings": asdict(self.choice),
            "trim": [self.trim_start, self.trim_end],
            "title": self.title,
            "source": {"type": self.source.get("type"), "url": f"{base}/source",
                       "size": self.info.size if self.info else None},
            "info": self.info.public() if self.info else None,
            "plan": self.plan.public() if self.plan else None,
            "note": self.note,
            "version": self.version,
            "output": {"size": out.size, "name": out.name, "width": out.width, "height": out.height,
                       "duration": round(out.duration, 3), "copied": out.copied,
                       "url": f"{base}/file?v={self.version}"} if out and self.state == "done" else None,
            "created": self.created,
        }


_jobs: dict[str, Job] = {}
_queue: queue.Queue[Job] = queue.Queue()
_waiting: list[str] = []
_lock = threading.Lock()
_workers: list[threading.Thread] = []
STORE = persist.job_store("compress", _jobs, lambda: JOBS_DIR, ACTIVE)


def get(jid: str) -> Job:
    job = _jobs.get(jid) if _ID.match(jid or "") else None
    if job is None:
        raise JobError("This compression has expired. Please start again.", 404)
    STORE.touch(jid)
    return job


def position(job: Job) -> int | None:
    with _lock:
        return _waiting.index(job.id) + 1 if job.id in _waiting else None


def _ensure_workers() -> None:
    with _lock:
        alive = [w for w in _workers if w.is_alive()]
        _workers[:] = alive
        for _ in range(max(1, get_settings().compress_workers) - len(alive)):
            t = threading.Thread(target=_worker, daemon=True, name="compress-worker")
            t.start()
            _workers.append(t)


def _check_capacity(job: Job) -> None:
    s = get_settings()
    if persist.closing:
        raise JobError("We're updating the site. Please try again in a minute.", 503)
    if len(_waiting) >= s.compress_queue_max:
        raise JobError("Lots of people are compressing right now. Please try again in a few minutes.", 503)
    mine = [j for j in _jobs.values() if j.ip == job.ip and j.state in ACTIVE and j.id != job.id]
    if len(mine) >= s.compress_active_per_ip:
        raise JobError(f"You already have {len(mine)} videos compressing. Please wait for one to finish.", 429)


def submit(job: Job) -> None:
    with _lock:
        _check_capacity(job)
        _jobs[job.id] = job
        _waiting.append(job.id)
    _enqueue(job)


def requeue(job: Job, choice: Choice) -> None:
    with _lock:
        if job.id in _waiting or job.state in ACTIVE:
            raise JobError("This video is still being compressed.", 409)
        _check_capacity(job)
        _waiting.append(job.id)
    job.choice = choice
    job.version += 1
    _enqueue(job)


def _enqueue(job: Job) -> None:
    job.state, job.stage, job.progress, job.error, job.error_extra = "queued", "Waiting in line", 0.0, None, {}
    job.started = job.finished = None
    job.cancel.clear()
    _queue.put(job)
    _ensure_workers()
    STORE.save(job)


def cancel(job: Job) -> None:
    job.cancel.set()
    with _lock:
        if job.id in _waiting:
            _waiting.remove(job.id)
            job.state, job.stage = "cancelled", "Cancelled"
    STORE.save(job)


def delete(job: Job) -> None:
    cancel(job)
    with _lock:
        _jobs.pop(job.id, None)
    _release_upload(job)
    shutil.rmtree(job.dir, ignore_errors=True)
    STORE.forget(job.id)


def new_job(**kw: Any) -> Job:
    jid = secrets.token_urlsafe(12)
    d = JOBS_DIR / jid
    d.mkdir(parents=True, exist_ok=True)
    return Job(id=jid, dir=d, **kw)


def source_of(info: MediaInfo, trim_start: float = 0.0, trim_end: float | None = None) -> Source:
    end = min(trim_end or info.duration, info.duration)
    return Source(duration=max(0.1, end - trim_start), width=info.width, height=info.height, fps=info.fps,
                  has_audio=info.has_audio, size=info.size, full_duration=info.duration)


# ---------------------------------------------------------------- worker


def _worker() -> None:
    while True:
        job = _queue.get()
        with _lock:
            if job.id in _waiting:
                _waiting.remove(job.id)
        if job.cancel.is_set() or job.id not in _jobs:
            continue
        job.started = time.time()
        try:
            _run(job)
            job.state, job.stage, job.progress = "done", "Ready", 1.0
        except Cancelled:
            job.state, job.stage = "cancelled", "Cancelled"
        except PlanError as e:
            job.state, job.stage, job.error = "error", "Failed", e.message
            if e.min_mb:
                job.error_extra = {"min_mb": e.min_mb}
        except (JobError, MediaError, encode.EncodeError) as e:
            job.state, job.stage, job.error = "error", "Failed", str(getattr(e, "message", None) or e)
            log.warning("compress %s failed: %s", job.id, job.error)
        except Exception as e:  # noqa: BLE001
            job.state, job.stage = "error", "Failed"
            job.error = "Something went wrong while compressing this video. Please try again."
            log.exception("compress %s crashed: %s", job.id, e)
        finally:
            job.finished = time.time()
            STORE.save(job)


def _phase(job: Job, lo: float, hi: float) -> Callable[[float], None]:
    def report(p: float) -> None:
        job.progress = max(job.progress, lo + (hi - lo) * max(0.0, min(1.0, p)))   # never backwards
    return report


def _release_upload(job: Job) -> None:
    if job.upload_ref:
        try:
            up = uploads.get(job.upload_ref)
            up.used_by = max(0, up.used_by - 1)
        except uploads.UploadError:
            pass
        job.upload_ref = None


def _safe_stem(title: str) -> str:
    base = re.sub(r"[^\w\s-]", "", Path(title).stem, flags=re.UNICODE).strip()
    return re.sub(r"[\s_-]+", "-", base)[:50].strip("-") or "video"


def _run(job: Job) -> None:
    s = get_settings()
    begin = 0.0
    if job.src_path is None:
        if job.source.get("type") != "link":
            raise JobError("The video is missing. Please upload it again.")
        job.state, job.stage = "importing", "Fetching the video"
        path, title = rjobs.fetch_link(job.source["token"], int(job.source.get("index", 0)), job.dir, job.cancel,
                                       _phase(job, 0.0, 0.15))
        job.src_path, job.title = path, title or job.title
        begin = 0.15
    if job.info is None:
        job.info = probe(job.src_path)
    info = job.info
    if job.trim_start >= info.duration - 0.2:
        raise JobError("The start time is after the end of the video.")
    if job.duration > s.compress_max_duration_sec + 1:
        raise JobError(f"Please choose up to {s.compress_max_duration_sec // 60} minutes of the video (use Trim).")

    c = job.choice
    plan = make_plan(source_of(info, job.trim_start, job.trim_end), c)
    job.plan = plan
    stem = _safe_stem(job.title)
    label = c.preset if c.preset != "custom" else (f"{c.target_mb:g}mb" if c.mode == "size" else "compressed")
    out = job.dir / f"{stem}-{label}-v{job.version}.mp4"
    name = f"{stem}-klyprima-{label}.mp4"
    old = job.output
    job.output, job.note = None, None
    whole = job.trim_start <= 0.05 and (job.trim_end is None or job.trim_end >= info.duration - 0.05)
    same_frames = not plan.scaled and not plan.fps_changed and info.square

    if plan.mode == "size" and whole and same_frames and info.size <= (plan.target_bytes or 0) \
            and encode.copyable(job.src_path, info):
        # Already under the limit and in a format every app plays: don't make it worse by encoding again.
        job.state, job.stage = "compressing", "Already small enough: tidying up"
        encode.copy(job.src_path, out, c.mute)
        job.note = "already_small"
        copied = True
    else:
        job.state, job.stage = "compressing", "Compressing"

        def stage(text: str) -> None:
            job.stage = text

        encode.encode(job.src_path, info, plan, out, job.dir, job.trim_start, job.duration,
                      _phase(job, begin, 1.0), job.cancel.is_set, stage)
        copied = False
        if out.stat().st_size >= info.size * 0.98 and whole:
            fits = plan.mode == "quality" or info.size <= (plan.target_bytes or 0)
            if fits and (same_frames or plan.mode == "size") and encode.copyable(job.src_path, info):
                # Re-encoding made it bigger: the original is already efficient (and, for a size limit, under it).
                # Give that back instead.
                out.unlink(missing_ok=True)
                encode.copy(job.src_path, out, c.mute)
                job.note, copied = "already_small", True
            else:
                job.note = "not_smaller"
    got = probe(out)
    job.output = Output(path=out, size=out.stat().st_size, name=name, width=got.width, height=got.height,
                        duration=got.duration, copied=copied)
    if old and old.path != out:
        old.path.unlink(missing_ok=True)


# ---------------------------------------------------------------- cleanup


def prune(max_age: float) -> None:
    now = time.time()
    with _lock:
        stale = [j for j in _jobs.values() if now - j.created > max_age and j.state not in ACTIVE]
        for j in stale:
            _jobs.pop(j.id, None)
        known = set(_jobs)
    for j in stale:
        _release_upload(j)
        shutil.rmtree(j.dir, ignore_errors=True)
        STORE.forget(j.id)
    if JOBS_DIR.exists():
        for d in JOBS_DIR.iterdir():
            if d.name not in known and now - d.stat().st_mtime > max_age:
                shutil.rmtree(d, ignore_errors=True)


def restore() -> int:
    """Load the jobs saved before a restart (after uploads.restore()). Finished ones are as they were; one that
    was waiting or working starts again from its last saved step."""
    loaded = persist.load_jobs(STORE, JOBS_DIR)
    for job in loaded:
        uploads.claim(job.upload_ref)
        with _lock:
            _jobs[job.id] = job
        if job.state in ACTIVE:
            with _lock:
                _waiting.append(job.id)
            _enqueue(job)
    return len(loaded)
