"""Cut parts out of a video with FFmpeg. Commands are built by pure functions so tests can read them.

Two ways to cut:
- Precise: re-encoded (x264 CRF 18 + AAC), so a part starts on exactly the frame chosen. HDR is tone-mapped,
  odd sizes made even, rotation applied, colours tagged so they don't shift.
- Fast: stream copy, nothing re-encoded (bit-for-bit the original quality, seconds for an hour). A part can
  only start on a keyframe; the editor snaps cuts to keyframes in this mode and `snap_start` makes sure.

Joining kept parts into one video:
- Precise: every part is encoded to an MKV with PCM sound, then the parts are concatenated with the video copied
  and the sound encoded once. PCM has no encoder delay, so the joined sound has no gaps or clicks at the joins
  (AAC parts joined directly would have a ~20 ms hole at every join).
- Fast: FFmpeg's concat demuxer reads the source directly with inpoint/outpoint per part: one copy, no files in
  between.
"""

from __future__ import annotations

import re
import subprocess
import threading
from bisect import bisect_right
from collections.abc import Callable
from pathlib import Path

from ..compress.encode import stream_facts
from ..config import get_settings
from ..reframe.analyze import Cancelled
from ..reframe.media import MediaInfo, ffmpeg_bin, probe, tonemap_prefix
from ..reframe.render import _color_tags, _setparams

_OUT_TIME = re.compile(rb"^out_time_us=(\d+)")
FAST_VCODECS = ("h264", "hevc")
FAST_ACODECS = (None, "aac", "mp3")


class CutError(Exception):
    """A failure with a message the visitor can read."""


# ---------------------------------------------------------------- fast (lossless) cuts


def fast_ok(path: Path, info: MediaInfo) -> bool:
    """Can this video be cut without re-encoding into an MP4 every phone plays?"""
    if info.vcodec not in FAST_VCODECS:
        return False
    return stream_facts(path).get("acodec") in FAST_ACODECS


def snap_start(t: float, keyframes: list[float], tol: float = 0.05) -> float:
    """The keyframe a lossless part starting at `t` really starts on: the last one at or before t (plus a small
    tolerance for rounding), or the first keyframe."""
    if not keyframes:
        return t
    i = bisect_right(keyframes, t + tol) - 1
    return keyframes[max(0, i)]


def _seek(t: float) -> list[str]:
    # A hair past the keyframe: input seeking with stream copy starts at the keyframe at or before -ss, and
    # floating-point rounding must not make that the previous one.
    return ["-ss", f"{t + 0.001:.3f}"] if t > 0 else []


def _fast_tags(info: MediaInfo) -> list[str]:
    return ["-tag:v", "hvc1"] if info.vcodec == "hevc" else []


def fast_cmd(src: Path, info: MediaInfo, start: float, end: float, out: Path) -> list[str]:
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-progress", "pipe:1", "-nostats"]
    cmd += _seek(start) + ["-i", str(src), "-t", f"{max(0.05, end - start - 0.002):.3f}"]
    cmd += ["-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", *_fast_tags(info), "-avoid_negative_ts", "make_zero",
            "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4", "-y", str(out)]
    return cmd


def concat_list(src: Path, segments: list[tuple[float, float]], offset: float = 0.0) -> str:
    """The concat demuxer's script: the same source file once per kept part, with its in and out points.
    In/out points are on the file's own clock, so `offset` (its start time, see analyze.start_time) is added
    to our file-relative times; phone and screen recordings often don't start at 0."""
    name = str(src.resolve()).replace("\\", "/").replace("'", "'\\''")
    lines = ["ffconcat version 1.0"]
    for a, b in segments:
        lines += [f"file '{name}'", f"inpoint {a + offset:.6f}", f"outpoint {b + offset:.6f}"]
    return "\n".join(lines) + "\n"


def fast_join_cmd(list_file: Path, info: MediaInfo, out: Path) -> list[str]:
    return [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-progress", "pipe:1", "-nostats",
            "-f", "concat", "-safe", "0", "-i", str(list_file), "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy",
            *_fast_tags(info), "-avoid_negative_ts", "make_zero", "-sn", "-dn", "-map_metadata", "-1",
            "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4", "-y", str(out)]


