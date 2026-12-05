"""Titles from links (a Facebook post's title is its whole caption) are shortened, never refused."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.compress import api as capi
from app.fields import TITLE_MAX, shorten
from app.main import app
from app.reframe import api as rapi
from app.reframe import uploads
from tests.test_api import upload

FB_CAPTION = ("Alhamdulillah what a day 😍🔥 Full video on my page, share with friends and family!! " * 12) + "\n\n#viral #reels #fb"


def test_shorten_cuts_on_a_word_and_tidies():
    out = shorten(FB_CAPTION)
    assert out is not None and len(out) <= TITLE_MAX and out.endswith("…")
    assert "\n" not in out and "  " not in out
    assert out[:-1] == out[:-1].rstrip()                  # no dangling space before the ellipsis
    assert FB_CAPTION.replace("\n", " ").startswith(out[:-1].rstrip(",.!"))
    assert shorten("  short\n title ") == "short title"
    assert shorten("") is None and shorten("   ") is None and shorten(None) is None
    assert shorten("x" * 500) == "x" * (TITLE_MAX - 1) + "…"   # one long word: hard cut


@pytest.fixture
def client(isolated):
    rapi._minute.clear()
    rapi._daily.clear()
    capi._minute.clear()
    capi._daily.clear()
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize("route", ["/api/reframe/jobs", "/api/captions/jobs", "/api/clips/jobs", "/api/compress/jobs"])
def test_every_tool_accepts_a_long_title(client, media, route):
    """The AI Clips bug: pasting a Facebook link failed with 'String should have at most 200 characters'."""
    uid = upload(client, media["face"])
    r = client.post(route, json={"source": {"type": "upload", "id": uid}, "title": FB_CAPTION})
    assert r.status_code == 200, r.text
    job = r.json()
    assert len(job["title"]) <= TITLE_MAX and job["title"].startswith("Alhamdulillah")
    for j in list(uploads._uploads.values()):
        j.used_by = 0


def test_long_upload_file_name_is_accepted(client):
    r = client.post("/api/uploads", json={"filename": "a" * 400 + ".mp4", "size": 1000})
    assert r.status_code == 200 and len(r.json()["filename"]) <= 120
