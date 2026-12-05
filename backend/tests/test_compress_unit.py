"""Unit tests for the Video Compressor: the plan (sizes, bitrates, frame rates, presets) and the ffmpeg
commands it turns into. No encoding here; see test_compress_api.py for real files."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.compress import encode
from app.compress.plan import (
    LADDER,
    MB,
    PRESETS,
    SIZE_MARGIN,
    Choice,
    PlanError,
    Source,
    audio_for_budget,
    fit_short,
    make_plan,
    min_size_mb,
    pick_fps,
    x264_preset,
)
from app.reframe.media import MediaInfo

HD = dict(width=1920, height=1080, fps=30.0, has_audio=True)


def src(duration: float = 60, **kw) -> Source:
    return Source(duration=duration, **{**HD, **kw})


def info(**kw) -> MediaInfo:
    base = dict(duration=60.0, width=1920, height=1080, fps=30.0, fps_str="30/1", has_audio=True, vcodec="h264",
                rotation=0, hdr=False, size=50_000_000)
    return MediaInfo(**{**base, **kw})


# ---------------------------------------------------------------- helpers


@pytest.mark.parametrize(("w", "h", "short", "want"), [
    (1920, 1080, 720, (1280, 720)),
    (1080, 1920, 720, (720, 1280)),        # portrait: the short side is the width
    (1920, 1080, 2160, (1920, 1080)),      # never upscaled
    (1279, 719, 1080, (1278, 718)),        # odd sizes made even
    (3840, 2160, 480, (854, 480)),
])
def test_fit_short(w, h, short, want):
    assert fit_short(w, h, short) == want


def test_pick_fps_halves_cleanly_or_caps():
    assert pick_fps(60, 30) == 30
    assert pick_fps(59.94, 30) == pytest.approx(29.97)
    assert pick_fps(50, 30) == 25
    assert pick_fps(25, 30) == 25            # already under the cap
    assert pick_fps(120, 30) == 30           # half (60) is still over the cap
    assert pick_fps(48, None) == 48


def test_audio_shrinks_with_the_budget():
    assert audio_for_budget(5000, True, 128) == (128, 2)
    assert audio_for_budget(800, True, 128) == (96, 2)
    assert audio_for_budget(300, True, 128) == (64, 2)
    assert audio_for_budget(150, True, 128) == (48, 1)
    assert audio_for_budget(80, True, 128) == (32, 1)
    assert audio_for_budget(5000, False, 128) == (0, 0)


def test_encoder_preset_gets_faster_for_big_jobs():
    assert x264_preset(30, 1920, 1080, 30, 2) == "medium"
    assert x264_preset(600, 1920, 1080, 30, 2) == "fast"
    assert x264_preset(1800, 1920, 1080, 30, 2) == "faster"
    assert x264_preset(3600, 1920, 1080, 30, 2) == "veryfast"


# ---------------------------------------------------------------- size plans


@pytest.mark.parametrize("pid", ["whatsapp", "discord", "email"])
@pytest.mark.parametrize("duration", [10, 60, 240, 900])
def test_size_presets_always_budget_under_the_limit(pid, duration):
    p = make_plan(src(duration), Choice(preset=pid))
    limit = PRESETS[pid].target_mb * MB
    assert p.mode == "size" and p.passes == 2 and p.target_bytes == limit
    planned = (p.video_kbps + p.audio_kbps) * 1000 / 8 * duration
    assert planned <= limit * SIZE_MARGIN + 1
    assert p.estimate_bytes < limit
    assert p.fps <= 30
    assert min(p.width, p.height) <= PRESETS[pid].max_short


def test_long_video_gets_a_smaller_picture_not_mush():
    short = make_plan(src(20), Choice(preset="discord"))
    long = make_plan(src(400), Choice(preset="discord"))
    assert min(short.width, short.height) > min(long.width, long.height)
    assert min(long.width, long.height) in LADDER


def test_tight_budget_lowers_the_frame_rate():
    p = make_plan(src(600, fps=60), Choice(preset="discord"))
    assert p.fps == 24 and p.fps_changed


def test_impossible_size_says_what_would_work():
    with pytest.raises(PlanError) as e:
        make_plan(src(3600), Choice(preset="discord"))
    assert e.value.min_mb and e.value.min_mb > 10
    assert "can't fit in 10 MB" in e.value.message and f"{e.value.min_mb:g} MB" in e.value.message
    # ...and that suggestion really works.
    make_plan(src(3600), Choice(preset="custom", mode="size", target_mb=e.value.min_mb))


def test_a_video_already_under_the_limit_is_never_refused():
    """30 minutes of slides in 456 KB is 'too long' for 10 MB by the numbers, but it's already under it."""
    tiny = Source(duration=1800, full_duration=1800, size=456_000, width=160, height=90, fps=5, has_audio=True)
    p = make_plan(tiny, Choice(preset="discord"))
    assert p.estimate_bytes <= 456_000 * 1.02 and p.target_bytes == 10 * MB
    # A trimmed part isn't covered by that proof: the usual check applies.
    with pytest.raises(PlanError):
        make_plan(Source(duration=1700, full_duration=1800, size=456_000, width=160, height=90, fps=5, has_audio=True),
                  Choice(preset="custom", mode="size", target_mb=0.5))


