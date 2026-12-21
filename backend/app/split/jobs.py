"""Splitter projects: one per video. A project is prepared once (fetch the link, read the video, waveform,
pauses, keyframes, filmstrip), then split as many times as the visitor likes from the editor, without
uploading again.

States: queued -> importing (links) -> preparing -> ready  (the editor works)
        ready -> queued -> splitting -> done                 (parts downloadable one by one as they finish)
Cancelling a split goes back to ready; cancelling the preparation ends the project. `task` says what a queued
project waits for. Scene detection (a full decode) runs on its own thread after the preparation, so it never
holds up the editor or anyone's split.
"""

from __future__ import annotations

import logging
import queue
import re
import secrets
import shutil
import threading
import time
import zipfile
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from .. import persist
from ..config import DATA_DIR, get_settings
from ..reframe import jobs as rjobs
from ..reframe import uploads
from ..reframe.analyze import Cancelled
from ..reframe.media import MediaError, MediaInfo, probe
from . import analyze, cut
from .analyze import Analysis, AnalyzeError

log = logging.getLogger("uvicorn.error")
JOBS_DIR = DATA_DIR / "split"
_ID = re.compile(r"^[A-Za-z0-9_-]{12,40}$")
ACTIVE = ("queued", "importing", "preparing", "splitting")
MODES = ("precise", "fast")
OUTPUTS = ("separate", "join")


def human_duration(sec: float) -> str:
    """"45 seconds", "12 minutes", "1 hour 30 minutes": for messages about length limits."""
    sec = max(0, int(round(sec)))
    if sec < 90:
        return f"{sec} second{'s' if sec != 1 else ''}"
    mins = int(round(sec / 60))
    if mins < 120:
        return f"{mins} minutes"
    h, m = divmod(mins, 60)
    return f"{h} hours" + (f" {m} minutes" if m else "")


def too_long(duration: float) -> str:
    mx = get_settings().split_max_duration_sec
    return f"This video is {human_duration(duration)} long. The splitter takes videos up to {human_duration(mx)}."


class JobError(Exception):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass
class Segment:
    start: float
    end: float
    name: str = ""

    @property
    def duration(self) -> float:
        return self.end - self.start


@dataclass
class Part:
    index: int                        # 1-based, in time order
    name: str
    start: float
    end: float
    duration: float                   # what the part will last (a join: the kept parts added up)
    state: str = "queued"             # queued | working | done | error
    path: Path | None = None
    thumb: Path | None = None
    file_name: str = ""
    size: int = 0
    width: int = 0
    height: int = 0
    error: str | None = None


