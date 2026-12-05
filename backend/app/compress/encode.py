"""Run the encode for a Plan: ffmpeg commands (built by pure functions, so tests can read them), progress,
cancel, and the size guarantee for size targets.

Techniques:
- Size targets: two-pass rate control (pass 1 measures how hard every scene is, pass 2 spends the bits where
  they show). If the file still lands over the limit (rare: very short or very still videos) pass 2 runs again
  at a proportionally lower bitrate, reusing pass 1's statistics.
- Quality targets: CRF (constant quality) with a VBV ceiling where the platform re-encodes big uploads anyway.
- x264 adaptive quantisation mode 3 (keeps detail in dark, flat areas where banding shows first).
- Picture: HDR phone video is tone-mapped to SDR, sizes are made even, non-square pixels fixed, frames tagged
  with their colour standard so colours don't shift.
- File: metadata stripped (phones store the GPS location in it), moov atom first ("faststart") so the video
  starts playing before it's fully downloaded, H.265 tagged hvc1 so Apple devices play it.
"""

from __future__ import annotations

import json
import re
import subprocess
import threading
from collections.abc import Callable
from pathlib import Path

from ..config import get_settings
from ..reframe.analyze import Cancelled
from ..reframe.media import MediaInfo, ffmpeg_bin, ffprobe_bin, probe, tonemap_prefix
from ..reframe.render import _color_tags, _setparams
from .plan import Plan

_OUT_TIME = re.compile(rb"^out_time_us=(\d+)")
MAX_SIZE_RETRIES = 2


class EncodeError(Exception):
    """A failure with a message the visitor can read."""


def video_filter(info: MediaInfo, plan: Plan) -> str:
    parts: list[str] = []
    tm = tonemap_prefix(info)
    if tm:
        parts.append(tm.rstrip(","))
    if plan.scaled or not info.square:
        parts.append(f"scale={plan.width}:{plan.height}:flags=lanczos")
    parts.append("setsar=1")
    if plan.fps_changed:
        parts.append(f"fps={plan.fps:.6g}")
    parts.append("format=yuv420p")
    parts.append(_setparams(info))
    return ",".join(parts)


def _video_codec_args(plan: Plan, pass_no: int | None, passlog: Path | None, kbps: int | None) -> list[str]:
    hevc = plan.codec == "h265"
    args = ["-c:v", "libx265" if hevc else "libx264", "-preset", plan.x264_preset, "-pix_fmt", "yuv420p"]
    if plan.mode == "size":
        assert kbps is not None and pass_no is not None and passlog is not None
        args += ["-b:v", f"{kbps}k"]
        # The pass log is a bare name: ffmpeg runs inside the job's folder (x265 splits its options on ":",
        # which a Windows drive letter would break).
        if hevc:
            args += ["-x265-params", f"pass={pass_no}:stats={passlog.name}:aq-mode=3:log-level=error"]
        else:
            # A ceiling around the average keeps one hard scene from eating the budget of the rest.
            args += ["-maxrate", f"{int(kbps * 1.8)}k", "-bufsize", f"{int(kbps * 3)}k",
                     "-pass", str(pass_no), "-passlogfile", passlog.name, "-x264-params", "aq-mode=3"]
    else:
        assert plan.crf is not None
        args += ["-crf", str(plan.crf)]
        if plan.maxrate_kbps:
            args += ["-maxrate", f"{plan.maxrate_kbps}k", "-bufsize", f"{plan.maxrate_kbps * 2}k"]
        args += ["-x265-params", "aq-mode=3:log-level=error"] if hevc else ["-x264-params", "aq-mode=3"]
    if hevc:
        args += ["-tag:v", "hvc1"]
    else:
        args += ["-profile:v", "high"]
    return args


def build_cmd(src: Path, info: MediaInfo, plan: Plan, out: Path | None, start: float, duration: float, *,
              pass_no: int | None = None, passlog: Path | None = None, kbps: int | None = None) -> list[str]:
    """One ffmpeg command. pass_no=1 is the analysis pass (no sound, no file written)."""
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-progress", "pipe:1", "-nostats"]
    if start > 0:
        cmd += ["-ss", f"{start:.3f}"]
    cmd += ["-t", f"{duration:.3f}", "-i", str(src), "-map", "0:v:0", "-vf", video_filter(info, plan)]
    cmd += _video_codec_args(plan, pass_no, passlog, kbps if kbps is not None else plan.video_kbps)
    threads = get_settings().compress_threads
    if threads > 0:
        cmd += ["-threads", str(threads)]
    cmd += _color_tags(info)
    if pass_no == 1:
        return cmd + ["-an", "-f", "null", "-"]
    if plan.audio_kbps:
        cmd += ["-map", "0:a:0?", "-c:a", "aac", "-b:a", f"{plan.audio_kbps}k", "-ac", str(plan.audio_channels)]
    else:
        cmd += ["-an"]
    assert out is not None
    return cmd + ["-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
                  "-movflags", "+faststart", "-f", "mp4", "-y", str(out)]


def copy_cmd(src: Path, out: Path, mute: bool) -> list[str]:
    """Same streams, no re-encode: for videos that are already as small as they'll get."""
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(src), "-map", "0:v:0"]
    cmd += ["-an"] if mute else ["-map", "0:a:0?"]
    return cmd + ["-c", "copy", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
                  "-movflags", "+faststart", "-f", "mp4", "-y", str(out)]


