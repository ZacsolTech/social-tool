"""HTTP routes for the Video Splitter."""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator

from ..config import get_settings
from ..fields import Title, shorten
from ..reframe import jobs as rjobs
from ..reframe import uploads
from ..reframe.api import serve_path
from . import jobs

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
    if get_settings().split_daily_per_ip <= 0:  # 0 = no limit
        return
    q = _daily[_ip(request)]
    now = time.time()
    while q and now - q[0] > 86400:
        q.popleft()
    if len(q) >= get_settings().split_daily_per_ip:
        raise HTTPException(429, "You've reached today's limit for splitting videos. Please come back tomorrow.")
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


async def _body(request: Request, model):
    try:
        return model.model_validate(await request.json())
    except ValueError as e:
        raise HTTPException(422, _detail(e)) from e


# ---------------------------------------------------------------- config


@router.get("/api/split/config")
async def config() -> dict:
    s = get_settings()
    return {
        "max_upload_mb": s.upload_max_mb,
        "chunk_mb": s.upload_chunk_mb,
        "max_duration_sec": s.split_max_duration_sec,
        "precise_max_sec": s.split_precise_max_sec,
        "max_parts": s.split_max_parts,
        "min_part_sec": s.split_min_part_sec,
        "scenes_max_sec": s.split_scenes_max_sec,
        "allow_links": s.reframe_allow_links,
        "ttl_hours": s.reframe_ttl_sec // 3600,
    }


# ---------------------------------------------------------------- projects


class SourceIn(BaseModel):
    type: Literal["upload", "link"]
    id: str | None = Field(None, max_length=64)
    token: str | None = Field(None, max_length=64)
    index: int = Field(0, ge=0, le=50)


class JobIn(BaseModel):
    source: SourceIn
    title: Title = None


def _check_length(duration: float | None) -> None:
    if duration and duration > get_settings().split_max_duration_sec + 1:
        raise HTTPException(422, jobs.too_long(duration))


@router.post("/api/split/jobs")
async def job_create(request: Request):
    body: JobIn = await _body(request, JobIn)
    s = get_settings()
    ip = _ip(request)
    _limit(request, "split", 10)
    src = body.source
    kw: dict = {"source": {"type": src.type}}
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
        _check_length(up.info.duration)
        kw.update(src_path=up.path, info=up.info, title=body.title or up.filename, upload_ref=up.id)
        kw["source"]["id"] = up.id
    else:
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
            _check_length(item.duration)
            title = title or item.title or r.title
        kw["title"] = title or "video"
        kw["source"].update(token=src.token, index=src.index)

    job = jobs.new_job(ip=ip, **kw)
    if up is not None:
        up.used_by += 1
    try:
        jobs.submit(job)
    except jobs.JobError as e:
        jobs.delete(job)
        raise HTTPException(e.status, e.message) from e
    return job.public(jobs.position(job))


@router.get("/api/split/jobs/{jid}")
async def job_status(jid: str):
    job = _job_or_404(jid)
    return job.public(jobs.position(job))


@router.get("/api/split/jobs/{jid}/analysis")
async def job_analysis(jid: str):
    """Keyframes, waveform, pauses and scene changes for the editor (fetched once per `analysis_rev`)."""
    job = _job_or_404(jid)
    if job.analysis is None:
        raise HTTPException(409, "The video is still being prepared.")
    return {"rev": job.analysis_rev, **job.analysis.public()}


@router.get("/api/split/jobs/{jid}/filmstrip")
async def job_filmstrip(jid: str):
    job = _job_or_404(jid)
    p = job.dir / "filmstrip.jpg"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


# ---------------------------------------------------------------- split


class SegmentIn(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    name: str = Field("", max_length=300)

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, v: object) -> str:
        return shorten(v, 80) or ""


class SplitIn(BaseModel):
    segments: list[SegmentIn] = Field(min_length=1)
    mode: Literal["precise", "fast"] = "precise"
    output: Literal["separate", "join"] = "separate"


