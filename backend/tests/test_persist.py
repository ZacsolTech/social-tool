"""Jobs and uploads survive a restart or deploy (app/persist.py).

A "restart" here does what a deploy does to the server: save everything (shutdown), forget everything held
in memory, then load it again from disk (start-up). Real uploads, real ffmpeg / Reframe work; speech-to-text
is faked as in test_captions_api.py.
"""

from __future__ import annotations

import pickle
import queue
import threading
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import persist
from app.captions import api as capi
from app.captions import jobs as cjobs
from app.captions import llm, stt
from app.clips import jobs as pjobs
from app.clips import render as crender
from app.compress import api as kapi
from app.compress import jobs as kjobs
from app.config import get_settings
from app.main import app
from app.reframe import api as rapi
from app.reframe import jobs as rjobs
from app.reframe import uploads
from app.split import api as sapi
from app.split import jobs as sjobs
from tests.conftest import wait_for
from tests.test_api import finished as reframe_finished
from tests.test_api import upload
from tests.test_captions_api import SPEECH, fake_words

TOOLS = (rjobs, cjobs, pjobs, kjobs, sjobs)


@pytest.fixture
def client(isolated, monkeypatch):
    monkeypatch.setattr(get_settings(), "persist_jobs", True)
    for mod, name in ((cjobs, "captions"), (pjobs, "clips"), (kjobs, "compress"), (sjobs, "split")):
        monkeypatch.setattr(mod, "JOBS_DIR", isolated / name)
    for mod in TOOLS:
        mod._jobs.clear()
        mod._waiting.clear()
    for limits in (rapi._minute, rapi._daily, capi._minute, capi._window, kapi._minute, kapi._daily, sapi._minute, sapi._daily):
        limits.clear()

    def transcribe(audio, language, prompt=None, cancelled=lambda: False, progress=lambda p: None,
                   stage=lambda s: None):
        lang = language or "en"
        return stt.SttResult(lang, fake_words(SPEECH.get(lang, SPEECH["en"])), "fake")

    monkeypatch.setattr(stt, "transcribe", transcribe)
    monkeypatch.setattr(llm, "available", lambda: False)
    persist.closing = False
    with TestClient(app) as c:
        yield c
    persist.closing = False
    for mod in TOOLS:
        for j in list(mod._jobs.values()):
            j.cancel.set()


def restart() -> dict[str, int]:
    """What a deploy does: save everything, lose what's in memory, load it again."""
    persist.shutdown()
    for mod in TOOLS:
        with mod._lock:
            mod._jobs.clear()
            mod._waiting.clear()
    uploads._uploads.clear()
    persist.closing = False
    persist.start()
    counts = {"uploads": uploads.restore()}
    counts.update({mod.__name__.split(".")[1]: mod.restore() for mod in TOOLS})
    return counts


# ---------------------------------------------------------------- the store itself


@dataclass
class Blob:
    data: list[int]


@dataclass
class Thing:
    id: str
    dir: Path
    state: str = "done"
    n: int = 0
    added_later: list[str] = field(default_factory=lambda: ["default"])
    blob: Blob | None = None
    cancel: threading.Event = field(default_factory=threading.Event)


def test_store_saves_only_changes_and_restores(isolated, monkeypatch):
    monkeypatch.setattr(get_settings(), "persist_jobs", True)
    root = isolated / "things"
    reg: dict[str, Thing] = {}
    store = persist.Store("thing", reg, lambda i: root / i / persist.STATE, transient={"cancel": threading.Event},
                          heavy=("blob",), active=lambda t: t.state == "working")
    (root / "a").mkdir(parents=True)
    t = Thing("a", root / "a", blob=Blob(list(range(1000))))
    t.cancel.set()
    reg["a"] = t

    assert store.save(t) is True
    assert store.save(t) is False                       # unchanged: not written again
    heavy = root / "a" / "state.blob.pkl"
    stamp = heavy.stat().st_mtime_ns
    t.n = 5
    assert store.save(t) is True
    assert heavy.stat().st_mtime_ns == stamp            # the big part is written once, not with every change

    # A field added to the code after this state was saved gets its default.
    fmt, cls, state = pickle.loads((root / "a" / persist.STATE).read_bytes())
    del state["added_later"]
    (root / "a" / persist.STATE).write_bytes(pickle.dumps((fmt, cls, state)))
    (back,) = store.load([root / "a" / persist.STATE])
    assert back.n == 5 and back.blob == Blob(list(range(1000))) and back.added_later == ["default"]
    assert not back.cancel.is_set()                     # transient fields are made new

    # The saver looks at working objects and recently used ones only.
    assert store.due() == []
    store.touch("a")
    assert store.due() == [t]

    # Gone: never written back, and its files are removed.
    reg.pop("a")
    store.forget("a")
    assert store.save(t) is False
    assert not (root / "a" / persist.STATE).exists() and not heavy.exists()

    # A damaged file is skipped, not fatal.
    (root / "b").mkdir()
    (root / "b" / persist.STATE).write_bytes(b"not a pickle")
    assert store.load([root / "b" / persist.STATE]) == []


