"""HTTP routes for the Video Compressor."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator

from ..config import get_settings
from ..fields import Title
from ..reframe import jobs as rjobs
from ..reframe import uploads
from ..reframe.api import serve_path
from ..reframe.media import MediaError, probe
from . import jobs
from .plan import LADDER, PRESETS, Choice, PlanError, Source, make_plan, min_size_mb

router = APIRouter()


def _ip(request: Request) -> str:
    return request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "?")


_minute: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_daily: dict[str, deque[float]] = defaultdict(deque)


def _limit(request: Request, bucket: str, per_min: int) -> None:
    q = _minute[(bucket, _ip(request))]
    now = time.monotonic()
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= per_min:
        raise HTTPException(429, "Too many requests. Please wait a minute and try again.")
    q.append(now)


def _daily_quota(request: Request) -> None:
    if get_settings().compress_daily_per_ip <= 0:  # 0 = no limit
        return
    q = _daily[_ip(request)]
    now = time.time()
    while q and now - q[0] > 86400:
        q.popleft()
    if len(q) >= get_settings().compress_daily_per_ip:
        raise HTTPException(429, "You've reached today's limit for compressing videos. Please come back tomorrow.")
    q.append(now)


def _job_or_404(jid: str) -> jobs.Job:
    try:
        return jobs.get(jid)
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e


def _detail(e: Exception) -> str:
    errs = getattr(e, "errors", lambda: [])()
    if errs:
        return str(errs[0].get("msg", "")).removeprefix("Value error, ")
    return str(e)


# ---------------------------------------------------------------- config


@router.get("/api/compress/config")
async def config() -> dict:
    s = get_settings()
    return {
        "presets": [p.public() for p in PRESETS.values()],
        "resolutions": LADDER,
        "max_upload_mb": s.upload_max_mb,
        "chunk_mb": s.upload_chunk_mb,
        "max_duration_sec": s.compress_max_duration_sec,
        "max_target_mb": s.compress_max_target_mb,
        "allow_links": s.reframe_allow_links,
        "ttl_hours": s.reframe_ttl_sec // 3600,
    }


# ---------------------------------------------------------------- models


class SettingsIn(BaseModel):
    preset: str = Field("whatsapp", max_length=20)
    mode: Literal["size", "quality"] = "size"
    target_mb: float = Field(25.0, ge=0.5, le=100_000)
    quality: Literal["high", "balanced", "small"] = "balanced"
    resolution: int | None = Field(None, ge=144, le=4320)
    fps: int | None = Field(None, ge=10, le=120)
    mute: bool = False
    codec: Literal["h264", "h265"] = "h264"

    @model_validator(mode="after")
    def _check(self) -> SettingsIn:
        if self.preset != "custom" and self.preset not in PRESETS:
            raise ValueError("Please pick one of the listed platforms, or Custom.")
        mx = get_settings().compress_max_target_mb
        if self.preset == "custom" and self.mode == "size" and self.target_mb > mx:
            raise ValueError(f"The biggest size you can pick is {mx} MB.")
        return self

    def choice(self) -> Choice:
        return Choice(**self.model_dump())


class SourceIn(BaseModel):
    type: Literal["upload", "link", "reframe", "captions", "clip", "split"]
    id: str | None = Field(None, max_length=64)
    token: str | None = Field(None, max_length=64)
    index: int = Field(0, ge=0, le=50)
    aspect: str | None = Field(None, max_length=8)      # reframe output
    clip: str | None = Field(None, max_length=64)       # AI Clips: which clip
    part: int | None = Field(None, ge=1, le=1000)       # Splitter: which part


class JobIn(BaseModel):
    source: SourceIn
    settings: SettingsIn = Field(default_factory=SettingsIn)
    trim_start: float = Field(0.0, ge=0)
    trim_end: float | None = Field(None, gt=0)
    title: Title = None


class InfoIn(BaseModel):
    duration: float = Field(gt=0, le=24 * 3600)
    width: int = Field(ge=16, le=16384)
    height: int = Field(ge=16, le=16384)
    fps: float = Field(30.0, gt=0, le=240)
    has_audio: bool = True
    size: int | None = Field(None, ge=0)


class PlanIn(BaseModel):
    info: InfoIn
    settings: SettingsIn = Field(default_factory=SettingsIn)
    trim_start: float = Field(0.0, ge=0)
    trim_end: float | None = Field(None, gt=0)


async def _body(request: Request, model):
    try:
        return model.model_validate(await request.json())
    except ValueError as e:
        raise HTTPException(422, _detail(e)) from e


# ---------------------------------------------------------------- plan preview


@router.post("/api/compress/plan")
async def plan_preview(request: Request):
    """What a compression would do (size, resolution, bitrate) without doing it: the page's live estimate."""
    _limit(request, "compress-plan", 120)
    body: PlanIn = await _body(request, PlanIn)
    i = body.info
    end = min(body.trim_end or i.duration, i.duration)
    src = Source(duration=max(0.1, end - body.trim_start), width=i.width, height=i.height, fps=min(i.fps, 60),
                 has_audio=i.has_audio, size=i.size, full_duration=i.duration)
    try:
        plan = make_plan(src, body.settings.choice())
    except PlanError as e:
        return JSONResponse({"ok": False, "error": e.message, "min_mb": e.min_mb}, status_code=200)
    return {"ok": True, "plan": plan.public(),
            "min_mb": min_size_mb(src, i.has_audio and not body.settings.mute)}


