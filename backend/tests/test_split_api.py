"""Integration tests for the Video Splitter: real uploads and real FFmpeg through the HTTP API.

The test video has four coloured shots (red, test pattern, blue, green: 5 s each), a tone with a pause every
4 seconds and a keyframe every 2 seconds, so every check can look at *what* ended up in a part: the colour of
its first frame, where the shots change, whether the sound lines up, whether a lossless part really is the
original frames."""

from __future__ import annotations

import hashlib
import io
import subprocess
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import jobs as dl_jobs
from app.compress import api as kapi
from app.compress import jobs as kjobs
from app.config import get_settings
from app.main import app
from app.reframe import api as rapi
from app.reframe import jobs as rjobs
from app.reframe.media import ffmpeg_bin, ffprobe_bin, probe
from app.split import api as sapi
from app.split import cut
from app.split import jobs as sjobs
from tests.conftest import wait_for
from tests.test_api import upload

OTHER = {"x-forwarded-for": "203.0.113.9"}


@pytest.fixture
def client(isolated, monkeypatch):
    monkeypatch.setattr(sjobs, "JOBS_DIR", isolated / "split")
    monkeypatch.setattr(kjobs, "JOBS_DIR", isolated / "compress")
    for mod in (sjobs, kjobs):
        mod._jobs.clear()
        mod._waiting.clear()
    for limits in (sapi._minute, sapi._daily, kapi._minute, kapi._daily, rapi._minute, rapi._daily):
        limits.clear()
    with TestClient(app) as c:
        yield c
    for j in list(sjobs._jobs.values()):
        j.cancel.set()
        j.scene_cancel.set()


def _make(path: Path, extra_in: list[str] | None = None, extra_out: list[str] | None = None) -> Path:
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "color=c=red:s=640x360:r=30:d=5",
                    "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=5",
                    "-f", "lavfi", "-i", "color=c=blue:s=640x360:r=30:d=5",
                    "-f", "lavfi", "-i", "color=c=green:s=640x360:r=30:d=5",
                    "-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=20", *(extra_in or []),
                    "-filter_complex", "[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0[v];"
                                       "[4:a]volume='if(lt(mod(t,4),3),1,0)':eval=frame[a]",
                    "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-g", "60", "-keyint_min", "60",
                    "-sc_threshold", "0", "-preset", "ultrafast", "-c:a", "aac", *(extra_out or []), str(path)],
                   check=True)
    return path


@pytest.fixture(scope="session")
def shots(tmp_path_factory) -> dict[str, Path]:
    d = tmp_path_factory.mktemp("split")
    talk = _make(d / "talk.mp4")
    offset = d / "offset.mp4"           # starts at 1.5 s on its own clock, like many phone recordings
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-i", str(talk), "-c", "copy",
                    "-output_ts_offset", "1.5", str(offset)], check=True)
    webm = d / "talk.webm"              # VP9 + Opus: can't be stream-copied into an MP4 -> Precise only
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-i", str(talk), "-t", "6",
                    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "300k",
                    "-c:a", "libopus", str(webm)], check=True)
    return {"talk": talk, "offset": offset, "webm": webm}


# ---------------------------------------------------------------- helpers


def colour_at(path: Path, t: float) -> str:
    raw = subprocess.run([ffmpeg_bin(), "-v", "error", "-ss", f"{t:.3f}", "-i", str(path), "-frames:v", "1",
                          "-vf", "scale=16:9", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    r, g, b = np.frombuffer(raw, np.uint8).reshape(9, 16, 3).reshape(-1, 3).mean(axis=0)
    if r > 150 and g < 90 and b < 90:
        return "red"
    if b > 150 and r < 90 and g < 90:
        return "blue"
    if g > 90 and r < 90 and b < 90:
        return "green"
    return "pattern"


def stream_durations(path: Path) -> dict[str, float]:
    out = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0",
                          str(path)], capture_output=True, text=True).stdout.split()
    return {k: float(v) for k, v in (line.split(",") for line in out)}


def frame_hashes(path: Path, start: float, n: int) -> list[str]:
    raw = subprocess.run([ffmpeg_bin(), "-v", "error", "-ss", f"{start:.3f}", "-i", str(path), "-frames:v", str(n),
                          "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"], capture_output=True).stdout
    size = 640 * 360 * 3 // 2
    return [hashlib.md5(raw[i:i + size]).hexdigest() for i in range(0, len(raw), size)]