def test_nothing_is_written_when_turned_off(isolated, monkeypatch):
    monkeypatch.setattr(get_settings(), "persist_jobs", False)
    reg = {"a": Thing("a", isolated)}
    store = persist.Store("thing", reg, lambda i: isolated / persist.STATE)
    assert store.save(reg["a"]) is False and not (isolated / persist.STATE).exists()


# ---------------------------------------------------------------- uploads


def test_half_finished_upload_continues_after_restart(client, media):
    data = media["plain"].read_bytes()
    up = client.post("/api/uploads", json={"filename": "plain.mp4", "size": len(data)}).json()
    half = len(data) // 2
    r = client.put(f"/api/uploads/{up['id']}?offset=0", content=data[:half])
    assert r.status_code == 200 and r.json()["received"] == half

    assert restart()["uploads"] == 1
    r = client.put(f"/api/uploads/{up['id']}?offset={half}", content=data[half:])
    assert r.status_code == 200, r.text
    r = client.post(f"/api/uploads/{up['id']}/complete")
    assert r.status_code == 200 and r.json()["info"]["duration"] > 1


# ---------------------------------------------------------------- tools


def compress_done(c: TestClient, jid: str) -> dict:
    out: dict = {}

    def done() -> bool:
        nonlocal out
        out = c.get(f"/api/compress/jobs/{jid}").json()
        return out["state"] in ("done", "error", "cancelled")
    wait_for(done, 240)
    return out