@dataclass
class Job:
    id: str
    ip: str
    source: dict[str, Any]            # {"type": "upload", "id"} | {"type": "link", "token", "index"}
    title: str
    dir: Path
    created: float = field(default_factory=time.time)
    src_path: Path | None = None
    info: MediaInfo | None = None
    state: str = "queued"             # queued | importing | preparing | ready | splitting | done | error | cancelled
    task: str = "prepare"             # what the queue item is for: prepare | split
    stage: str = "Waiting in line"
    progress: float = 0.0
    started: float | None = None
    finished: float | None = None
    error: str | None = None
    note: str | None = None
    prepared: bool = False
    fast_ok: bool = False
    analysis: Analysis | None = None
    analysis_rev: int = 0
    scenes_state: str = "none"        # none | queued | running | done | skipped | error
    scenes_progress: float = 0.0
    segments: list[Segment] = field(default_factory=list)
    mode: str = "precise"
    output: str = "separate"
    parts: list[Part] = field(default_factory=list)
    version: int = 0
    zip_key: tuple | None = None
    upload_ref: str | None = None
    cancel: threading.Event = field(default_factory=threading.Event)
    scene_cancel: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)

    def eta(self) -> float | None:
        if self.state not in ("importing", "preparing", "splitting") or not self.started or self.progress < 0.04:
            return None
        spent = time.time() - self.started
        return max(1.0, spent / self.progress * (1 - self.progress))

    def public(self, position: int | None = None) -> dict[str, Any]:
        base = f"/api/split/jobs/{self.id}"
        eta = self.eta()
        s = get_settings()
        with self.lock:
            parts = list(self.parts)
        done = [p for p in parts if p.state == "done" and p.path and Path(p.path).exists()]
        fs = self.analysis.filmstrip if self.analysis else None
        return {
            "id": self.id,
            "state": self.state,
            "task": self.task,
            "stage": self.stage,
            "progress": round(1.0 if self.state in ("done", "ready") else self.progress, 4),
            "eta": round(eta) if eta else None,
            "queue_position": position,
            "error": self.error,
            "note": self.note,
            "title": self.title,
            "prepared": self.prepared,
            "fast_ok": self.fast_ok,
            "info": self.info.public() if self.info else None,
            "source": {"type": self.source.get("type"), "url": f"{base}/source"},
            "filmstrip": {**fs.public(), "url": f"{base}/filmstrip?r={self.analysis_rev}"} if fs else None,
            "analysis_rev": self.analysis_rev,
            "scenes": {"state": self.scenes_state, "progress": round(self.scenes_progress, 3),
                       "max_sec": s.split_scenes_max_sec},
            "segments": [{"start": round(g.start, 3), "end": round(g.end, 3), "name": g.name} for g in self.segments],
            "mode": self.mode,
            "output": self.output,
            "version": self.version,
            "parts": [{
                "index": p.index, "name": p.name, "start": round(p.start, 3), "end": round(p.end, 3),
                "duration": round(p.duration, 3), "state": p.state, "error": p.error, "file_name": p.file_name,
                "size": p.size if p in done else None, "width": p.width or None, "height": p.height or None,
                "url": f"{base}/parts/{p.index}/file?v={self.version}" if p in done else None,
                "thumb": f"{base}/parts/{p.index}/thumb?v={self.version}" if p in done and p.thumb else None,
            } for p in parts],
            "zip": {"url": f"{base}/zip?v={self.version}", "count": len(done),
                    "size": sum(p.size for p in done)} if len(done) >= 2 else None,
            "created": self.created,
        }


_jobs: dict[str, Job] = {}
_queue: queue.Queue[Job] = queue.Queue()
_waiting: list[str] = []
_lock = threading.Lock()
_workers: list[threading.Thread] = []
_scene_queue: queue.Queue[Job] = queue.Queue()
_scene_thread: threading.Thread | None = None
STORE = persist.job_store("split", _jobs, lambda: JOBS_DIR, ACTIVE,
                          transient={"scene_cancel": threading.Event, "lock": threading.Lock},
                          heavy=("analysis",), guard=lambda j: j.lock)


def get(jid: str) -> Job:
    job = _jobs.get(jid) if _ID.match(jid or "") else None
    if job is None:
        raise JobError("This project has expired. Please upload the video again.", 404)
    STORE.touch(jid)
    return job


def position(job: Job) -> int | None:
    with _lock:
        return _waiting.index(job.id) + 1 if job.id in _waiting else None


def new_job(**kw: Any) -> Job:
    jid = secrets.token_urlsafe(12)
    d = JOBS_DIR / jid
    d.mkdir(parents=True, exist_ok=True)
    return Job(id=jid, dir=d, **kw)


def _ensure_workers() -> None:
    global _scene_thread
    with _lock:
        alive = [w for w in _workers if w.is_alive()]
        _workers[:] = alive
        for _ in range(max(1, get_settings().split_workers) - len(alive)):
            t = threading.Thread(target=_worker, daemon=True, name="split-worker")
            t.start()
            _workers.append(t)
        if _scene_thread is None or not _scene_thread.is_alive():
            _scene_thread = threading.Thread(target=_scene_worker, daemon=True, name="split-scenes")
            _scene_thread.start()


def _check_capacity(job: Job) -> None:
    s = get_settings()
    if persist.closing:
        raise JobError("We're updating the site. Please try again in a minute.", 503)
    if len(_waiting) >= s.split_queue_max:
        raise JobError("Lots of people are splitting videos right now. Please try again in a few minutes.", 503)
    mine = [j for j in _jobs.values() if j.ip == job.ip and j.state in ACTIVE and j.id != job.id]
    if len(mine) >= s.split_active_per_ip:
        raise JobError(f"You already have {len(mine)} videos being prepared or split. Please wait for one to finish.", 429)