@pytest.mark.parametrize(("w", "h", "fps"), [(160, 90, 5), (1920, 1080, 30), (426, 240, 24)])
@pytest.mark.parametrize("duration", [5, 60, 600, 1800])
@pytest.mark.parametrize("target", [0.5, 1, 4, 10, 16])
def test_planned_bitrate_always_fits_the_target(w, h, fps, duration, target):
    """Whatever the picture size, the bits we ask the encoder for fit the limit, or the plan is refused."""
    s = Source(duration=duration, width=w, height=h, fps=fps, has_audio=True, size=10**10, full_duration=duration)
    try:
        p = make_plan(s, Choice(preset="custom", mode="size", target_mb=target))
    except PlanError as e:
        assert e.min_mb and e.min_mb > target
        return
    assert (p.video_kbps + p.audio_kbps) * 1000 / 8 * duration <= target * MB * SIZE_MARGIN + 1


def test_a_light_video_is_not_blown_up_to_the_whole_limit():
    """317 KB for Discord's 10 MB: the limit is a ceiling. The plan spends about what the video already uses."""
    light = src(5, width=1080, height=1920, size=317_000, full_duration=5)
    plan = make_plan(light, Choice(preset="discord"))
    assert (plan.width, plan.height) == (720, 1280)
    total_bytes = (plan.video_kbps + plan.audio_kbps) * 1000 / 8 * 5
    assert total_bytes < 317_000 and plan.estimate_bytes < 330_000
    # A heavy video still gets the whole budget.
    heavy = make_plan(src(60, size=500 * 1_000_000, full_duration=60), Choice(preset="discord"))
    assert (heavy.video_kbps + heavy.audio_kbps) * 1000 / 8 * 60 > 9_000_000


def test_min_size_grows_with_length():
    assert min_size_mb(src(60), True) < min_size_mb(src(600), True)
    assert min_size_mb(src(600), False) < min_size_mb(src(600), True)


def test_custom_size_and_mute():
    p = make_plan(src(30), Choice(preset="custom", mode="size", target_mb=3, mute=True))
    assert p.audio_kbps == 0 and p.audio_channels == 0 and p.target_bytes == 3 * MB


def test_hevc_keeps_a_bigger_picture_for_the_same_size():
    h264 = make_plan(src(120), Choice(preset="custom", mode="size", target_mb=8))
    h265 = make_plan(src(120), Choice(preset="custom", mode="size", target_mb=8, codec="h265"))
    assert h265.codec == "h265"
    assert h265.width * h265.height >= h264.width * h264.height


def test_user_resolution_and_fps_caps_win_over_the_preset():
    p = make_plan(src(30, fps=60), Choice(preset="email", resolution=480, fps=24))
    assert min(p.width, p.height) == 480 and p.fps == 24


# ---------------------------------------------------------------- quality plans


def test_quality_presets_follow_the_platform():
    ig = make_plan(src(60, fps=60), Choice(preset="instagram"))
    assert ig.mode == "quality" and ig.crf == PRESETS["instagram"].crf and ig.maxrate_kbps
    assert (ig.width, ig.height) == (1920, 1080) and ig.fps == 60 and ig.passes == 1
    yt4k = make_plan(Source(duration=60, width=3840, height=2160, fps=30, has_audio=True), Choice(preset="youtube"))
    assert (yt4k.width, yt4k.height) == (3840, 2160) and yt4k.maxrate_kbps is None
    web = make_plan(src(60), Choice(preset="web"))
    assert min(web.width, web.height) == 720 and web.fps == 30


def test_quality_levels_move_the_crf():
    crfs = [make_plan(src(), Choice(preset="tiktok", quality=q)).crf for q in ("high", "balanced", "small")]
    assert crfs[0] < crfs[1] < crfs[2]
    custom = [make_plan(src(), Choice(preset="custom", mode="quality", quality=q)).crf for q in ("high", "balanced", "small")]
    assert custom == [21, 24, 28]


def test_quality_estimate_never_beats_the_sources_own_bitrate_by_much():
    tiny = Source(duration=60, full_duration=60, size=3_000_000, **HD)   # 400 kbps source
    p = make_plan(tiny, Choice(preset="youtube"))
    assert p.estimate_bytes <= 3_000_000 * 1.2


def test_unknown_preset_is_refused():
    with pytest.raises(PlanError):
        make_plan(src(), Choice(preset="myspace"))