def create(c: TestClient, path: Path, headers: dict | None = None, title: str | None = None) -> dict:
    uid = upload(c, path, headers=headers)
    r = c.post("/api/split/jobs", json={"source": {"type": "upload", "id": uid}, "title": title}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def settled(c: TestClient, jid: str, timeout: float = 180) -> dict:
    out: dict = {}

    def done() -> bool:
        nonlocal out
        out = c.get(f"/api/split/jobs/{jid}").json()
        return out["state"] not in sjobs.ACTIVE
    wait_for(done, timeout, 0.1)
    return out


def ready(c: TestClient, path: Path, **kw) -> dict:
    job = settled(c, create(c, path, **kw)["id"])
    assert job["state"] == "ready", job["error"]
    return job


def split(c: TestClient, jid: str, segments: list, mode: str = "precise", output: str = "separate",
          headers: dict | None = None) -> dict:
    segs = [{"start": s[0], "end": s[1], **({"name": s[2]} if len(s) > 2 else {})} for s in segments]
    r = c.post(f"/api/split/jobs/{jid}/split", json={"segments": segs, "mode": mode, "output": output}, headers=headers)
    assert r.status_code == 200, r.text
    job = settled(c, jid)
    assert job["state"] == "done", job["error"]
    return job


def fetch(c: TestClient, part: dict, tmp: Path) -> Path:
    r = c.get(part["url"])
    assert r.status_code == 200 and r.headers["content-type"] == "video/mp4"
    assert "attachment" in r.headers["content-disposition"] and part["file_name"] in r.headers["content-disposition"]
    assert len(r.content) == part["size"]
    p = tmp / part["file_name"]
    p.write_bytes(r.content)
    return p


# ---------------------------------------------------------------- preparing


def test_prepare_gives_the_editor_everything_it_needs(client, shots):
    job = create(client, shots["talk"], title="Team call.mp4")
    assert job["state"] in ("queued", "preparing", "ready") and not job["parts"]
    seen: set[str] = set()

    def track() -> bool:
        j = client.get(f"/api/split/jobs/{job['id']}").json()
        seen.add(j["stage"])
        return j["state"] == "ready"
    wait_for(track, 120, 0.05)
    job = client.get(f"/api/split/jobs/{job['id']}").json()
    assert job["prepared"] and job["fast_ok"] and job["title"] == "Team call.mp4"
    assert job["info"]["duration"] == pytest.approx(20, abs=0.1) and job["info"]["width"] == 640
    fs = job["filmstrip"]
    assert fs["count"] == 20 and fs["cols"] == 10 and fs["rows"] == 2 and fs["tile_h"] == 90
    img = client.get(fs["url"])
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg" and len(img.content) > 2000

    a = client.get(f"/api/split/jobs/{job['id']}/analysis").json()
    assert a["keyframes"][:4] == [0.0, 2.0, 4.0, 6.0] and a["has_audio"]
    assert len(a["peaks"]) == 400 and max(a["peaks"]) == 1.0 and min(a["peaks"]) < 0.2
    # The tone stops for a second every 4 s: those are the pauses.
    starts = [p[0] for p in a["pauses"]]
    assert [round(s) for s in starts[:4]] == [3, 7, 11, 15]

    # Scene changes arrive a moment later, on their own thread.
    wait_for(lambda: client.get(f"/api/split/jobs/{job['id']}").json()["scenes"]["state"] == "done", 120)
    j2 = client.get(f"/api/split/jobs/{job['id']}").json()
    assert j2["analysis_rev"] > job["analysis_rev"]
    scenes = client.get(f"/api/split/jobs/{job['id']}/analysis").json()["scenes"]
    assert scenes == pytest.approx([5.0, 10.0, 15.0], abs=0.07)

    src = client.get(job["source"]["url"], headers={"Range": "bytes=0-99"})
    assert src.status_code == 206 and len(src.content) == 100


def test_precise_split_into_named_parts_with_zip(client, shots, tmp_path):
    job = ready(client, shots["talk"], title="Team call.mp4")
    job = split(client, job["id"], [(0, 4.5, "Intro"), (4.5, 12.3), (12.3, 20.0, "Intro")])
    parts = job["parts"]
    assert [p["state"] for p in parts] == ["done"] * 3
    assert [p["file_name"] for p in parts] == ["Intro.mp4", "Team-call-part-02.mp4", "Intro-03.mp4"]
    files = [fetch(client, p, tmp_path) for p in parts]
    for f, want in zip(files, (4.5, 7.8, 7.7), strict=True):
        got = probe(f)
        assert got.duration == pytest.approx(want, abs=0.1) and got.has_audio and (got.width, got.height) == (640, 360)
        d = stream_durations(f)
        assert abs(d["video"] - d["audio"]) < 0.1                       # sound lines up with the picture
    # Frame-accurate: part 2 starts at 4.5 (red), the pattern begins exactly 0.5 s in; part 3 is blue then green.
    assert colour_at(files[1], 0.0) == "red" and colour_at(files[1], 0.45) == "red"
    assert colour_at(files[1], 0.55) == "pattern" and colour_at(files[1], 5.6) == "blue"
    assert colour_at(files[2], 0.0) == "blue" and colour_at(files[2], 3.0) == "green"
    for p in parts:
        t = client.get(p["thumb"])
        assert t.status_code == 200 and t.headers["content-type"] == "image/jpeg"

    z = client.get(job["zip"]["url"])
    assert z.status_code == 200 and "Team-call-klyprima-parts.zip" in z.headers["content-disposition"]
    names = zipfile.ZipFile(io.BytesIO(z.content)).namelist()
    assert names == ["01-Intro.mp4", "02-Team-call-part-02.mp4", "03-Intro-03.mp4"]
    assert job["zip"]["count"] == 3 and job["zip"]["size"] == sum(p["size"] for p in parts)
    assert client.get(job["zip"]["url"]).content == z.content          # built once, then served as is


def test_fast_split_is_lossless_and_starts_on_keyframes(client, shots, tmp_path):
    job = ready(client, shots["talk"])
    # 5.3 isn't a keyframe: a lossless part can only start at 4.0 (the page snaps there too).
    job = split(client, job["id"], [(0, 5.3), (5.3, 20)], mode="fast")
    a, b = (fetch(client, p, tmp_path) for p in job["parts"])
    assert job["parts"][1]["start"] == 4.0
    assert probe(a).duration == pytest.approx(5.3, abs=0.1) and probe(b).duration == pytest.approx(16, abs=0.1)
    # Bit-for-bit the original frames (nothing was re-encoded).
    assert frame_hashes(b, 0, 12) == frame_hashes(shots["talk"], 4.0, 12)
    assert colour_at(b, 0.5) == "red" and colour_at(b, 1.5) == "pattern"


def test_keep_some_parts_and_join_them_precise(client, shots, tmp_path):
    job = ready(client, shots["talk"], title="Lecture")
    job = split(client, job["id"], [(1, 3), (9, 12, "Best bit"), (16, 18)], output="join")
    (p,) = job["parts"]
    assert p["file_name"] == "Lecture-edited.mp4" and job["zip"] is None
    f = fetch(client, p, tmp_path)
    assert probe(f).duration == pytest.approx(7.0, abs=0.08)
    d = stream_durations(f)
    assert abs(d["video"] - d["audio"]) < 0.06                          # no sound gaps at the joins
    assert [colour_at(f, t) for t in (1.0, 2.5, 3.5, 5.5)] == ["red", "pattern", "blue", "green"]


@pytest.mark.parametrize("mode", ["precise", "fast"])
def test_parts_come_out_in_the_order_chosen(client, shots, tmp_path, mode):
    """The editor can reorder parts: the list order is the order of the join and of the numbered files."""
    job = ready(client, shots["talk"])
    job = split(client, job["id"], [(16, 18, "Green"), (0, 2, "Red")], mode=mode, output="join")
    f = fetch(client, job["parts"][0], tmp_path)
    assert probe(f).duration == pytest.approx(4.0, abs=0.15)
    assert [colour_at(f, t) for t in (1.0, 3.0)] == ["green", "red"]
    job = split(client, job["id"], [(10, 12), (0, 2)], mode=mode)
    assert [p["file_name"] for p in job["parts"]] == ["talk-part-01.mp4", "talk-part-02.mp4"]
    assert colour_at(fetch(client, job["parts"][0], tmp_path), 0.5) == "blue"
    assert colour_at(fetch(client, job["parts"][1], tmp_path), 0.5) == "red"


@pytest.mark.parametrize("name", ["talk", "offset"])
def test_fast_join_on_files_that_do_not_start_at_zero(client, shots, tmp_path, name):
    job = ready(client, shots[name])
    keys = client.get(f"/api/split/jobs/{job['id']}/analysis").json()["keyframes"]
    k = keys[0]
    job = split(client, job["id"], [(k, k + 2), (k + 10, k + 12)], mode="fast", output="join")
    f = fetch(client, job["parts"][0], tmp_path)
    assert probe(f).duration == pytest.approx(4.0, abs=0.15)
    assert colour_at(f, 1.0) == "red" and colour_at(f, 3.0) == "blue"


def test_split_again_and_cancel(client, shots, tmp_path, monkeypatch):
    job = ready(client, shots["talk"])
    first = split(client, job["id"], [(0, 10), (10, 20)])
    old_url = first["parts"][0]["url"]
    again = split(client, job["id"], [(2, 6)], mode="fast")
    assert again["version"] == first["version"] + 1 and len(again["parts"]) == 1
    assert client.get(again["parts"][0]["url"]).status_code == 200
    assert len(list(Path(sjobs.get(job["id"]).dir).glob("part-*.mp4"))) == 1   # the old parts are gone
    r = client.get(old_url)                                        # a link to a replaced part never serves the new one
    assert r.status_code == 404 and "newer split" in r.json()["detail"]

    # Cancelling a split goes back to the editor, with nothing left behind.
    started = []

    def slow_run(cmd, duration, report, cancelled, what=""):
        started.append(1)
        while not cancelled():
            time.sleep(0.02)
        raise sjobs.Cancelled()
    monkeypatch.setattr(cut, "run", slow_run)
    r = client.post(f"/api/split/jobs/{job['id']}/split", json={"segments": [{"start": 0, "end": 5}]})
    assert r.status_code == 200
    wait_for(lambda: started, 30)
    assert client.post(f"/api/split/jobs/{job['id']}/split", json={"segments": [{"start": 0, "end": 5}]}).status_code == 409
    assert client.delete(f"/api/split/jobs/{job['id']}", headers=OTHER).status_code == 403
    r = client.delete(f"/api/split/jobs/{job['id']}")
    assert r.status_code == 200
    job = settled(client, job["id"])
    assert job["state"] == "ready" and job["parts"] == [] and job["stage"] == "Split cancelled"
    assert not list(Path(sjobs.get(job["id"]).dir).glob("part-*"))

    assert client.delete(f"/api/split/jobs/{job['id']}?remove=true").json() == {"ok": True}
    assert client.get(f"/api/split/jobs/{job['id']}").status_code == 404


def test_bad_requests_get_a_reason(client, shots, monkeypatch):
    job = ready(client, shots["talk"])
    url = f"/api/split/jobs/{job['id']}/split"
    bad = [
        ({"segments": []}, "at least 1"),
        ({"segments": [{"start": 0, "end": 5}, {"start": 4, "end": 8}]}, "overlaps"),
        ({"segments": [{"start": 3, "end": 3.1}]}, "too short"),
        ({"segments": [{"start": 30, "end": 40}]}, "after the end"),
        ({"segments": [{"start": 0, "end": 5}], "mode": "turbo"}, "precise"),
    ]
    for body, why in bad:
        r = client.post(url, json=body)
        assert r.status_code == 422 and why in r.json()["detail"].lower(), (body, r.text)
    assert client.post(url, json={"segments": [{"start": 0, "end": 5}]}, headers=OTHER).status_code == 403
    monkeypatch.setattr(get_settings(), "split_precise_max_sec", 10)
    r = client.post(url, json={"segments": [{"start": 0, "end": 15}]})
    assert r.status_code == 422 and "two goes" in r.json()["detail"]
    assert client.get("/api/split/jobs/nope-not-a-job").status_code == 404

    # A format that can't be copied into an MP4 only offers Precise.
    vp9 = ready(client, shots["webm"])
    assert not vp9["fast_ok"]
    r = client.post(f"/api/split/jobs/{vp9['id']}/split", json={"segments": [{"start": 0, "end": 3}], "mode": "fast"})
    assert r.status_code == 422 and "Precise" in r.json()["detail"]
    assert split(client, vp9["id"], [(1, 3)])["parts"][0]["state"] == "done"


def test_splitting_waits_for_the_preparation_and_limits_apply(client, shots, monkeypatch):
    monkeypatch.setattr(sjobs, "_ensure_workers", lambda: None)       # nothing gets prepared
    job = create(client, shots["talk"])
    r = client.post(f"/api/split/jobs/{job['id']}/split", json={"segments": [{"start": 0, "end": 5}]})
    assert r.status_code == 409 and "prepared" in r.json()["detail"]
    create(client, shots["talk"])
    r = client.post("/api/split/jobs", json={"source": {"type": "upload", "id": upload(client, shots["talk"])}})
    assert r.status_code == 429 and "already have 2" in r.json()["detail"]
    up = upload(client, shots["talk"])
    assert client.post("/api/split/jobs", json={"source": {"type": "upload", "id": up}}, headers=OTHER).status_code == 403
    monkeypatch.setattr(get_settings(), "split_max_duration_sec", 10)
    r = client.post("/api/split/jobs", json={"source": {"type": "upload", "id": up}})
    assert r.status_code == 422
    assert r.json()["detail"] == "This video is 20 seconds long. The splitter takes videos up to 10 seconds."


def test_portrait_rotated_and_silent_videos(client, media, tmp_path):
    rot = ready(client, media["rotated"])                          # 1920x1080 stored, shown 1080x1920
    assert (rot["info"]["width"], rot["info"]["height"]) == (1080, 1920)
    assert rot["filmstrip"]["tile_w"] < rot["filmstrip"]["tile_h"]
    p = split(client, rot["id"], [(0, 2), (2, 5)])["parts"]
    assert all(probe(fetch(client, x, tmp_path)).height > probe(fetch(client, x, tmp_path)).width for x in p)
    p = split(client, rot["id"], [(0, 5)], mode="fast")["parts"]
    got = probe(fetch(client, p[0], tmp_path))
    assert got.height > got.width                                  # the rotation flag survives a lossless cut

    silent = ready(client, media["portrait"])                      # no sound at all
    a = client.get(f"/api/split/jobs/{silent['id']}/analysis").json()
    assert a["has_audio"] is False and a["peaks"] == [] and a["pauses"] == []
    p = split(client, silent["id"], [(0, 1), (1, 2)], output="join")["parts"][0]
    got = probe(fetch(client, p, tmp_path))
    assert not got.has_audio and got.duration == pytest.approx(2, abs=0.1)


def test_split_a_downloader_link(client, shots, monkeypatch):
    copy = shots["talk"].parent / "link-copy.mp4"
    copy.write_bytes(shots["talk"].read_bytes())
    opt = SimpleNamespace(id="v720", kind="video", best=True, has_audio=True, ext="mp4")
    item = SimpleNamespace(index=0, title="Podcast ep. 4", duration=20.0, error=None, options=[opt])
    resolved = SimpleNamespace(title="Post", item=lambda i: item)
    monkeypatch.setattr(rjobs, "link_lookup", lambda token: resolved if token == "tok7" else (_ for _ in ()).throw(KeyError()))
    monkeypatch.setattr(dl_jobs, "start", lambda r, it, o, s: SimpleNamespace(state="done", progress=1.0, path=copy, error=None))
    r = client.post("/api/split/jobs", json={"source": {"type": "link", "token": "tok7", "index": 0}})
    assert r.status_code == 200 and r.json()["title"] == "Podcast ep. 4"
    job = settled(client, r.json()["id"])
    assert job["state"] == "ready" and job["source"]["type"] == "link"
    assert client.post("/api/split/jobs", json={"source": {"type": "link", "token": "old"}}).status_code == 410


def test_a_part_can_be_handed_to_the_compressor(client, shots):
    job = ready(client, shots["talk"], title="Call")
    job = split(client, job["id"], [(0, 6), (6, 20)])
    r = client.post("/api/compress/jobs", json={"source": {"type": "split", "id": job["id"], "part": 2},
                                                "settings": {"preset": "discord"}})
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Call-part-02"

    def done() -> bool:
        return client.get(f"/api/compress/jobs/{r.json()['id']}").json()["state"] in ("done", "error")
    wait_for(done, 120)
    out = client.get(f"/api/compress/jobs/{r.json()['id']}").json()
    assert out["state"] == "done", out["error"]
    assert out["output"]["duration"] == pytest.approx(14, abs=0.2)
    bad = client.post("/api/compress/jobs", json={"source": {"type": "split", "id": job["id"], "part": 9}})
    assert bad.status_code == 404
    other = client.post("/api/compress/jobs", json={"source": {"type": "split", "id": job["id"], "part": 1}}, headers=OTHER)
    assert other.status_code == 403


def test_config_health_and_cleanup(client, shots):
    cfg = client.get("/api/split/config").json()
    assert cfg["max_parts"] == 100 and cfg["precise_max_sec"] == 3600 and cfg["allow_links"] is True
    assert "split_jobs" in client.get("/api/health").json()
    job = ready(client, shots["talk"])
    d = Path(sjobs.get(job["id"]).dir)
    sjobs.get(job["id"]).created -= 10 * 86400
    sjobs.prune(get_settings().reframe_ttl_sec)
    assert client.get(f"/api/split/jobs/{job['id']}").status_code == 404 and not d.exists()
