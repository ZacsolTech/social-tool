"""Unit tests for the Video Splitter's logic: FFmpeg output parsing, pause detection, keyframe snapping,
segment checks, file names and the shape of the FFmpeg commands. No video is decoded here."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from fastapi import HTTPException

from app.reframe.media import MediaInfo
from app.split import analyze, cut
from app.split import jobs as sjobs
from app.split.api import SegmentIn, check_segments


def info(**kw) -> MediaInfo:
    base = dict(duration=60.0, width=1920, height=1080, fps=30.0, fps_str="30/1", has_audio=True, vcodec="h264",
                rotation=0, hdr=False, size=50_000_000)
    return MediaInfo(**{**base, **kw})


# ---------------------------------------------------------------- parsing


def test_keyframes_are_parsed_sorted_and_made_file_relative():
    text = "1.500000,K__\n1.533333,___\n3.500000,K_\n bad line\nN/A,K__\n2.000000,K__\n3.500000,K__\n"
    assert analyze.parse_keyframes(text, start_time=1.5) == [0.0, 0.5, 2.0]


def test_too_many_keyframes_are_thinned_evenly():
    text = "\n".join(f"{i / 30:.6f},K__" for i in range(analyze.MAX_KEYFRAMES * 2))
    out = analyze.parse_keyframes(text)
    assert len(out) == analyze.MAX_KEYFRAMES and out[0] == 0.0 and out == sorted(out)


def test_scene_log_is_parsed_and_flashes_merged():
    log = (b"[Parsed_metadata_2 @ 0x1] frame:0    pts:120    pts_time:4.0\n"
           b"[Parsed_metadata_2 @ 0x1] lavfi.scene_score=0.91\n"
           b"[Parsed_metadata_2 @ 0x1] frame:1    pts:126    pts_time:4.2\n"     # a flash right after: merged
           b"[Parsed_metadata_2 @ 0x1] lavfi.scene_score=0.55\n"
           b"[Parsed_metadata_2 @ 0x1] frame:2    pts:240    pts_time:8.033\n"
           b"[Parsed_metadata_2 @ 0x1] lavfi.scene_score=0.40\n"
           b"some other line pts_time:9.0 without a score\n")
    assert analyze.parse_scenes(log) == [4.0, 8.033]


# ---------------------------------------------------------------- pauses + waveform


def _speech(pattern: list[tuple[float, float]], level: float, floor: float, hop: float = analyze.HOP_SEC) -> np.ndarray:
    """A loudness curve: `level` dB while talking, `floor` dB in the (start, end) pauses."""
    n = int(30 / hop)
    db = np.full(n, level, np.float32)
    for a, b in pattern:
        db[int(a / hop):int(b / hop)] = floor
    return db + np.random.default_rng(0).normal(0, 1.0, n).astype(np.float32)


@pytest.mark.parametrize("level,floor", [(-18, -55), (-30, -45), (-12, -38)])
def test_pauses_found_for_loud_quiet_and_noisy_recordings(level, floor):
    gaps = [(5.0, 5.6), (12.0, 13.5), (20.0, 20.4)]
    found = analyze.find_pauses(_speech(gaps, level, floor))
    assert len(found) == 3
    for (a, b), (fa, fb) in zip(gaps, found, strict=True):
        assert abs(fa - a) <= 0.15 and abs(fb - b) <= 0.15


def test_breaths_shorter_than_a_pause_are_ignored():
    found = analyze.find_pauses(_speech([(5.0, 5.1), (9.0, 9.15), (15.0, 16.0)], -18, -55))
    assert len(found) == 1 and abs(found[0][0] - 15.0) < 0.15


def test_constant_music_has_no_pauses_but_real_silence_counts():
    db = np.full(600, -14.0, np.float32)
    assert analyze.find_pauses(db) == []
    db[200:240] = -80                                   # 2 s of digital silence in the music
    assert analyze.find_pauses(db) == [(10.0, 12.0)]


def test_peaks_are_normalised_and_bounded():
    quiet = np.array([-80, -60, -45, -30], np.float32)      # a quiet recording still fills the track
    assert analyze.peaks_from_db(quiet) == [0.0, 0.0, 0.5, 1.0]
    assert analyze.peaks_from_db(np.array([-90, -70], np.float32)) == [0.0, 0.0]
    assert len(analyze.peaks_from_db(np.zeros(20_000, np.float32) - 20)) == analyze.MAX_PEAKS
    assert analyze.find_pauses(np.zeros(0, np.float32)) == [] and analyze.peaks_from_db(np.zeros(0, np.float32)) == []


def test_filmstrip_plan_follows_length_and_shape():
    assert analyze.filmstrip_plan(5, info()) == (8, 160, 90)           # at least 8 thumbnails
    assert analyze.filmstrip_plan(45.2, info())[0] == 46               # about one per second
    assert analyze.filmstrip_plan(3 * 3600, info())[0] == 120          # capped
    assert analyze.filmstrip_plan(60, info(width=1080, height=1920))[1:] == (50, 90)   # portrait tiles


# ---------------------------------------------------------------- keyframe snapping


def test_snap_start_picks_the_keyframe_at_or_before():
    keys = [0.0, 2.0, 4.0, 6.0]
    assert cut.snap_start(3.9, keys) == 2.0
    assert cut.snap_start(4.0, keys) == 4.0
    assert cut.snap_start(3.97, keys) == 4.0                 # float rounding from the page
    assert cut.snap_start(100, keys) == 6.0
    assert cut.snap_start(1.0, []) == 1.0


def test_fast_join_never_plays_anything_twice():
    keys = [0.0, 2.0, 4.0, 6.0, 8.0]
    segs = [sjobs.Segment(0.0, 3.0, "a"), sjobs.Segment(3.0, 5.0, "b"), sjobs.Segment(7.0, 9.0, "c")]
    out = sjobs._snap_fast(segs, keys, join=True)
    assert [(g.start, g.end) for g in out] == [(0.0, 2.0), (2.0, 5.0), (6.0, 9.0)]
    # Separate files may overlap a little: each part must be complete.
    out = sjobs._snap_fast(segs, keys, join=False)
    assert [(g.start, g.end) for g in out] == [(0.0, 3.0), (2.0, 5.0), (6.0, 9.0)]
    # A part swallowed by the snap merges into the one before.
    out = sjobs._snap_fast([sjobs.Segment(0.0, 2.05, "a"), sjobs.Segment(2.05, 3.0, "b")], [0.0, 2.0], join=True)
    assert [(g.start, g.end) for g in out] == [(0.0, 2.0), (2.0, 3.0)]
    # Reordered parts: the trim follows time, not the list, and the list order is kept.
    out = sjobs._snap_fast([segs[2], segs[1], segs[0]], keys, join=True)
    assert [(g.start, g.end) for g in out] == [(6.0, 9.0), (2.0, 5.0), (0.0, 2.0)]


# ---------------------------------------------------------------- segment checks


def seg(a: float, b: float, name: str = "") -> SegmentIn:
    return SegmentIn(start=a, end=b, name=name)


def test_segments_are_checked_and_clamped():
    out = check_segments([seg(0, 10), seg(10, 20.04, "  Intro\n part ")], 20.0)
    assert [(g.start, g.end, g.name) for g in out] == [(0, 10, ""), (10, 20.0, "Intro part")]
    with pytest.raises(HTTPException, match="overlaps"):
        check_segments([seg(0, 10), seg(9, 12)], 20)
    # Any order is fine (it's the order of the files / the join), as long as nothing overlaps.
    out = check_segments([seg(12, 18, "b"), seg(0, 5, "a")], 20)
    assert [(g.start, g.name) for g in out] == [(12, "b"), (0, "a")]
    with pytest.raises(HTTPException, match="Part 1 overlaps part 2"):
        check_segments([seg(4, 8), seg(0, 5)], 20)
    with pytest.raises(HTTPException, match="too short"):
        check_segments([seg(0, 0.1)], 20)
    with pytest.raises(HTTPException, match="after the end"):
        check_segments([seg(25, 30)], 20)
    with pytest.raises(HTTPException, match="up to 100 parts"):
        check_segments([seg(i, i + 0.5) for i in range(101)], 200)
    assert len(SegmentIn(start=0, end=1, name="x" * 300).name) <= 80


def test_file_names_are_safe_and_unique(tmp_path):
    job = sjobs.Job(id="a" * 16, ip="1", source={"type": "upload"}, title="My Trip: Day 1 (final).mov", dir=tmp_path)
    assert sjobs._file_name(job, 3, "", False) == "My-Trip-Day-1-final-part-03.mp4"
    assert sjobs._file_name(job, 3, "Beach / sunset?", False) == "Beach-sunset.mp4"
    assert sjobs._file_name(job, 1, "", True) == "My-Trip-Day-1-final-edited.mp4"


# ---------------------------------------------------------------- commands


def test_precise_command_is_frame_accurate_and_tagged():
    c = cut.precise_cmd(Path("in.mp4"), info(colors="bt709"), 3.5, 9.25, Path("out.mp4"))
    assert c[c.index("-ss") + 1] == "3.500" and c.index("-ss") < c.index("-i")      # input seek, re-encoded
    assert c[c.index("-t") + 1] == "5.750"
    vf = c[c.index("-vf") + 1]
    assert "fps=30/1" in vf and "scale=1920:1080" in vf and "setparams=colorspace=bt709" in vf
    assert "libx264" in c and "aac" in c and "+faststart" in c and "-map_metadata" in c
    pcm = cut.precise_cmd(Path("in.mp4"), info(), 0, 2, Path("p.mkv"), pcm=True)
    assert "pcm_s16le" in pcm and "matroska" in pcm and "-ss" not in pcm


def test_fast_command_copies_and_tags_hevc():
    c = cut.fast_cmd(Path("in.mp4"), info(vcodec="hevc"), 4.0, 8.0, Path("o.mp4"))
    assert c[c.index("-ss") + 1] == "4.001" and "copy" in c and c[c.index("-tag:v") + 1] == "hvc1"
    assert float(c[c.index("-t") + 1]) < 4.0                          # stops before the next keyframe
    assert "-ss" not in cut.fast_cmd(Path("in.mp4"), info(), 0.0, 8.0, Path("o.mp4"))


def test_concat_scripts_quote_paths_and_add_the_start_offset(tmp_path):
    src = tmp_path / "it's here.mp4"
    text = cut.concat_list(src, [(0.0, 2.0), (6.5, 9.0)], offset=1.5)
    assert text.startswith("ffconcat version 1.0") and "it'\\''s here.mp4" in text
    assert "inpoint 1.500000" in text and "outpoint 10.500000" in text and text.count("file ") == 2
    assert cut.file_list([tmp_path / "a.mkv", tmp_path / "b.mkv"]).count("file ") == 2


def test_hdr_is_tone_mapped_only_in_precise(monkeypatch):
    monkeypatch.setattr("app.split.cut.tonemap_prefix", lambda i: "tonemap=hable," if i.hdr else "")
    assert cut.video_filter(info(hdr=True)).startswith("tonemap=hable,fps=")
    assert not cut.video_filter(info()).startswith("tonemap")


def test_lengths_in_messages_read_naturally():
    assert [sjobs.human_duration(x) for x in (1, 20, 89, 600, 3600, 5400, 7200, 10800 + 600)] == [
        "1 second", "20 seconds", "89 seconds", "10 minutes", "60 minutes", "90 minutes", "2 hours", "3 hours 10 minutes"]