def submit(job: Job) -> None:
    """A new project: queue its preparation."""
    with _lock:
        _check_capacity(job)
        _jobs[job.id] = job
        _waiting.append(job.id)
    job.task = "prepare"
    _enqueue(job)


def _enqueue(job: Job) -> None:
    job.state, job.stage, job.progress, job.error, job.note = "queued", "Waiting in line", 0.0, None, None
    job.started = job.finished = None
    job.cancel.clear()
    _queue.put(job)
    _ensure_workers()
    STORE.save(job)


def _stem(text: str, keep_ext: bool = False) -> str:
    """A safe file name stem. Slashes are word breaks here ("AC/DC live", "Beach / sunset"), not folders."""
    text = re.sub(r"[\\/]+", " ", text)
    return rjobs._safe_stem(text + ".x" if keep_ext else text)


def _file_name(job: Job, index: int, name: str, join: bool) -> str:
    stem = _stem(job.title)
    own = _stem(name, keep_ext=True) if name.strip() else ""
    if join:
        return f"{own or stem + '-edited'}.mp4"
    return f"{own}.mp4" if own else f"{stem}-part-{index:02d}.mp4"


def _clear_outputs(job: Job) -> None:
    with job.lock:
        old, job.parts, job.zip_key = job.parts, [], None
    for p in old:
        for f in (p.path, p.thumb):
            if f:
                Path(f).unlink(missing_ok=True)
    (job.dir / "parts.zip").unlink(missing_ok=True)
    for f in job.dir.glob("tmp-*"):
        f.unlink(missing_ok=True)


def request_split(job: Job, segments: list[Segment], mode: str, output: str) -> None:
    """Queue a split of a prepared project. Segments are checked by the API (in order, no overlap)."""
    if not job.prepared or job.info is None:
        raise JobError("The video is still being prepared. Please wait a moment.", 409)
    if job.src_path is None or not Path(job.src_path).exists():
        raise JobError("The original video has expired. Please upload it again.", 410)
    if mode == "fast" and not job.fast_ok:
        raise JobError("This video's format can't be cut losslessly. Please choose Precise.")
    with _lock:
        if job.id in _waiting or job.state in ACTIVE:
            raise JobError("This video is still being worked on. Please wait or cancel it first.", 409)
        _check_capacity(job)
        _waiting.append(job.id)

    if mode == "fast":
        segments = _snap_fast(segments, job.analysis.keyframes if job.analysis else [], output == "join")
    _clear_outputs(job)
    join = output == "join"
    if join:
        name = segments[0].name if len(segments) == 1 else ""
        parts = [Part(index=1, name=name, start=segments[0].start, end=segments[-1].end,
                      duration=sum(g.duration for g in segments), file_name=_file_name(job, 1, name, True))]
    else:
        parts = [Part(index=i + 1, name=g.name, start=g.start, end=g.end, duration=g.duration,
                      file_name=_file_name(job, i + 1, g.name, False)) for i, g in enumerate(segments)]
    used: set[str] = set()
    for p in parts:                                   # two parts with the same name: keep both files
        if p.file_name.lower() in used:
            p.file_name = f"{Path(p.file_name).stem}-{p.index:02d}.mp4"
        used.add(p.file_name.lower())
    with job.lock:
        job.segments, job.mode, job.output, job.parts = segments, mode, output, parts
        job.version += 1
        job.task = "split"
    _enqueue(job)


def _snap_fast(segments: list[Segment], keyframes: list[float], join: bool) -> list[Segment]:
    """Lossless parts start on keyframes. In a join, a part that now starts earlier trims the one before it, so
    nothing plays twice."""
    out: list[Segment] = []
    for g in segments:
        start = cut.snap_start(g.start, keyframes)
        if join and out and start < out[-1].end:
            prev = out[-1]
            if start - prev.start < 0.1:              # the previous part would vanish: merge the two
                out[-1] = Segment(prev.start, g.end, prev.name)
                continue
            out[-1] = Segment(prev.start, start, prev.name)
        if g.end - start >= 0.1:
            out.append(Segment(start, g.end, g.name))
    return out or segments