# ---------------------------------------------------------------- jobs


def _check_length(duration: float, trim_start: float, trim_end: float | None) -> None:
    s = get_settings()
    end = min(trim_end or duration, duration)
    if trim_start >= duration - 0.2:
        raise HTTPException(422, "The start time is after the end of the video.")
    if end - trim_start > s.compress_max_duration_sec + 1:
        raise HTTPException(422, f"Please choose up to {s.compress_max_duration_sec // 60} minutes of the video (use Trim).")


def _tool_file(src: SourceIn, ip: str) -> tuple[Path, str]:
    """The finished video of another tool (Reframe, Captions, AI Clips, Splitter) that belongs to this visitor."""
    if src.type == "reframe":
        try:
            rj = rjobs.get(src.id or "")
        except rjobs.JobError as e:
            raise HTTPException(e.status, e.message) from e
        if rj.ip != ip:
            raise HTTPException(403, "That video belongs to someone else.")
        out = rj.outputs.get((src.aspect or "9:16").replace("x", ":"))
        if out is None or not out.path.exists():
            raise HTTPException(409, "That vertical video isn't ready yet.")
        return out.path, f"{rj.title}-{out.aspect.replace(':', 'x')}"
    if src.type == "captions":
        from ..captions import jobs as cjobs
        try:
            cj = cjobs.get(src.id or "")
        except cjobs.JobError as e:
            raise HTTPException(e.status, e.message) from e
        if cj.ip != ip:
            raise HTTPException(403, "That video belongs to someone else.")
        if cj.output is None or not cj.output.path.exists():
            raise HTTPException(409, "Export the captioned video first, then compress it.")
        return cj.output.path, f"{cj.title}-captions"
    if src.type == "split":
        from ..split import jobs as sjobs
        try:
            sj = sjobs.get(src.id or "")
            sp = sjobs.part(sj, src.part or 1)
        except sjobs.JobError as e:
            raise HTTPException(e.status, e.message) from e
        if sj.ip != ip:
            raise HTTPException(403, "That video belongs to someone else.")
        if sp.state != "done" or sp.path is None or not Path(sp.path).exists():
            raise HTTPException(409, "That part isn't ready yet.")
        return Path(sp.path), Path(sp.file_name).stem
    from ..clips import jobs as kjobs
    try:
        kj = kjobs.get(src.id or "")
        kc = kjobs.clip(kj, src.clip or "")
    except kjobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    if kj.ip != ip:
        raise HTTPException(403, "That clip belongs to someone else.")
    if kc.status != "done" or kc.output is None or not kc.output.exists():
        raise HTTPException(409, "That clip isn't ready yet.")
    return kc.output, kc.title or kj.title