def stream_facts(path: Path) -> dict:
    """Container and audio codec (MediaInfo has the video side): decides whether a plain copy is a valid MP4."""
    try:
        res = subprocess.run([ffprobe_bin(), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                             capture_output=True, timeout=60)
        data = json.loads(res.stdout or b"{}")
    except Exception:  # noqa: BLE001
        return {}
    streams = data.get("streams") or []
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    return {"format": str((data.get("format") or {}).get("format_name") or ""),
            "acodec": str(audio.get("codec_name")) if audio else None}


def copyable(path: Path, info: MediaInfo) -> bool:
    f = stream_facts(path)
    return (info.vcodec in ("h264", "hevc") and not info.hdr and "mp4" in f.get("format", "")
            and f.get("acodec") in (None, "aac", "mp3"))


def _run(cmd: list[str], duration: float, report: Callable[[float], None], cancelled: Callable[[], bool],
         cwd: Path | None = None) -> None:
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, cwd=cwd)
    err: list[bytes] = []

    def drain() -> None:
        for line in iter(proc.stderr.readline, b""):
            err.append(line)
            del err[:-20]

    t = threading.Thread(target=drain, daemon=True)
    t.start()
    try:
        for line in iter(proc.stdout.readline, b""):
            if cancelled():
                raise Cancelled()
            m = _OUT_TIME.match(line)
            if m:
                report(min(0.995, int(m.group(1)) / 1e6 / max(0.1, duration)))
        code = proc.wait()
        t.join(timeout=2)
        if cancelled():
            raise Cancelled()
        if code != 0:
            tail = b"".join(err).decode(errors="replace").strip().splitlines()
            raise EncodeError("The video couldn't be compressed." + (f" ({tail[-1][:200]})" if tail else ""))
        report(1.0)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def _check(out: Path, expected: float) -> None:
    if not out.exists() or out.stat().st_size < 500:
        raise EncodeError("The compressed video couldn't be created.")
    got = probe(out).duration
    if got < expected * 0.95 - 0.5:
        raise EncodeError(f"The compressed video ended early ({got:.0f}s of {expected:.0f}s).")


def encode(src: Path, info: MediaInfo, plan: Plan, out: Path, workdir: Path, start: float, duration: float,
           report: Callable[[float], None], cancelled: Callable[[], bool],
           on_stage: Callable[[str], None] = lambda s: None) -> int:
    """Encode to `out`. Returns the final video bitrate (size mode) or 0. Raises EncodeError / Cancelled."""
    tmp = out.with_name(out.stem + ".part.mp4")
    passlog = workdir / "pass"
    try:
        if plan.mode == "quality":
            on_stage("Compressing")
            _run(build_cmd(src, info, plan, tmp, start, duration), duration, report, cancelled)
            _check(tmp, duration)
            tmp.replace(out)
            return 0

        assert plan.target_bytes is not None and plan.video_kbps is not None
        # Progress only ever moves forward: pass 1 is 0-40 %, pass 2 40-92 %, and a size retry (rare) fills part
        # of what's left from wherever the bar already is, never jumping back.
        shown = 0.0

        def span(lo: float, hi: float) -> Callable[[float], None]:
            def step(p: float) -> None:
                nonlocal shown
                shown = max(shown, lo + (hi - lo) * max(0.0, min(1.0, p)))
                report(shown)
            return step

        on_stage("Pass 1 of 2: studying every scene")
        _run(build_cmd(src, info, plan, None, start, duration, pass_no=1, passlog=passlog),
             duration, span(0.0, 0.4), cancelled, cwd=workdir)
        kbps = plan.video_kbps
        for attempt in range(MAX_SIZE_RETRIES + 1):
            lo, hi = (0.4, 0.92) if attempt == 0 else (shown, shown + (0.99 - shown) * 0.7)
            on_stage("Pass 2 of 2: compressing" if attempt == 0 else "Fine-tuning the size")
            _run(build_cmd(src, info, plan, tmp, start, duration, pass_no=2, passlog=passlog, kbps=kbps),
                 duration, span(lo, hi), cancelled, cwd=workdir)
            _check(tmp, duration)
            size = tmp.stat().st_size
            if size <= plan.target_bytes:
                tmp.replace(out)
                return kbps
            # Over the limit: aim lower by the overshoot (plus a margin) and run pass 2 again.
            audio_bytes = plan.audio_kbps * 1000 / 8 * duration
            video_bytes = max(1.0, size - audio_bytes)
            allowed = plan.target_bytes * 0.95 - audio_bytes
            kbps = max(30, int(kbps * allowed / video_bytes))
        raise EncodeError("We couldn't get this video under the size limit. Please pick a bigger size or trim it.")
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    finally:
        for p in workdir.glob("pass*"):
            p.unlink(missing_ok=True)


def copy(src: Path, out: Path, mute: bool) -> None:
    res = subprocess.run(copy_cmd(src, out, mute), capture_output=True, timeout=600)
    if res.returncode != 0 or not out.exists():
        out.unlink(missing_ok=True)
        raise EncodeError("The video couldn't be saved.")