def test_compress_result_and_interrupted_job_survive_restart(client, media):
    uid = upload(client, media["plain"])
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid},
                                                "settings": {"preset": "discord"}})
    assert r.status_code == 200, r.text
    job = compress_done(client, r.json()["id"])
    assert job["state"] == "done", job["error"]
    before = client.get(job["output"]["url"]).content

    counts = restart()
    assert counts["uploads"] == 1 and counts["compress"] == 1
    again = client.get(f"/api/compress/jobs/{job['id']}").json()
    assert again["state"] == "done" and again["output"] == job["output"]
    assert client.get(again["output"]["url"]).content == before
    assert uploads.get(uid).used_by == 1               # the upload is still in use, so it isn't deleted

    # Killed while compressing: it runs again by itself after the restart.
    live = kjobs.get(job["id"])
    live.state, live.stage, live.progress = "compressing", "Compressing", 0.5
    kjobs.STORE.save(live)
    restart()
    assert kjobs.get(job["id"]).state in kjobs.ACTIVE
    job = compress_done(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert client.get(job["output"]["url"]).status_code == 200

    # While shutting down no new work is accepted.
    persist.closing = True
    r = client.post("/api/compress/jobs", json={"source": {"type": "upload", "id": uid}, "settings": {}})
    assert r.status_code == 503 and "updating" in r.json()["detail"]


def split_settled(c: TestClient, jid: str) -> dict:
    out: dict = {}

    def done() -> bool:
        nonlocal out
        out = c.get(f"/api/split/jobs/{jid}").json()
        return out["state"] not in sjobs.ACTIVE
    wait_for(done, 240)
    return out


def test_split_project_parts_and_an_interrupted_split_survive_restart(client, media):
    uid = upload(client, media["cuts"])
    job = split_settled(client, client.post("/api/split/jobs", json={"source": {"type": "upload", "id": uid}}).json()["id"])
    assert job["state"] == "ready", job["error"]
    wait_for(lambda: client.get(f"/api/split/jobs/{job['id']}").json()["scenes"]["state"] == "done", 120)
    analysis = client.get(f"/api/split/jobs/{job['id']}/analysis").json()
    r = client.post(f"/api/split/jobs/{job['id']}/split", json={"segments": [{"start": 0, "end": 2, "name": "A"},
                                                                          {"start": 2, "end": 6}]})
    assert r.status_code == 200, r.text
    job = split_settled(client, job["id"])
    assert job["state"] == "done", job["error"]
    before = client.get(job["parts"][0]["url"]).content

    counts = restart()
    assert counts["split"] == 1 and uploads.get(uid).used_by == 1
    again = client.get(f"/api/split/jobs/{job['id']}").json()
    assert again["parts"] == job["parts"] and again["segments"] == job["segments"]
    assert client.get(again["parts"][0]["url"]).content == before
    assert client.get(f"/api/split/jobs/{job['id']}/analysis").json() == analysis   # the editor's data too
    assert client.get(again["filmstrip"]["url"]).status_code == 200

    # Killed while splitting: the split runs again by itself after the restart, same parts.
    live = sjobs.get(job["id"])
    live.state, live.stage, live.task = "splitting", "Cutting part 1 of 2", "split"
    sjobs.STORE.save(live)
    restart()
    job = split_settled(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert [p["name"] for p in job["parts"]] == ["A", ""] and client.get(job["parts"][1]["url"]).status_code == 200


def caption_settled(c: TestClient, jid: str) -> dict:
    out: dict = {}

    def done() -> bool:
        nonlocal out
        out = c.get(f"/api/captions/jobs/{jid}").json()
        return out["state"] not in cjobs.ACTIVE
    wait_for(done, 240)
    return out


def test_caption_edits_survive_restart_and_a_cut_off_step_runs_again(client, media):
    uid = upload(client, media["plain"])
    r = client.post("/api/captions/jobs", json={"source": {"type": "upload", "id": uid}, "language": "en"})
    job = caption_settled(client, r.json()["id"])
    assert job["state"] == "ready", job["error"]
    lines = job["transcript"]["lines"]
    lines[0]["words"][0]["text"] = "Hi"
    r = client.put(f"/api/captions/jobs/{job['id']}/transcript", json={"rev": 1, "lines": lines})
    assert r.status_code == 200, r.text

    assert restart()["captions"] == 1
    job = client.get(f"/api/captions/jobs/{job['id']}").json()
    assert job["state"] == "ready" and job["transcript"]["rev"] == 2
    assert job["transcript"]["lines"][0]["text"].startswith("Hi everyone")

    # Killed while picking highlights: the step runs again on the saved transcript.
    live = cjobs.get(job["id"])
    live.state, live.task, live.pending, live.stage = "processing", "enhance", {}, "AI is picking highlights"
    cjobs.STORE.save(live)
    restart()
    job = caption_settled(client, job["id"])
    assert job["state"] == "ready" and job["transcript"]["rev"] == 3 and job["hooks"]
    assert job["transcript"]["lines"][0]["text"].startswith("Hi everyone")   # the edit is still there


def test_reframe_keeps_results_and_shot_editor_after_restart(client, media):
    uid = upload(client, media["cuts"])
    job = client.post("/api/reframe/jobs", json={"source": {"type": "upload", "id": uid}, "mode": "smart",
                                                 "aspects": ["9:16"]}).json()
    job = reframe_finished(client, job["id"])
    assert job["state"] == "done", job["error"]
    assert (rjobs.JOBS_DIR / job["id"] / "state.analysis.pkl").exists()

    assert restart()["reframe"] == 1
    again = client.get(f"/api/reframe/jobs/{job['id']}").json()
    assert again["editable"] is True and again["outputs"] == job["outputs"] and again["shots"] == job["shots"]
    assert client.get(again["outputs"][0]["url"]).status_code == 200

    # The shot editor works on the restored analysis (no new analysis: straight to rendering).
    r = client.post(f"/api/reframe/jobs/{job['id']}/render", json={"overrides": {"0": {"layout": "fit"}}})
    assert r.status_code == 200, r.text
    stages: set[str] = set()

    def done() -> bool:
        nonlocal job
        job = client.get(f"/api/reframe/jobs/{job['id']}").json()
        stages.add(job["state"])
        return job["state"] in ("done", "error")
    wait_for(done, 240, 0.05)
    assert "analysing" not in stages
    assert job["state"] == "done" and job["version"] == 1 and job["shots"]["9:16"][0]["layout"] == "fit"


def _clips_job(done_out: Path, *, task: str, statuses: list[str]) -> pjobs.Job:
    job = pjobs.new_job(ip="1.2.3.4", title="Talk", source={"type": "upload", "id": "x"}, settings=pjobs.Settings())
    job.transcript = cjobs.Transcript(language="en", lines=[], source="ai", rev=1)
    job.state, job.task = "rendering", task
    for i, st in enumerate(statuses):
        job.clips.append(pjobs.Clip(id=f"c{i}", start=i * 10.0, end=i * 10.0 + 8, title="t", hook="h",
                                    description="", hashtags=[], scores={}, reason="", method="ai",
                                    look=crender.ClipLook(), status=st,
                                    output=done_out if st == "done" else None))
    with pjobs._lock:
        pjobs._jobs[job.id] = job
    pjobs.STORE.save(job)
    return job


def test_clips_resume_only_what_was_not_made(client, isolated, monkeypatch):
    monkeypatch.setattr(pjobs, "_queue", queue.Queue())          # inspect what gets queued, don't run it
    monkeypatch.setattr(pjobs, "_ensure_workers", lambda: None)
    made = isolated / "made.mp4"
    made.write_bytes(b"x")
    a = _clips_job(made, task="process", statuses=["done", "rendering", "queued"])
    b = _clips_job(made, task="process", statuses=[])              # cut off before any clip was found
    c = _clips_job(made, task="render", statuses=["done"])          # nothing left to make

    assert restart()["clips"] == 3
    a, b, c = pjobs.get(a.id), pjobs.get(b.id), pjobs.get(c.id)
    assert a.task == "render" and [x.status for x in a.clips] == ["done", "queued", "queued"]
    assert b.task == "process" and b.state == "queued"
    assert c.state == "ready" and c.task is None
    queued = []
    while not pjobs._queue.empty():
        queued.append(pjobs._queue.get().id)
    assert queued == [a.id, b.id] and pjobs._waiting == [a.id, b.id]
    assert a.lock.acquire(blocking=False)                          # a working lock again
    a.lock.release()
