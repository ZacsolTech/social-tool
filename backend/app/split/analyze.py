"""What the splitter's editor needs to know about a video, read with FFmpeg:

- keyframes: where a lossless (stream copy) cut can start. Read from the packet index, nothing is decoded.
- audio profile: one decode at 4 kHz mono gives the waveform drawn under the timeline and the pauses (quiet
  stretches) that "smart cut points" snap to, so a cut never lands in the middle of a word.
- filmstrip: small thumbnails along the video in one JPEG sprite. Long videos decode keyframes only.
- scene changes: a full decode at low resolution with FFmpeg's scene score. The most expensive step, so it runs
  after the editor is already usable, and only for videos up to `split_scenes_max_sec`.

Parsing and the pause detector are pure functions (tests call them directly).
"""

from __future__ import annotations

import math
import re
import subprocess
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from ..reframe.analyze import Cancelled
from ..reframe.media import MediaInfo, ffmpeg_bin, ffprobe_bin

AUDIO_SR = 4000                 # Hz: plenty for loudness, a quarter of the bytes of speech-to-text audio
HOP_SEC = 0.05                  # one loudness value per 50 ms
MAX_PEAKS = 4000                # waveform points sent to the page
MAX_KEYFRAMES = 50_000
MAX_PAUSES = 5000
MAX_SCENES = 2000
MIN_PAUSE_SEC = 0.25
SCENE_THRESHOLD = 0.32          # FFmpeg scene score above which a frame starts a new shot
TILE_H = 90                     # filmstrip thumbnail height (px); shown at ~56 px, sharp on 1.5x screens
SPRITE_COLS = 10
FULL_DECODE_MAX_SEC = 150       # shorter videos: exact thumbnails (full decode). Longer: keyframes only


class AnalyzeError(Exception):
    """A failure with a message the visitor can read."""


@dataclass
class Filmstrip:
    count: int                  # thumbnails in the sprite
    cols: int
    rows: int
    tile_w: int
    tile_h: int
    interval: float             # seconds between thumbnails; thumbnail i shows ~ (i + 0.5) * interval

    def public(self) -> dict:
        return {"count": self.count, "cols": self.cols, "rows": self.rows, "tile_w": self.tile_w,
                "tile_h": self.tile_h, "interval": round(self.interval, 4)}


@dataclass
class Analysis:
    keyframes: list[float] = field(default_factory=list)
    peaks: list[float] = field(default_factory=list)          # 0..1, evenly spaced over the duration
    pauses: list[tuple[float, float]] = field(default_factory=list)
    scenes: list[float] | None = None                         # None until scene detection has run
    filmstrip: Filmstrip | None = None
    has_audio: bool = True

    def public(self) -> dict:
        return {
            "keyframes": [round(k, 3) for k in self.keyframes],
            "peaks": [round(p, 3) for p in self.peaks],
            "pauses": [[round(a, 3), round(b, 3)] for a, b in self.pauses],
            "scenes": [round(s, 3) for s in self.scenes] if self.scenes is not None else None,
            "has_audio": self.has_audio,
        }


# ---------------------------------------------------------------- keyframes


def parse_keyframes(text: str, start_time: float = 0.0) -> list[float]:
    """Keyframe times (seconds from the start of the file) from `ffprobe -show_entries packet=pts_time,flags
    -of csv=p=0` output: one "12.345,K__" line per packet."""
    out: list[float] = []
    for line in text.splitlines():
        parts = line.strip().split(",")
        if len(parts) < 2 or "K" not in parts[1]:
            continue
        try:
            t = float(parts[0]) - start_time
        except ValueError:
            continue
        if math.isfinite(t):
            out.append(max(0.0, t))
    out = sorted(set(round(t, 4) for t in out))
    if len(out) > MAX_KEYFRAMES:   # absurd GOPs (every frame a keyframe): thin out evenly, keep the first
        step = len(out) / MAX_KEYFRAMES
        out = [out[int(i * step)] for i in range(MAX_KEYFRAMES)]
    return out


def start_time(path: Path) -> float:
    try:
        res = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=start_time", "-of", "csv=p=0", str(path)],
                             capture_output=True, timeout=60)
        return float(res.stdout.decode().strip() or 0)
    except (ValueError, subprocess.TimeoutExpired):
        return 0.0


def keyframes(path: Path, cancelled: Callable[[], bool] = lambda: False) -> list[float]:
    cmd = [ffprobe_bin(), "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,flags",
           "-of", "csv=p=0", str(path)]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
    chunks: list[bytes] = []
    try:
        while True:
            if cancelled():
                raise Cancelled()
            b = proc.stdout.read(1 << 16)
            if not b:
                break
            chunks.append(b)
        proc.wait(timeout=60)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    return parse_keyframes(b"".join(chunks).decode(errors="replace"), start_time(path))