def cancel(job: Job) -> None:
    """Stop what the project is doing. A split goes back to the editor; a preparation ends the project."""
    job.cancel.set()
    with _lock:
        if job.id in _waiting:
            _waiting.remove(job.id)
            _cancelled(job)
    STORE.save(job)


def _cancelled(job: Job) -> None:
    if job.prepared:
        _clear_outputs(job)
        job.state, job.stage, job.task = "ready", "Split cancelled", "prepare"
    else:
        job.state, job.stage = "cancelled", "Cancelled"


def delete(job: Job) -> None:
    job.scene_cancel.set()
    cancel(job)
    with _lock:
        _jobs.pop(job.id, None)
    _release_upload(job)
    shutil.rmtree(job.dir, ignore_errors=True)
    STORE.forget(job.id)


def _release_upload(job: Job) -> None:
    if job.upload_ref:
        try:
            up = uploads.get(job.upload_ref)
            up.used_by = max(0, up.used_by - 1)
        except uploads.UploadError:
            pass
        job.upload_ref = None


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
        task = job.task
        try:
            if task == "split":
                _split(job)
            else:
                _prepare(job)
        except Cancelled:
            _cancelled(job)
        except (JobError, MediaError, AnalyzeError, cut.CutError) as e:
            _failed(job, str(getattr(e, "message", None) or e))
            log.warning("split %s %s failed: %s", job.id, task, job.error)
        except Exception as e:  # noqa: BLE001
            _failed(job, "Something went wrong with this video. Please try again."
                    if task == "prepare" else "Something went wrong while cutting. Please try again.")
            log.exception("split %s %s crashed: %s", job.id, task, e)
        finally:
            job.finished = time.time()
            STORE.save(job)


def _failed(job: Job, message: str) -> None:
    job.state, job.stage, job.error = "error", "Failed", message
    with job.lock:
        for p in job.parts:
            if p.state in ("queued", "working"):
                p.state, p.error = "error", None


def _phase(job: Job, lo: float, hi: float) -> Callable[[float], None]:
    def report(p: float) -> None:
        job.progress = max(job.progress, lo + (hi - lo) * max(0.0, min(1.0, p)))   # never backwards
    return report


def _prepare(job: Job) -> None:
    s = get_settings()
    stop = job.cancel.is_set
    begin = 0.0
    if job.src_path is None:
        if job.source.get("type") != "link":
            raise JobError("The video is missing. Please upload it again.")
        job.state, job.stage = "importing", "Fetching the video"
        path, title = rjobs.fetch_link(job.source["token"], int(job.source.get("index", 0)), job.dir, job.cancel,
                                       _phase(job, 0.0, 0.4))
        job.src_path, job.title = path, title or job.title
        begin = 0.4
    job.state, job.stage = "preparing", "Reading the video"
    if job.info is None:
        job.info = probe(job.src_path)
    info = job.info
    if info.duration > s.split_max_duration_sec + 1:
        raise JobError(too_long(info.duration))
    span = 1.0 - begin
    keys = analyze.keyframes(job.src_path, stop)
    job.fast_ok = cut.fast_ok(job.src_path, info) and len(keys) > 0
    _phase(job, begin, begin + 0.08 * span)(1.0)

    peaks: list[float] = []
    pauses: list[tuple[float, float]] = []
    if info.has_audio:
        job.stage = "Finding the pauses"
        db = analyze.loudness(job.src_path, info.duration, _phase(job, begin + 0.08 * span, begin + 0.5 * span), stop)
        peaks, pauses = analyze.peaks_from_db(db), analyze.find_pauses(db)

    job.stage = "Making the timeline"
    strip = analyze.filmstrip(job.src_path, info, job.dir / "filmstrip.jpg", stop)
    _phase(job, begin, 1.0)(1.0)

    job.analysis = Analysis(keyframes=keys, peaks=peaks, pauses=pauses, scenes=None, filmstrip=strip,
                            has_audio=info.has_audio)
    job.analysis_rev += 1
    job.prepared = True
    job.state, job.stage = "ready", "Ready"
    if info.duration <= s.split_scenes_max_sec:
        job.scenes_state = "queued"
        _scene_queue.put(job)
    else:
        job.scenes_state = "skipped"