@router.post("/api/compress/jobs")
async def job_create(request: Request):
    body: JobIn = await _body(request, JobIn)
    s = get_settings()
    ip = _ip(request)
    _limit(request, "compress", 8)
    src = body.source
    kw: dict = {"source": {"type": src.type}}
    copy_from: Path | None = None
    up = None
    if src.type == "upload":
        try:
            up = uploads.get(src.id or "")
        except uploads.UploadError as e:
            raise HTTPException(e.status, e.message) from e
        if up.info is None:
            raise HTTPException(409, "The upload isn't finished yet.")
        if up.ip != ip:
            raise HTTPException(403, "This upload belongs to someone else.")
        _check_length(up.info.duration, body.trim_start, body.trim_end)
        kw.update(src_path=up.path, info=up.info, title=body.title or up.filename, upload_ref=up.id)
        kw["source"]["id"] = up.id
    elif src.type == "link":
        if not s.reframe_allow_links:
            raise HTTPException(422, "Links are turned off. Please upload the file.")
        if not src.token:
            raise HTTPException(422, "Missing link.")
        title = body.title
        if rjobs.link_lookup is not None:
            try:
                r = rjobs.link_lookup(src.token)
                item = r.item(src.index)
            except Exception as e:  # noqa: BLE001
                raise HTTPException(410, "This link has expired. Please paste it again.") from e
            if item.duration:
                _check_length(item.duration, body.trim_start, body.trim_end)
            title = title or item.title or r.title
        kw["title"] = title or "video"
        kw["source"].update(token=src.token, index=src.index)
    else:
        copy_from, title = _tool_file(src, ip)
        kw["title"] = body.title or title
        kw["source"].update(id=src.id, **({"aspect": src.aspect} if src.aspect else {}), **({"clip": src.clip} if src.clip else {}),
                            **({"part": src.part} if src.part else {}))

    _daily_quota(request)
    job = jobs.new_job(ip=ip, choice=body.settings.choice(), trim_start=body.trim_start, trim_end=body.trim_end, **kw)
    if copy_from is not None:   # own copy (hard link): the other tool's project may be deleted first
        job.src_path = job.dir / f"source{copy_from.suffix}"
        rjobs.link_or_copy(copy_from, job.src_path)
        try:
            job.info = probe(job.src_path)
        except MediaError as e:
            jobs.delete(job)
            raise HTTPException(422, str(e)) from e
        try:
            _check_length(job.info.duration, body.trim_start, body.trim_end)
        except HTTPException:
            jobs.delete(job)
            raise
    if up is not None:
        up.used_by += 1
    try:
        jobs.submit(job)
    except jobs.JobError as e:
        jobs.delete(job)
        raise HTTPException(e.status, e.message) from e
    return job.public(jobs.position(job))


@router.get("/api/compress/jobs/{jid}")
async def job_status(jid: str):
    job = _job_or_404(jid)
    return job.public(jobs.position(job))


class RunIn(BaseModel):
    settings: SettingsIn


@router.post("/api/compress/jobs/{jid}/run")
async def job_rerun(jid: str, request: Request):
    """Compress the same video again with other settings (no new upload)."""
    job = _job_or_404(jid)
    body: RunIn = await _body(request, RunIn)
    if job.ip != _ip(request):
        raise HTTPException(403, "Only the person who started this can change it.")
    if job.state in jobs.ACTIVE:
        raise HTTPException(409, "This video is still being compressed.")
    if job.src_path is None or not Path(job.src_path).exists():
        raise HTTPException(410, "The original video has expired. Please start again.")
    _limit(request, "compress", 8)
    _daily_quota(request)
    try:
        jobs.requeue(job, body.settings.choice())
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    return job.public(jobs.position(job))


@router.delete("/api/compress/jobs/{jid}")
async def job_cancel(jid: str, request: Request, remove: bool = False):
    job = _job_or_404(jid)
    if job.ip != _ip(request):
        raise HTTPException(403, "Only the person who started this can cancel it.")
    if remove:
        jobs.delete(job)
        return {"ok": True}
    jobs.cancel(job)
    return job.public(jobs.position(job))


@router.api_route("/api/compress/jobs/{jid}/file", methods=["GET", "HEAD"])
async def job_file(jid: str, request: Request, inline: bool = False):
    job = _job_or_404(jid)
    out = job.output
    if job.state != "done" or out is None or not out.path.exists():
        raise HTTPException(404, "This video isn't ready yet.")
    return serve_path(request, out.path, out.name, "video/mp4", inline)


@router.api_route("/api/compress/jobs/{jid}/source", methods=["GET", "HEAD"])
async def job_source(jid: str, request: Request):
    job = _job_or_404(jid)
    if job.src_path is None or not Path(job.src_path).exists():
        raise HTTPException(404, "The original video isn't available.")
    ctype = "video/webm" if str(job.src_path).endswith(".webm") else "video/mp4"
    return serve_path(request, Path(job.src_path), "original.mp4", ctype, True)