def check_segments(segs: list[SegmentIn], duration: float) -> list[jobs.Segment]:
    """Inside the video, long enough, not overlapping. Kept in the order given: that's the order of the files and
    of a join. Ends past the video are clamped (the browser and FFmpeg can disagree on the length by a frame or
    two)."""
    s = get_settings()
    if len(segs) > s.split_max_parts:
        raise HTTPException(422, f"Please make up to {s.split_max_parts} parts at a time.")
    out: list[jobs.Segment] = []
    for i, g in enumerate(segs, 1):
        end = min(g.end, duration)
        if g.start >= duration - 0.05:
            raise HTTPException(422, f"Part {i} starts after the end of the video.")
        if end - g.start < s.split_min_part_sec - 1e-6:
            raise HTTPException(422, f"Part {i} is too short. Each part must be at least {s.split_min_part_sec:g} seconds.")
        out.append(jobs.Segment(start=g.start, end=end, name=g.name))
    by_time = sorted(range(len(out)), key=lambda k: out[k].start)
    for a, b in zip(by_time, by_time[1:]):
        if out[b].start < out[a].end - 0.001:
            raise HTTPException(422, f"Part {b + 1} overlaps part {a + 1}.")
    return out


@router.post("/api/split/jobs/{jid}/split")
async def job_split(jid: str, request: Request):
    job = _job_or_404(jid)
    if job.ip != _ip(request):
        raise HTTPException(403, "Only the person who uploaded this video can split it.")
    body: SplitIn = await _body(request, SplitIn)
    if not job.prepared or job.info is None:
        raise HTTPException(409, "The video is still being prepared. Please wait a moment.")
    segs = check_segments(body.segments, job.info.duration)
    s = get_settings()
    if body.mode == "precise" and sum(g.duration for g in segs) > s.split_precise_max_sec + 1:
        raise HTTPException(422, f"Precise cuts can make up to {jobs.human_duration(s.split_precise_max_sec)} of video "
                                 "at a time. Keep fewer parts, or split it in two goes.")
    _limit(request, "split-run", 12)
    _daily_quota(request)
    try:
        jobs.request_split(job, segs, body.mode, body.output)
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    return job.public(jobs.position(job))


@router.delete("/api/split/jobs/{jid}")
async def job_cancel(jid: str, request: Request, remove: bool = False):
    job = _job_or_404(jid)
    if job.ip != _ip(request):
        raise HTTPException(403, "Only the person who started this can cancel it.")
    if remove:
        jobs.delete(job)
        return {"ok": True}
    jobs.cancel(job)
    return job.public(jobs.position(job))


# ---------------------------------------------------------------- files


def _same_version(job: jobs.Job, v: int | None) -> None:
    """Part URLs carry the split's version: after a new split, an old link must not serve the new part 1."""
    if v is not None and v != job.version:
        raise HTTPException(404, "This part was replaced by a newer split. Refresh the page to see the new parts.")


@router.api_route("/api/split/jobs/{jid}/parts/{index}/file", methods=["GET", "HEAD"])
async def part_file(jid: str, index: int, request: Request, inline: bool = False, v: int | None = None):
    job = _job_or_404(jid)
    _same_version(job, v)
    try:
        p = jobs.part(job, index)
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    if p.state != "done" or p.path is None or not Path(p.path).exists():
        raise HTTPException(404, "This part isn't ready yet.")
    return serve_path(request, Path(p.path), p.file_name, "video/mp4", inline)


@router.get("/api/split/jobs/{jid}/parts/{index}/thumb")
async def part_thumb(jid: str, index: int, v: int | None = None):
    job = _job_or_404(jid)
    _same_version(job, v)
    try:
        p = jobs.part(job, index)
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    if p.thumb is None or not Path(p.thumb).exists():
        raise HTTPException(404)
    return FileResponse(p.thumb, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@router.api_route("/api/split/jobs/{jid}/zip", methods=["GET", "HEAD"])
async def job_zip(jid: str, request: Request, v: int | None = None):
    job = _job_or_404(jid)
    _same_version(job, v)
    try:
        path = await asyncio.to_thread(jobs.build_zip, job)
    except jobs.JobError as e:
        raise HTTPException(e.status, e.message) from e
    name = f"{jobs._stem(job.title)}-klyprima-parts.zip"
    return serve_path(request, path, name, "application/zip", False)


@router.api_route("/api/split/jobs/{jid}/source", methods=["GET", "HEAD"])
async def job_source(jid: str, request: Request):
    job = _job_or_404(jid)
    if job.src_path is None or not Path(job.src_path).exists():
        raise HTTPException(404, "The original video isn't available.")
    ctype = "video/webm" if str(job.src_path).endswith(".webm") else "video/mp4"
    return serve_path(request, Path(job.src_path), "source.mp4", ctype, True)