def _split(job: Job) -> None:
    assert job.info is not None and job.src_path is not None
    s = get_settings()
    info, src, stop = job.info, Path(job.src_path), job.cancel.is_set
    job.state, job.note = "splitting", None
    if job.mode == "precise":
        total = sum(g.duration for g in job.segments)
        if total > s.split_precise_max_sec + 1:
            raise JobError(f"Precise cuts can make up to {human_duration(s.split_precise_max_sec)} of video at a time. "
                           "Choose Fast, or keep fewer parts.")
    if job.output == "join":
        _join(job, info, src, stop)
        return

    parts = list(job.parts)
    total = sum(p.duration for p in parts) or 1.0
    done_dur = 0.0
    for p in parts:
        n = len(parts)
        job.stage = f"Cutting part {p.index} of {n}" if n > 1 else "Cutting"
        lo, hi = done_dur / total, (done_dur + p.duration) / total
        out = job.dir / f"part-{p.index:03d}-v{job.version}.mp4"
        p.state = "working"
        try:
            if job.mode == "fast":
                cut.run(cut.fast_cmd(src, info, p.start, p.end, out), p.duration, _phase(job, lo, hi), stop)
                got = cut.check(out, p.duration, 0.6)
            else:
                cut.run(cut.precise_cmd(src, info, p.start, p.end, out), p.duration, _phase(job, lo, hi), stop)
                got = cut.check(out, p.duration, 0.3)
        except cut.CutError as e:
            out.unlink(missing_ok=True)
            p.state, p.error = "error", str(e)
            log.warning("split %s part %d failed: %s", job.id, p.index, e)
            done_dur += p.duration
            continue
        except BaseException:
            out.unlink(missing_ok=True)
            raise
        _finish_part(job, p, out, got)
        done_dur += p.duration
        STORE.save(job)

    failed = [p for p in parts if p.state == "error"]
    if len(failed) == len(parts):
        raise JobError(failed[0].error or "The video couldn't be cut.")
    job.state, job.stage, job.progress = "done", "Ready", 1.0
    if failed:
        job.note = f"{len(failed)} of {len(parts)} parts couldn't be cut."


def _finish_part(job: Job, p: Part, out: Path, got: MediaInfo) -> None:
    thumb = out.with_suffix(".jpg")
    cut.thumbnail(out, thumb)
    with job.lock:
        p.path, p.size, p.width, p.height = out, out.stat().st_size, got.width, got.height
        p.duration = got.duration
        p.thumb = thumb if thumb.exists() else None
        p.state = "done"


def _join(job: Job, info: MediaInfo, src: Path, stop: Callable[[], bool]) -> None:
    p = job.parts[0]
    p.state = "working"
    out = job.dir / f"joined-v{job.version}.mp4"
    lst = job.dir / "tmp-list.ffconcat"
    pieces: list[Path] = []
    try:
        if job.mode == "fast":
            job.stage = "Joining the parts"
            lst.write_text(cut.concat_list(src, [(g.start, g.end) for g in job.segments], analyze.start_time(src)),
                           encoding="utf-8")
            cut.run(cut.fast_join_cmd(lst, info, out), p.duration, _phase(job, 0.0, 1.0), stop, "The parts couldn't be joined.")
            got = cut.check(out, p.duration, 0.6 + 0.1 * len(job.segments))
        else:
            total = p.duration or 1.0
            done = 0.0
            n = len(job.segments)
            for i, g in enumerate(job.segments):
                job.stage = f"Cutting part {i + 1} of {n}" if n > 1 else "Cutting"
                piece = job.dir / f"tmp-{i:03d}.mkv"
                lo, hi = done / total * 0.93, (done + g.duration) / total * 0.93
                cut.run(cut.precise_cmd(src, info, g.start, g.end, piece, pcm=True), g.duration, _phase(job, lo, hi), stop)
                pieces.append(piece)
                done += g.duration
            job.stage = "Joining the parts"
            lst.write_text(cut.file_list(pieces), encoding="utf-8")
            cut.run(cut.precise_join_cmd(lst, info.has_audio, out), p.duration, _phase(job, 0.93, 1.0), stop,
                    "The parts couldn't be joined.")
            got = cut.check(out, p.duration, 0.3 + 0.05 * n)
    except BaseException:
        out.unlink(missing_ok=True)
        raise
    finally:
        lst.unlink(missing_ok=True)
        for f in pieces:
            f.unlink(missing_ok=True)
    _finish_part(job, p, out, got)
    job.state, job.stage, job.progress = "done", "Ready", 1.0