# ---------------------------------------------------------------- audio: waveform + pauses


def find_pauses(db: np.ndarray, hop: float = HOP_SEC, min_len: float = MIN_PAUSE_SEC) -> list[tuple[float, float]]:
    """Quiet stretches in a loudness curve (dBFS, one value per `hop` seconds).

    "Quiet" is relative to the video: between its noise floor and its speech level (90th percentile), a quarter
    of the way up, and never above -30 dBFS. That finds the gaps between sentences in a podcast recorded loud or
    soft, with or without background noise. Pure silence (< -50 dBFS) always counts.
    The floor is the 2nd percentile: pauses are often only a few percent of a talk, so a higher percentile
    lands inside the speech; a lower one would be a single click or dropout."""
    if db.size == 0:
        return []
    floor = float(np.percentile(db, 2))
    level = float(np.percentile(db, 90))
    if level - floor < 6:           # no dynamics (music, constant noise): no meaningful pauses
        quiet = db < -50
    else:
        thr = min(-30.0, floor + 0.25 * (level - floor))
        quiet = (db < thr) | (db < -50)
    out: list[tuple[float, float]] = []
    n = int(math.ceil(min_len / hop))
    i = 0
    size = len(quiet)
    while i < size:
        if not quiet[i]:
            i += 1
            continue
        j = i
        while j < size and quiet[j]:
            j += 1
        if j - i >= n:
            out.append((round(i * hop, 3), round(j * hop, 3)))
        i = j
    if len(out) > MAX_PAUSES:       # keep the longest
        out = sorted(sorted(out, key=lambda p: p[1] - p[0], reverse=True)[:MAX_PAUSES])
    return out


def peaks_from_db(db: np.ndarray, count: int = MAX_PEAKS) -> list[float]:
    """Waveform heights 0..1 for drawing: the max loudness of each bucket, from -60 dBFS up to the video's own
    loudest moment (so a quietly recorded talk still fills the track)."""
    if db.size == 0:
        return []
    count = max(1, min(count, db.size))
    edges = np.linspace(0, db.size, count + 1).astype(int)
    out = np.empty(count, np.float32)
    for k in range(count):
        a, b = edges[k], max(edges[k] + 1, edges[k + 1])
        out[k] = db[a:b].max()
    top = float(out.max())
    if top <= -60:
        return [0.0] * count
    return [float(v) for v in np.clip((out + 60) / (top + 60), 0, 1)]


def loudness(path: Path, duration: float, report: Callable[[float], None], cancelled: Callable[[], bool]) -> np.ndarray:
    """dBFS per 50 ms, decoded as a stream (a 3 h video needs ~90 KB here, not the whole audio in memory)."""
    hop = int(AUDIO_SR * HOP_SEC)
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin", "-i", str(path), "-vn", "-sn", "-dn",
           "-ac", "1", "-ar", str(AUDIO_SR), "-f", "s16le", "pipe:1"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
    values: list[np.ndarray] = []
    rest = np.zeros(0, np.float32)
    got = 0
    try:
        while True:
            if cancelled():
                raise Cancelled()
            b = proc.stdout.read(hop * 2 * 200)          # 10 s of audio per read
            if not b:
                break
            if len(b) % 2:
                b += proc.stdout.read(1)
            x = np.concatenate([rest, np.frombuffer(b, "<i2").astype(np.float32) / 32768.0])
            usable = len(x) // hop * hop
            if usable:
                w = x[:usable].reshape(-1, hop)
                values.append(10 * np.log10(np.mean(w * w, axis=1) + 1e-10))
            rest = x[usable:]
            got += len(b) // 2
            report(min(1.0, got / AUDIO_SR / max(0.1, duration)))
        proc.wait(timeout=60)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    if rest.size >= hop // 2:
        values.append(np.array([10 * np.log10(np.mean(rest * rest) + 1e-10)], np.float32))
    return np.concatenate(values).astype(np.float32) if values else np.zeros(0, np.float32)


# ---------------------------------------------------------------- filmstrip


def filmstrip_plan(duration: float, info: MediaInfo) -> tuple[int, int, int]:
    """(thumbnail count, tile width, tile height). About one thumbnail per second for short videos, at most 120."""
    count = int(min(120, max(8, math.ceil(duration))))
    tile_w = max(2, int(round(TILE_H * info.width / info.height / 2)) * 2)
    return count, min(tile_w, 320), TILE_H


