"""What to encode: platform presets and the plan for one video (size, frame rate, bitrates). Pure functions,
no ffmpeg, so the page can ask for a plan (and its size estimate) before anything is encoded.

Two ways to compress:
- size:    fit under N MB (WhatsApp, Discord, email, "custom size"). Two-pass H.264 at the bitrate that fills
           the budget; the picture is made smaller when that bitrate is too low for a sharp image at full size.
- quality: keep it looking good, as small as that allows (Instagram, TikTok, YouTube...). CRF H.264 with a
           bitrate ceiling where the platform re-encodes big uploads anyway.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

Mode = Literal["size", "quality"]
Quality = Literal["high", "balanced", "small"]
Codec = Literal["h264", "h265"]

# H.265 (HEVC) needs about 35% fewer bits for the same picture. Every phone from the last years plays it, but
# some browsers and apps (Discord embeds in Chrome, older Windows) don't: H.264 stays the default.
HEVC_BITS = 0.65
HEVC_CRF_SHIFT = 5   # x265 CRF that looks like x264 CRF n is about n + 5

# Safety margin under a size limit: "16 MB" may mean 16,000,000 or 16,777,216 bytes, and the MP4 container,
# keyframes and the encoder's rate control add a little on top of the bitrate we ask for.
SIZE_MARGIN = 0.95
MB = 1_000_000

# Short sides we step down through when a size target can't keep the full picture sharp.
LADDER = [2160, 1440, 1080, 720, 540, 480, 360, 240]
SHARP_BPP = 0.05     # bits per pixel per frame at which two-pass H.264 still looks clean (720p30 ~ 1.4 Mbps)
MIN_BPP = 0.018      # below this even the smallest picture is mush: refuse and say what size would work
MIN_VIDEO_KBPS = 45

QUALITY_CRF = {"high": 21, "balanced": 24, "small": 28}    # custom quality mode
CRF_OFFSET = {"high": -2, "balanced": 0, "small": 4}       # applied to a platform preset's own CRF


@dataclass(frozen=True)
class Preset:
    id: str
    label: str
    hint: str
    group: Literal["send", "post"]
    mode: Mode
    target_mb: float | None = None      # size mode
    crf: int | None = None              # quality mode
    max_short: int | None = None        # shorter side cap in px (1080 = "1080p" for landscape and portrait)
    max_fps: int | None = None
    maxrate_kbps: int | None = None     # quality mode bitrate ceiling at 1080p (scaled for other sizes)
    audio_kbps: int = 128

    def public(self) -> dict:
        return {k: v for k, v in asdict(self).items() if v is not None}


PRESETS: dict[str, Preset] = {p.id: p for p in [
    Preset("whatsapp", "WhatsApp", "Under 16 MB, sends fast and plays in the chat", "send", "size",
           target_mb=16, max_short=720, max_fps=30, audio_kbps=96),
    Preset("discord", "Discord", "Under 10 MB, the free upload limit", "send", "size",
           target_mb=10, max_short=720, max_fps=30, audio_kbps=96),
    # Attachments grow by a third in the email itself (base64): 15 MB stays under Outlook's 20 MB and Gmail's 25 MB.
    Preset("email", "Email", "Under 15 MB, attaches to Gmail and Outlook", "send", "size",
           target_mb=15, max_short=1080, max_fps=30, audio_kbps=96),
    Preset("instagram", "Instagram", "1080p for Reels, Stories and feed", "post", "quality",
           crf=22, max_short=1080, max_fps=60, maxrate_kbps=9000),
    Preset("tiktok", "TikTok", "1080p, crisp after TikTok's own compression", "post", "quality",
           crf=21, max_short=1080, max_fps=60, maxrate_kbps=10000),
    Preset("youtube", "YouTube", "Keeps full resolution, high quality", "post", "quality",
           crf=20, max_short=2160, max_fps=60, audio_kbps=160),
    Preset("x", "X (Twitter)", "1080p, well under X's 512 MB limit", "post", "quality",
           crf=23, max_short=1080, max_fps=60, maxrate_kbps=8000),
    Preset("facebook", "Facebook", "1080p for posts and Reels", "post", "quality",
           crf=23, max_short=1080, max_fps=60, maxrate_kbps=8000),
    Preset("linkedin", "LinkedIn", "1080p, loads fast in the feed", "post", "quality",
           crf=23, max_short=1080, max_fps=30, maxrate_kbps=6000),
    Preset("web", "Website", "Small and fast for web pages and slow connections", "post", "quality",
           crf=27, max_short=720, max_fps=30, maxrate_kbps=2500, audio_kbps=96),
]}


class PlanError(Exception):
    def __init__(self, message: str, min_mb: float | None = None):
        super().__init__(message)
        self.message = message
        self.min_mb = min_mb


@dataclass
class Source:
    duration: float          # seconds that will be encoded (after trimming)
    width: int               # display size
    height: int
    fps: float
    has_audio: bool
    size: int | None = None  # bytes of the whole source file (for "x% smaller" and the never-bigger check)
    full_duration: float | None = None


@dataclass
class Choice:
    """What the visitor picked (validated by the API)."""
    preset: str = "whatsapp"                  # a PRESETS id or "custom"
    mode: Mode = "size"                       # custom only
    target_mb: float = 25.0                   # custom size mode
    quality: Quality = "balanced"
    resolution: int | None = None             # short side cap; None = the preset's / the original
    fps: int | None = None                    # cap; None = the preset's / the original
    mute: bool = False
    codec: Codec = "h264"


@dataclass
class Plan:
    mode: Mode
    width: int
    height: int
    fps: float
    fps_changed: bool
    scaled: bool
    video_kbps: int | None        # size mode
    crf: int | None               # quality mode
    maxrate_kbps: int | None
    audio_kbps: int               # 0 = no sound
    audio_channels: int
    target_bytes: int | None      # hard limit the file must stay under (size mode)
    estimate_bytes: int           # what we expect the file to be
    x264_preset: str
    passes: int
    codec: Codec = "h264"

    def public(self) -> dict:
        d = asdict(self)
        d["fps"] = round(self.fps, 3)
        return d


def even(v: float) -> int:
    return max(2, int(round(v / 2)) * 2)


def fit_short(w: int, h: int, short: int) -> tuple[int, int]:
    """Scale so the shorter side is at most `short` (never upscale), keeping the shape, even numbers."""
    s = min(1.0, short / min(w, h))
    return (even(w * s), even(h * s)) if s < 1 else (w - w % 2, h - h % 2)


def pick_fps(src: float, cap: int | None) -> float:
    if not cap or src <= cap + 0.5:
        return src
    # Halving keeps motion even (60 -> 30, 50 -> 25); otherwise drop to the cap.
    half = src / 2
    return half if abs(half - round(half)) < 0.05 and half <= cap + 0.5 and half >= 23.9 else float(cap)


def x264_preset(duration: float, w: int, h: int, fps: float, passes: int) -> str:
    """Slower presets squeeze more quality into the same size; keep long or big jobs from taking ages."""
    work = duration * (w * h) / (1920 * 1080) * (fps / 30) * passes
    if work <= 360:
        return "medium"
    if work <= 1800:
        return "fast"
    if work <= 5400:
        return "faster"
    return "veryfast"


def audio_for_budget(total_kbps: float, has_audio: bool, wanted: int) -> tuple[int, int]:
    """(kbps, channels) for the sound, leaving most of a small budget to the picture."""
    if not has_audio:
        return 0, 0
    if total_kbps >= 1500:
        return min(wanted, 128), 2
    if total_kbps >= 600:
        return min(wanted, 96), 2
    if total_kbps >= 260:
        return 64, 2
    if total_kbps >= 130:
        return 48, 1
    return 32, 1


def _cap(*vals: int | None) -> int | None:
    vs = [v for v in vals if v]
    return min(vs) if vs else None


def resolve(choice: Choice) -> tuple[Mode, Preset | None]:
    preset = PRESETS.get(choice.preset)
    if choice.preset != "custom" and preset is None:
        raise PlanError("Unknown preset.")
    return (preset.mode if preset else choice.mode), preset


def make_plan(src: Source, choice: Choice) -> Plan:
    if src.duration <= 0.05:
        raise PlanError("This part of the video is too short.")
    mode, preset = resolve(choice)
    has_audio = src.has_audio and not choice.mute
    short_cap = _cap(preset.max_short if preset else None, choice.resolution)
    fps_cap = _cap(preset.max_fps if preset else None, choice.fps)
    wanted_audio = preset.audio_kbps if preset else 128

    if mode == "size":
        return _size_plan(src, choice, preset, has_audio, short_cap, fps_cap, wanted_audio)

    crf264 = (preset.crf + CRF_OFFSET[choice.quality]) if preset and preset.crf is not None else QUALITY_CRF[choice.quality]
    hevc = choice.codec == "h265"
    crf = crf264 + HEVC_CRF_SHIFT if hevc else crf264
    w, h = fit_short(src.width, src.height, short_cap) if short_cap else (src.width - src.width % 2, src.height - src.height % 2)
    fps = pick_fps(src.fps, fps_cap)
    maxrate = None
    if preset and preset.maxrate_kbps:
        maxrate = max(800, int(preset.maxrate_kbps * ((w * h) / (1920 * 1080)) ** 0.75))
    audio = (min(wanted_audio, 96) if choice.quality == "small" else wanted_audio) if has_audio else 0
    video_est = _crf_kbps(crf264, w, h, fps) * (HEVC_BITS if hevc else 1.0)
    if maxrate and hevc:
        maxrate = int(maxrate * HEVC_BITS)
    if maxrate:
        video_est = min(video_est, maxrate)
    total_kbps = video_est + audio
    if src.size and src.full_duration:
        # A re-encode at constant quality doesn't come out much bigger than the source's own bitrate (it was
        # already compressed once: CRF only spends bits on detail that's still there). Smaller frames shrink it.
        src_kbps = src.size * 8 / src.full_duration / 1000
        scale = (w * h) / max(1, src.width * src.height)
        total_kbps = min(total_kbps, max(120.0, src_kbps * (scale ** 0.85) * 1.05))
    est = int(total_kbps * 1000 / 8 * src.duration * 1.01)
    return Plan(mode="quality", width=w, height=h, fps=fps, fps_changed=abs(fps - src.fps) > 0.01,
                scaled=(w, h) != (src.width - src.width % 2, src.height - src.height % 2),
                video_kbps=None, crf=crf, maxrate_kbps=maxrate, audio_kbps=audio,
                audio_channels=2 if audio else 0, target_bytes=None, estimate_bytes=est,
                x264_preset=x264_preset(src.duration, w, h, fps, 1 if not hevc else 3), passes=1,
                codec=choice.codec)


def _crf_kbps(crf: int, w: int, h: int, fps: float) -> float:
    """Rough H.264 bitrate at this CRF for typical phone/camera video (for the estimate only)."""
    bpp = 0.11 * (0.86 ** (crf - 21))
    return bpp * w * h * fps / 1000


def _size_plan(src: Source, choice: Choice, preset: Preset | None, has_audio: bool, short_cap: int | None,
               fps_cap: int | None, wanted_audio: int) -> Plan:
    target_mb = preset.target_mb if preset and preset.target_mb else choice.target_mb
    hard = int(target_mb * MB)
    budget_kbps = hard * SIZE_MARGIN * 8 / src.duration / 1000
    audio, channels = audio_for_budget(budget_kbps, has_audio, wanted_audio)
    video_kbps = budget_kbps - audio

    # Below 30 fps-ish sources, keep the rate; a tight budget prefers 30 (or 24) frames over a blurry picture.
    hevc = choice.codec == "h265"
    sharp = SHARP_BPP * (HEVC_BITS if hevc else 1.0)
    floor = MIN_BPP * (HEVC_BITS if hevc else 1.0)
    fps = pick_fps(src.fps, fps_cap or 30)
    if video_kbps < 220 and fps > 25:
        fps = pick_fps(fps, 24)

    full_short = min(src.width, src.height)
    top = min(full_short, short_cap) if short_cap else full_short
    rungs = [top] + [r for r in LADDER if r < top]
    chosen: tuple[int, int] | None = None
    for r in rungs:
        w, h = fit_short(src.width, src.height, r)
        if video_kbps * 1000 / (w * h * fps) >= sharp:
            chosen = (w, h)
            break
    # The whole video is already under the limit: it's evidently easy to compress (still images, slides), so
    # never refuse it. The job hands the original back when it can; an encode gets whatever budget there is.
    already_fits = bool(src.size and src.full_duration and src.duration >= src.full_duration - 0.5
                        and src.size <= hard * SIZE_MARGIN)
    if video_kbps < MIN_VIDEO_KBPS and not already_fits:
        # Too few bits for any picture, however small: raising them would break the size guarantee.
        raise PlanError(_too_small_message(src, target_mb, has_audio, rungs[-1]),
                        min_mb=min_size_mb(src, has_audio, rungs[-1]))
    if chosen is None:
        w, h = fit_short(src.width, src.height, rungs[-1])
        if already_fits:
            chosen = (w, h)
            video_kbps = max(8.0, video_kbps)
        elif video_kbps < MIN_VIDEO_KBPS or video_kbps * 1000 / (w * h * fps) < floor:
            raise PlanError(_too_small_message(src, target_mb, has_audio, rungs[-1]),
                            min_mb=min_size_mb(src, has_audio, rungs[-1]))
        chosen = (w, h)
    w, h = chosen
    if src.size and src.full_duration:
        # A limit is a ceiling, not a goal: a light video (317 KB for Discord's 10 MB) gets about the bits it
        # already uses, scaled to the new frame, instead of being blown up to the whole budget.
        scale = (w * h) / max(1, src.width * src.height)
        src_kbps = src.size * 8 / src.full_duration / 1000
        video_kbps = min(video_kbps, max(MIN_VIDEO_KBPS, src_kbps * (scale ** 0.85) * 1.05 - audio))
    est = int(min(hard * 0.97, (video_kbps + audio) * 1000 / 8 * src.duration))
    if src.size and src.full_duration and src.duration >= src.full_duration - 0.5:
        est = min(est, int(src.size * 1.02))   # an already-small video stays about the same size
    return Plan(mode="size", width=w, height=h, fps=fps, fps_changed=abs(fps - src.fps) > 0.01,
                scaled=(w, h) != (src.width - src.width % 2, src.height - src.height % 2),
                video_kbps=int(video_kbps), crf=None, maxrate_kbps=None,
                audio_kbps=audio, audio_channels=channels, target_bytes=hard, estimate_bytes=est,
                x264_preset=x264_preset(src.duration, w, h, fps, 2 if not hevc else 6), passes=2,
                codec=choice.codec)


def min_size_mb(src: Source, has_audio: bool, smallest_short: int = 240) -> float:
    """The smallest size target we accept for this video (rounded up to a friendly number)."""
    w, h = fit_short(src.width, src.height, smallest_short)
    fps = min(src.fps, 24)
    video = max(MIN_VIDEO_KBPS, MIN_BPP * w * h * fps / 1000)
    audio = 32 if has_audio else 0
    mb = (video + audio) * 1000 / 8 * src.duration / SIZE_MARGIN / MB
    return round(mb + 0.05, 1) if mb < 10 else float(int(mb) + 1)


def _too_small_message(src: Source, target_mb: float, has_audio: bool, smallest: int) -> str:
    need = min_size_mb(src, has_audio, smallest)
    mins = src.duration / 60
    length = f"{mins:.0f} minutes" if mins >= 2 else f"{src.duration:.0f} seconds"
    return (f"{length} of video can't fit in {target_mb:g} MB and still be watchable. "
            f"Choose at least {need:g} MB, or trim it to a shorter part.")