# ---------------------------------------------------------------- scene detection (own thread)


def _scene_worker() -> None:
    while True:
        job = _scene_queue.get()
        if job.id not in _jobs or job.scene_cancel.is_set() or job.analysis is None or job.info is None:
            continue
        job.scenes_state, job.scenes_progress = "running", 0.0

        def report(p: float, j: Job = job) -> None:
            j.scenes_progress = max(j.scenes_progress, p)

        try:
            found = analyze.scenes(Path(job.src_path), job.info, report, job.scene_cancel.is_set,
                                   max(1, get_settings().reframe_threads))
            with job.lock:
                job.analysis = replace(job.analysis, scenes=found)   # a new object: persist saves it again
                job.analysis_rev += 1
            job.scenes_state, job.scenes_progress = "done", 1.0
        except Cancelled:
            continue
        except Exception as e:  # noqa: BLE001  scenes are a bonus: never fail the project for them
            job.scenes_state = "error"
            log.warning("split %s scene detection failed: %s", job.id, e)
        STORE.save(job)


# ---------------------------------------------------------------- downloads


def part(job: Job, index: int) -> Part:
    for p in job.parts:
        if p.index == index:
            return p
    raise JobError("This part doesn't exist.", 404)


def build_zip(job: Job) -> Path:
    """Every finished part in one ZIP (stored, not compressed: MP4s don't shrink)."""
    with job.lock:
        ready = [p for p in job.parts if p.state == "done" and p.path and Path(p.path).exists()]
        key = (job.version, tuple(p.index for p in ready))
    if not ready:
        raise JobError("No part is ready yet.", 404)
    path = job.dir / "parts.zip"
    if job.zip_key == key and path.exists():
        return path
    tmp = path.with_suffix(".part")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_STORED) as z:
        for p in ready:
            z.write(p.path, f"{p.index:02d}-{p.file_name}" if not p.file_name.startswith(f"{p.index:02d}") else p.file_name)
    tmp.replace(path)
    job.zip_key = key
    return path


# ---------------------------------------------------------------- cleanup


def prune(max_age: float) -> None:
    now = time.time()
    with _lock:
        stale = [j for j in _jobs.values() if now - j.created > max_age and j.state not in ACTIVE]
        for j in stale:
            _jobs.pop(j.id, None)
        known = set(_jobs)
    for j in stale:
        j.scene_cancel.set()
        _release_upload(j)
        shutil.rmtree(j.dir, ignore_errors=True)
        STORE.forget(j.id)
    if JOBS_DIR.exists():
        for d in JOBS_DIR.iterdir():
            if d.name not in known and now - d.stat().st_mtime > max_age:
                shutil.rmtree(d, ignore_errors=True)


def restore() -> int:
    """Load the projects saved before a restart (after uploads.restore()). Finished and ready ones are as they
    were; one that was waiting or working starts its step again (a split from its first part)."""
    loaded = persist.load_jobs(STORE, JOBS_DIR)
    for job in loaded:
        uploads.claim(job.upload_ref)
        with _lock:
            _jobs[job.id] = job
        if job.state in ACTIVE:
            if job.task == "split":
                # A split restarts whole: the parts list is rebuilt from the saved segments.
                segs, mode, output = list(job.segments), job.mode, job.output
                job.state = "ready"
                try:
                    request_split(job, segs, mode, output)
                except JobError as e:
                    job.state, job.error = "error", e.message
                continue
            with _lock:
                _waiting.append(job.id)
            _enqueue(job)
        if job.scenes_state in ("queued", "running") and job.analysis is not None:
            job.scenes_state = "queued"
            _scene_queue.put(job)
            _ensure_workers()
    return len(loaded)