def test_presets_are_complete():
    for p in PRESETS.values():
        if p.mode == "size":
            assert p.target_mb and p.crf is None
        else:
            assert p.crf is not None and p.target_mb is None
        assert p.label and p.hint and p.group in ("send", "post")


# ---------------------------------------------------------------- ffmpeg commands


def _arg(cmd: list[str], flag: str) -> str:
    return cmd[cmd.index(flag) + 1]


def test_two_pass_commands(tmp_path):
    plan = make_plan(src(60), Choice(preset="whatsapp"))
    log = tmp_path / "pass"
    p1 = encode.build_cmd(Path("in.mp4"), info(), plan, None, 0, 60, pass_no=1, passlog=log)
    p2 = encode.build_cmd(Path("in.mp4"), info(), plan, tmp_path / "out.mp4", 0, 60, pass_no=2, passlog=log)
    assert p1[-4:] == ["-an", "-f", "null", "-"]
    assert _arg(p1, "-pass") == "1" and _arg(p2, "-pass") == "2"
    assert _arg(p2, "-passlogfile") == "pass"                 # bare name: runs inside the job folder
    assert _arg(p2, "-b:v") == f"{plan.video_kbps}k"
    assert "aq-mode=3" in _arg(p2, "-x264-params")
    assert _arg(p2, "-c:a") == "aac" and _arg(p2, "-b:a") == f"{plan.audio_kbps}k"
    assert "scale=1280:720" in _arg(p2, "-vf")
    # Privacy (GPS location lives in the metadata) and instant playback.
    assert _arg(p2, "-map_metadata") == "-1" and _arg(p2, "-movflags") == "+faststart"


def test_progress_never_goes_back_when_the_size_is_fine_tuned(tmp_path, monkeypatch):
    """Pass 2 lands over the limit and runs again ("Fine-tuning the size"): the bar keeps moving forward."""
    plan = make_plan(src(60), Choice(preset="whatsapp"))
    sizes = iter([plan.target_bytes + 500_000, plan.target_bytes - 500_000])   # over once, then under

    def fake_run(cmd, duration, report, cancelled, cwd=None):
        for i in range(11):
            report(i / 10)
        if cmd[-1] != "-":                                                      # pass 2 writes the file
            Path(cmd[-1]).write_bytes(b"x" * next(sizes))

    monkeypatch.setattr(encode, "_run", fake_run)
    monkeypatch.setattr(encode, "_check", lambda path, duration: None)
    seen: list[float] = []
    stages: list[str] = []
    out = tmp_path / "out.mp4"
    encode.encode(Path("in.mp4"), info(), plan, out, tmp_path, 0, 60, seen.append, lambda: False, stages.append)
    assert "Fine-tuning the size" in stages and out.stat().st_size < plan.target_bytes
    assert all(b >= a for a, b in zip(seen, seen[1:])), "progress went backwards"
    assert seen[-1] < 1.0 and max(seen) == pytest.approx(seen[-1])


def test_quality_command_and_trim(tmp_path):
    plan = make_plan(src(20), Choice(preset="instagram"))
    cmd = encode.build_cmd(Path("in.mp4"), info(), plan, tmp_path / "o.mp4", 5.5, 20)
    assert _arg(cmd, "-crf") == str(plan.crf) and _arg(cmd, "-maxrate") == f"{plan.maxrate_kbps}k"
    assert _arg(cmd, "-ss") == "5.500" and _arg(cmd, "-t") == "20.000"
    assert "-pass" not in cmd and "scale=" not in _arg(cmd, "-vf")   # same size: no resize


def test_mute_and_hevc_commands(tmp_path):
    plan = make_plan(src(30), Choice(preset="custom", mode="quality", mute=True, codec="h265"))
    cmd = encode.build_cmd(Path("in.mp4"), info(), plan, tmp_path / "o.mp4", 0, 30)
    assert "-an" in cmd and "-c:a" not in cmd
    assert _arg(cmd, "-c:v") == "libx265" and _arg(cmd, "-tag:v") == "hvc1"
    sized = make_plan(src(30), Choice(preset="custom", mode="size", target_mb=5, codec="h265"))
    p2 = encode.build_cmd(Path("in.mp4"), info(), sized, tmp_path / "o.mp4", 0, 30, pass_no=2, passlog=tmp_path / "pass")
    assert "pass=2:stats=pass" in _arg(p2, "-x265-params")


def test_fps_change_and_hdr_in_filter():
    plan = make_plan(src(60, fps=60), Choice(preset="discord"))
    vf = encode.video_filter(info(fps=60.0), plan)
    assert "fps=30" in vf and vf.endswith("range=tv")


def test_copy_command_keeps_streams(tmp_path):
    cmd = encode.copy_cmd(Path("in.mp4"), tmp_path / "o.mp4", mute=False)
    assert _arg(cmd, "-c") == "copy" and "0:a:0?" in cmd
    assert "-an" in encode.copy_cmd(Path("in.mp4"), tmp_path / "o.mp4", mute=True)