# ---------------------------------------------------------------- precise cuts


def video_filter(info: MediaInfo) -> str:
    parts = [tonemap_prefix(info).rstrip(",")] if tonemap_prefix(info) else []
    # Constant frame rate (phones record variable): players and the join step need it. Even size (x264).
    parts += [f"fps={info.fps_str}", f"scale={info.width}:{info.height}:flags=lanczos", "setsar=1", "format=yuv420p",
              _setparams(info)]
    return ",".join(parts)


def precise_cmd(src: Path, info: MediaInfo, start: float, end: float, out: Path, *, pcm: bool = False) -> list[str]:
    """One part, re-encoded. pcm=True: an MKV with uncompressed sound, to be joined with others."""
    s = get_settings()
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-progress", "pipe:1", "-nostats"]
    if start > 0:
        cmd += ["-ss", f"{start:.3f}"]                 # input seeking: exact when re-encoding
    cmd += ["-i", str(src), "-t", f"{end - start:.3f}", "-map", "0:v:0", "-map", "0:a:0?", "-vf", video_filter(info)]
    cmd += ["-c:v", "libx264", "-preset", s.split_preset, "-crf", str(s.split_crf), "-profile:v", "high",
            "-pix_fmt", "yuv420p"]
    if s.split_threads > 0:
        cmd += ["-threads", str(s.split_threads)]
    cmd += _color_tags(info)
    if pcm:
        cmd += ["-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2"]
        return cmd + ["-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1", "-f", "matroska", "-y", str(out)]
    cmd += ["-c:a", "aac", "-b:a", "192k", "-ac", "2"]
    return cmd + ["-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart",
                  "-f", "mp4", "-y", str(out)]


def precise_join_cmd(list_file: Path, has_audio: bool, out: Path) -> list[str]:
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-progress", "pipe:1", "-nostats",
           "-f", "concat", "-safe", "0", "-i", str(list_file), "-map", "0:v:0", "-c:v", "copy"]
    cmd += ["-map", "0:a:0", "-c:a", "aac", "-b:a", "192k"] if has_audio else ["-an"]
    return cmd + ["-sn", "-dn", "-map_metadata", "-1", "-movflags", "+faststart", "-f", "mp4", "-y", str(out)]


def file_list(paths: list[Path]) -> str:
    lines = ["ffconcat version 1.0"]
    for p in paths:
        lines.append("file '" + str(p.resolve()).replace("\\", "/").replace("'", "'\\''") + "'")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- running


def run(cmd: list[str], duration: float, report: Callable[[float], None], cancelled: Callable[[], bool],
        what: str = "This part couldn't be cut.") -> None:
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL)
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
                report(min(0.995, int(m.group(1)) / 1e6 / max(0.05, duration)))
        code = proc.wait()
        t.join(timeout=2)
        if cancelled():
            raise Cancelled()
        if code != 0:
            tail = b"".join(err).decode(errors="replace").strip().splitlines()
            raise CutError(what + (f" ({tail[-1][:200]})" if tail else ""))
        report(1.0)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def check(out: Path, expected: float, slack: float) -> MediaInfo:
    """The part exists, plays and is about as long as asked (Fast cuts may be up to a GOP longer)."""
    if not out.exists() or out.stat().st_size < 200:
        raise CutError("The part couldn't be created.")
    got = probe(out)
    if got.duration < expected - slack or got.duration > expected + slack + 0.5:
        raise CutError(f"The part came out the wrong length ({got.duration:.1f}s instead of {expected:.1f}s).")
    return got


def thumbnail(video: Path, out: Path) -> None:
    """A poster for a finished part (its first frame, 360 px tall). Best effort."""
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(video), "-frames:v", "1",
           "-vf", "scale=-2:360", "-q:v", "4", "-y", str(out)]
    try:
        subprocess.run(cmd, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        out.unlink(missing_ok=True)
