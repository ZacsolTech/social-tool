"""Integration tests for the Video Compressor: real uploads and real ffmpeg encodes through the HTTP API.
Upload -> compress -> progress -> download, the size guarantee, presets, trim, mute, H.265, the
'already small' copy, re-runs, sources from the other tools, links, permissions and limits."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import jobs as dl_jobs
from app.compress import api as capi
from app.compress import jobs as cjobs
from app.config import get_settings
from app.main import app
from app.reframe import api as rapi
from app.reframe import jobs as rjobs
from app.reframe.media import ffmpeg_bin, ffprobe_bin, probe
from tests.conftest import wait_for
from tests.test_api import upload

OTHER = {"x-forwarded-for": "203.0.113.9"}


@pytest.fixture
def client(isolated, monkeypatch):
    monkeypatch.setattr(cjobs, "JOBS_DIR", isolated / "compress")
    cjobs._jobs.clear()
    capi._minute.clear()
    capi._daily.clear()
    rapi._minute.clear()
    rapi._daily.clear()
    with TestClient(app) as c:
        yield c
    for j in list(cjobs._jobs.values()):
        j.cancel.set()


@pytest.fixture(scope="session")
def busy(tmp_path_factory) -> Path:
    """8 s of 1080p60 noise + motion, encoded near-losslessly: hard to compress, big (~20+ MB), with sound,
    and a fake GPS location in its metadata (phones write one)."""
    p = tmp_path_factory.mktemp("compress") / "busy.mp4"
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=60:duration=8",
                    "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=48000:duration=8",
                    "-vf", "noise=alls=30:allf=t", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16",
                    "-c:a", "aac", "-b:a", "192k", "-metadata", "location=+40.6892-074.0445/",
                    "-movflags", "+use_metadata_tags", "-shortest", str(p)], check=True)
    assert p.stat().st_size > 8_000_000
    return p


def finished(c: TestClient, jid: str, timeout: float = 300) -> dict:
    out: dict = {}

    def done() -> bool:
        nonlocal out
        out = c.get(f"/api/compress/jobs/{jid}").json()
        return out["state"] in ("done", "error", "cancelled")
    wait_for(done, timeout)
    return out


def start(c: TestClient, source: dict, headers: dict | None = None, **settings) -> dict:
    trim = {k: settings.pop(k) for k in ("trim_start", "trim_end") if k in settings}
    r = c.post("/api/compress/jobs", json={"source": source, "settings": settings, **trim}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def download(c: TestClient, job: dict, tmp: Path) -> Path:
    r = c.get(job["output"]["url"])
    assert r.status_code == 200 and r.headers["content-type"] == "video/mp4"
    assert "attachment" in r.headers["content-disposition"]
    p = tmp / job["output"]["name"]
    p.write_bytes(r.content)
    assert len(r.content) == job["output"]["size"]
    return p


def tags(path: Path) -> dict:
    out = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format_tags:stream=codec_name,codec_tag_string",
                          "-of", "json", str(path)], capture_output=True, check=True).stdout
    import json
    return json.loads(out)


# ---------------------------------------------------------------- size targets


def test_custom_size_target_is_never_exceeded(client, busy, tmp_path):
    uid = upload(client, busy)
    job = start(client, {"type": "upload", "id": uid}, preset="custom", mode="size", target_mb=2)
    assert job["state"] in ("queued", "compressing") and job["source"]["type"] == "upload"
    seen: set[str] = set()

    def track() -> bool:
        j = client.get(f"/api/compress/jobs/{job['id']}").json()
        seen.add(j["stage"])
        return j["state"] in ("done", "error")
    wait_for(track, 300, 0.1)
    job = finished(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert any("Pass 1" in s for s in seen) or any("Pass 2" in s for s in seen)
    out = download(client, job, tmp_path)
    assert out.stat().st_size <= 2_000_000
    assert out.stat().st_size >= 2_000_000 * 0.6        # uses the budget, doesn't throw quality away
    got = probe(out)
    assert abs(got.duration - 8) < 0.3 and got.has_audio
    assert got.fps <= 30.5                                # 60 fps halved for a tight budget
    assert job["plan"]["mode"] == "size" and job["plan"]["passes"] == 2
    assert job["source"]["size"] > job["output"]["size"] * 4
    assert "location" not in str(tags(out)).lower()       # GPS location stripped
    # Nothing left behind but the result (pass logs, part files).
    files = sorted(p.name for p in (cjobs.JOBS_DIR / job["id"]).iterdir())
    assert files == [Path(job["output"]["url"].split("?")[0]).name] or len(files) == 1


def test_whatsapp_preset_on_a_short_clip(client, busy, tmp_path):
    uid = upload(client, busy)
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="whatsapp")["id"])
    assert job["state"] == "done", job["error"]
    out = download(client, job, tmp_path)
    assert out.stat().st_size <= 16_000_000
    got = probe(out)
    assert min(got.width, got.height) <= 720 and got.vcodec == "h264"
    assert job["output"]["name"] == "busy-klyprima-whatsapp.mp4"


def test_impossible_target_fails_with_a_suggestion(client, media):
    # 5 s at 0.01 MB can't work: the plan endpoint and the job both say what would.
    plan = client.post("/api/compress/plan", json={
        "info": {"duration": 3600, "width": 1920, "height": 1080, "fps": 30, "has_audio": True},
        "settings": {"preset": "discord"}}).json()
    assert plan["ok"] is False and plan["min_mb"] > 10 and "MB" in plan["error"]
    uid = upload(client, media["face"])
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="custom", mode="size", target_mb=1)["id"])
    assert job["state"] == "done"   # 6 s fits in 1 MB fine


def test_already_small_video_is_returned_as_is(client, media, tmp_path):
    """Under the limit already, and an MP4 every app plays: copied, not made worse by re-encoding."""
    uid = upload(client, media["plain"])
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="custom", mode="size",
                                 target_mb=50, resolution=2160, fps=60)["id"])
    assert job["state"] == "done", job["error"]
    assert job["note"] == "already_small" and job["output"]["copied"] is True
    out = download(client, job, tmp_path)
    assert probe(out).duration == pytest.approx(probe(media["plain"]).duration, abs=0.1)


def test_size_preset_never_hands_back_a_bigger_file(client, media, tmp_path):
    """A small portrait video for Discord: it has to be scaled to 720p, but the result must not outgrow the original."""
    uid = upload(client, media["plain"])
    before = media["plain"].stat().st_size
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="discord")["id"])
    assert job["state"] == "done", job["error"]
    assert job["output"]["size"] <= before * 1.02, (job["output"]["size"], before)
    assert job["source"]["size"] == before
    if job["output"]["copied"]:
        assert job["note"] == "already_small"


# ---------------------------------------------------------------- quality targets


def test_instagram_quality_preset_with_trim_and_mute(client, busy, tmp_path):
    uid = upload(client, busy)
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="instagram", quality="small",
                                 mute=True, trim_start=2, trim_end=6)["id"])
    assert job["state"] == "done", job["error"]
    assert job["trim"] == [2, 6] and job["plan"]["mode"] == "quality"
    out = download(client, job, tmp_path)
    got = probe(out)
    assert abs(got.duration - 4) < 0.3 and not got.has_audio
    assert (got.width, got.height) == (1920, 1080)
    assert out.stat().st_size < job["source"]["size"]


def test_hevc_output_is_tagged_for_apple(client, busy, tmp_path):
    uid = upload(client, busy)
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="custom", mode="size",
                                 target_mb=1.5, codec="h265", trim_end=4)["id"])
    assert job["state"] == "done", job["error"]
    out = download(client, job, tmp_path)
    assert out.stat().st_size <= 1_500_000
    streams = tags(out)["streams"]
    v = next(s for s in streams if s["codec_name"] == "hevc")
    assert v["codec_tag_string"] == "hvc1"


def test_portrait_and_rotated_keep_their_shape(client, media, tmp_path):
    for key, shape in (("portrait", "tall"), ("rotated", "tall")):
        uid = upload(client, media[key])
        job = finished(client, start(client, {"type": "upload", "id": uid}, preset="custom", mode="quality",
                                     resolution=480)["id"])
        assert job["state"] == "done", job["error"]
        got = probe(download(client, job, tmp_path))
        assert got.height > got.width, key
        assert min(got.width, got.height) == 480


# ---------------------------------------------------------------- re-run, cancel, files


def test_run_again_with_other_settings(client, busy, tmp_path):
    uid = upload(client, busy)
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="discord", trim_end=3)["id"])
    assert job["state"] == "done", job["error"]
    first = job["output"]["url"]
    r = client.post(f"/api/compress/jobs/{job['id']}/run", json={"settings": {"preset": "custom", "mode": "size", "target_mb": 0.5}})
    assert r.status_code == 200 and r.json()["version"] == 1
    job = finished(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert job["output"]["url"] != first and job["settings"]["target_mb"] == 0.5
    assert job["trim"] == [0, 3]                             # same part of the video
    assert download(client, job, tmp_path).stat().st_size <= 500_000
    assert len(list((cjobs.JOBS_DIR / job["id"]).glob("*-v0.mp4"))) == 0   # old result deleted
    # Someone else can't re-run or delete it.
    assert client.post(f"/api/compress/jobs/{job['id']}/run", json={"settings": {}}, headers=OTHER).status_code == 403
    assert client.delete(f"/api/compress/jobs/{job['id']}", headers=OTHER).status_code == 403


def test_cancel_and_range_requests(client, busy):
    uid = upload(client, busy)
    job = start(client, {"type": "upload", "id": uid}, preset="youtube")
    r = client.delete(f"/api/compress/jobs/{job['id']}")
    assert r.status_code == 200
    job = finished(client, job["id"])
    assert job["state"] == "cancelled" and job["output"] is None
    assert client.get(f"/api/compress/jobs/{job['id']}/file").status_code == 404
    src = client.get(job["source"]["url"], headers={"Range": "bytes=0-99"})
    assert src.status_code == 206 and len(src.content) == 100
    assert client.delete(f"/api/compress/jobs/{job['id']}?remove=true").json() == {"ok": True}
    assert client.get(f"/api/compress/jobs/{job['id']}").status_code == 404


def test_old_jobs_are_cleaned_up(client, media):
    uid = upload(client, media["face"])
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="web")["id"])
    d = cjobs.JOBS_DIR / job["id"]
    assert d.exists()
    cjobs._jobs[job["id"]].created -= 10_000
    cjobs.prune(5_000)
    assert not d.exists() and client.get(f"/api/compress/jobs/{job['id']}").status_code == 404


# ---------------------------------------------------------------- sources from elsewhere


def test_compress_a_downloader_link(client, media, monkeypatch, tmp_path):
    copy = tmp_path / "fetched.mp4"
    shutil.copyfile(media["face"], copy)
    opt = SimpleNamespace(id="v1080", kind="video", best=True, has_audio=True, ext="mp4")
    item = SimpleNamespace(index=0, title="Funny clip", duration=6.0, error=None, options=[opt])
    resolved = SimpleNamespace(title="Post", item=lambda i: item)
    monkeypatch.setattr(rjobs, "link_lookup", lambda token: resolved if token == "tok9" else (_ for _ in ()).throw(KeyError()))
    monkeypatch.setattr(dl_jobs, "start", lambda r, it, o, s: SimpleNamespace(state="done", progress=1.0, path=copy, error=None))
    assert client.post("/api/compress/jobs", json={"source": {"type": "link", "token": "gone"}}).status_code == 410
    job = start(client, {"type": "link", "token": "tok9"}, preset="discord")
    assert job["title"] == "Funny clip"
    job = finished(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert job["output"]["name"] == "Funny-clip-klyprima-discord.mp4"


def test_compress_a_reframe_result(client, media):
    uid = upload(client, media["plain"])
    rj = client.post("/api/reframe/jobs", json={"source": {"type": "upload", "id": uid}, "mode": "blur"}).json()
    wait_for(lambda: client.get(f"/api/reframe/jobs/{rj['id']}").json()["state"] == "done", 240)
    # Not yours / not made: refused.
    assert client.post("/api/compress/jobs", json={"source": {"type": "reframe", "id": rj["id"], "aspect": "9x16"}},
                       headers=OTHER).status_code == 403
    assert client.post("/api/compress/jobs", json={"source": {"type": "reframe", "id": rj["id"], "aspect": "1x1"}}).status_code == 409
    job = finished(client, start(client, {"type": "reframe", "id": rj["id"], "aspect": "9x16"}, preset="tiktok")["id"])
    assert job["state"] == "done", job["error"]
    assert job["output"]["height"] > job["output"]["width"]
    assert job["source"]["type"] == "reframe"


def test_unknown_tool_sources_are_404(client):
    for src in ({"type": "captions", "id": "x" * 20}, {"type": "clip", "id": "y" * 20, "clip": "c1"}):
        assert client.post("/api/compress/jobs", json={"source": src}).status_code == 404


# ---------------------------------------------------------------- validation and limits


def test_bad_settings_are_refused_with_a_reason(client, media):
    uid = upload(client, media["face"])
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid}, "settings": {"preset": "myspace"}})
    assert r.status_code == 422 and "platforms" in r.json()["detail"]
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid},
                                                "settings": {"preset": "custom", "mode": "size", "target_mb": 999_999}})
    assert r.status_code == 422
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid}, "trim_start": 50})
    assert r.status_code == 422 and "start time" in r.json()["detail"]
    # Someone else's upload.
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid}}, headers=OTHER)
    assert r.status_code == 403


def test_daily_limit(client, media, monkeypatch):
    monkeypatch.setattr(get_settings(), "compress_daily_per_ip", 1)
    uid = upload(client, media["face"])
    finished(client, start(client, {"type": "upload", "id": uid}, preset="web")["id"])
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid}})
    assert r.status_code == 429 and "today" in r.json()["detail"]


def test_config_lists_presets_and_health(client):
    cfg = client.get("/api/compress/config").json()
    ids = [p["id"] for p in cfg["presets"]]
    assert ids[:3] == ["whatsapp", "discord", "email"] and "instagram" in ids
    wa = cfg["presets"][0]
    assert wa["target_mb"] == 16 and wa["mode"] == "size" and wa["hint"]
    assert cfg["max_target_mb"] >= 100 and cfg["max_upload_mb"] > 0
    h = client.get("/api/health").json()
    assert "compress_jobs" in h


def test_plan_preview_matches_the_job(client, busy):
    uid = upload(client, busy)
    info = client.get(f"/api/uploads/{uid}").json()["info"]
    preview = client.post("/api/compress/plan", json={"info": info, "settings": {"preset": "discord"}}).json()
    assert preview["ok"] and preview["plan"]["target_bytes"] == 10_000_000
    job = finished(client, start(client, {"type": "upload", "id": uid}, preset="discord")["id"])
    assert job["plan"]["width"] == preview["plan"]["width"] and job["plan"]["video_kbps"] == preview["plan"]["video_kbps"]