def filmstrip(path: Path, info: MediaInfo, out: Path, cancelled: Callable[[], bool]) -> Filmstrip:
    """Write the sprite JPEG (SPRITE_COLS tiles per row) and return its layout."""
    duration = info.duration
    count, tw, th = filmstrip_plan(duration, info)
    interval = duration / count
    fast = duration > FULL_DECODE_MAX_SEC
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-nostdin"]
    if fast:
        cmd += ["-skip_frame", "nokey"]                 # decode keyframes only: seconds, not minutes, for 3 h
    # fps=1/interval picks the frame shown at each step; the first one is moved half a step in so thumbnail i
    # shows the middle of its slot.
    vf = f"fps=1/{interval:.6f}:start_time={interval / 2:.6f},scale={tw}:{th}:flags=bilinear,setsar=1,format=bgr24"
    cmd += ["-i", str(path), "-an", "-sn", "-dn", "-vf", vf, "-frames:v", str(count), "-f", "rawvideo", "pipe:1"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL)
    err: list[bytes] = []
    threading.Thread(target=lambda: err.extend(proc.stderr.readlines()), daemon=True).start()
    frame_bytes = tw * th * 3
    frames: list[np.ndarray] = []
    try:
        while len(frames) < count:
            if cancelled():
                raise Cancelled()
            buf = proc.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break
            frames.append(np.frombuffer(buf, np.uint8).reshape(th, tw, 3))
        proc.wait(timeout=120)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    if not frames:
        raise AnalyzeError("We couldn't read the pictures in this video.")
    while len(frames) < count:                         # a short read at the very end: repeat the last picture
        frames.append(frames[-1])
    cols = min(SPRITE_COLS, count)
    rows = int(math.ceil(count / cols))
    sheet = np.zeros((rows * th, cols * tw, 3), np.uint8)
    for i, f in enumerate(frames):
        r, c = divmod(i, cols)
        sheet[r * th:(r + 1) * th, c * tw:(c + 1) * tw] = f
    ok, data = cv2.imencode(".jpg", sheet, [cv2.IMWRITE_JPEG_QUALITY, 72])
    if not ok:
        raise AnalyzeError("We couldn't make the timeline pictures.")
    tmp = out.with_suffix(".part")
    tmp.write_bytes(data.tobytes())
    tmp.replace(out)
    return Filmstrip(count=count, cols=cols, rows=rows, tile_w=tw, tile_h=th, interval=interval)


# ---------------------------------------------------------------- scenes

_PTS = re.compile(rb"pts_time:([0-9.]+)")
_SCORE = re.compile(rb"lavfi\.scene_score=([0-9.]+)")
_OUT_TIME = re.compile(rb"^out_time_us=(\d+)")


def parse_scenes(log: bytes, min_gap: float = 0.5) -> list[float]:
    """Scene-change times from FFmpeg's `metadata=print` log (a "pts_time:..." line, then its score).
    Changes closer than `min_gap` to the previous one (flashes, fast cuts) are merged into it."""
    out: list[float] = []
    pending: float | None = None
    for line in log.splitlines():
        m = _PTS.search(line)
        if m:
            pending = float(m.group(1))
            continue
        if pending is not None and _SCORE.search(line):
            if not out or pending - out[-1] >= min_gap:
                out.append(round(pending, 3))
            pending = None
    return out[:MAX_SCENES]


def scenes(path: Path, info: MediaInfo, report: Callable[[float], None], cancelled: Callable[[], bool],
           threads: int = 2) -> list[float]:
    vf =f"scale=160:-2:flags=fast_bilinear,select='gt(scene\\,{SCENE_THRESHOLD})',metadata=print"
    cmd = [ffmpeg_bin(), "-hide_banner", "-loglevel", "info", "-nostdin", "-threads", str(max(1, threads)),
           "-i", str(path), "-an", "-sn", "-dn", "-vf", vf, "-progress", "pipe:1", "-nostats", "-f", "null", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL)
    log: list[bytes] = []

    def drain() -> None:
        for line in iter(proc.stderr.readline, b""):
            if b"pts_time" in line or b"scene_score" in line:
                log.append(line)

    t = threading.Thread(target=drain, daemon=True)
    t.start()
    try:
        for line in iter(proc.stdout.readline, b""):
            if cancelled():
                raise Cancelled()
            m = _OUT_TIME.match(line)
            if m:
                report(min(0.99, int(m.group(1)) / 1e6 / max(0.1, info.duration)))
        code = proc.wait()
        t.join(timeout=5)
        if cancelled():
            raise Cancelled()
        if code != 0:
            raise AnalyzeError("Scene detection failed for this video.")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    found = parse_scenes(b"".join(log))
    # The ffmpeg CLI already subtracts the file's start time before filtering, so these are file-relative: the
    # same clock as -ss and the keyframe list.
    return [s for s in found if 0.2 < s < info.duration - 0.2]
