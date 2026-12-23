"""Browser system test of the Video Compressor and the site around it (real Next.js build + real API).

Not part of the normal run. Start both servers, then:
    KLY_E2E_URL=http://localhost:3010 pytest tests/e2e/test_compress_browser.py -s
Screenshots are written to .tmp/e2e/.
"""

from __future__ import annotations

import json
import os
import re

import pytest

from app.config import DATA_DIR
from tests.e2e.test_browser import _snap, browser  # noqa: F401  (fixture)
from tests.test_compress_api import busy  # noqa: F401  (fixture)

BASE = os.environ.get("KLY_E2E_URL")
pytestmark = pytest.mark.skipif(not BASE, reason="set KLY_E2E_URL to run browser tests")
SHOTS = DATA_DIR / "e2e"


def _page(browser, **kw):  # noqa: F811
    page = browser.new_page(**{"viewport": {"width": 1366, "height": 900}, **kw})
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    return page, errors


def _no_overflow(page) -> None:
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 1, f"page scrolls sideways by {wide}px"


def test_whatsapp_page_end_to_end(browser, busy):  # noqa: F811
    page, errors = _page(browser)
    page.goto(f"{BASE}/compress-video-for-whatsapp")

    # SEO: page-specific title, description, social cards and structured data.
    assert "Compress Video for WhatsApp" in page.title() and page.title().endswith("| Klyprima")
    meta = lambda sel: page.locator(sel).first.get_attribute("content")  # noqa: E731
    assert "16 MB" in meta('meta[name="description"]')
    assert meta('meta[property="og:site_name"]') == "Klyprima"
    assert "WhatsApp" in meta('meta[name="twitter:title"]')
    assert page.locator('link[rel="canonical"]').get_attribute("href").endswith("/compress-video-for-whatsapp")
    types = [json.loads(s).get("@type") for s in page.locator('script[type="application/ld+json"]').all_text_contents()]
    assert {"WebApplication", "FAQPage", "BreadcrumbList", "HowTo"} <= set(types)
    assert page.get_by_role("heading", level=1).inner_text().startswith("Compress video for WhatsApp")

    page.get_by_text("Drop the video you want smaller").wait_for()
    _snap(page, "compress-1-empty")
    page.set_input_files("input[type=file]", str(busy))

    # WhatsApp is pre-selected; the estimate shows before compressing.
    page.get_by_role("button", name=re.compile(r"^WhatsApp")).wait_for()
    assert page.get_by_role("button", name=re.compile(r"^WhatsApp")).get_attribute("aria-pressed") == "true"
    page.get_by_text(re.compile(r"guaranteed under 16 MB")).wait_for(timeout=60_000)
    _snap(page, "compress-2-estimate")
    page.get_by_role("button", name="Compress for WhatsApp").click(timeout=120_000)   # waits for the upload

    page.get_by_text(re.compile(r"Pass 1 of 2|Pass 2 of 2|Waiting in line|Compressing")).first.wait_for(timeout=30_000)
    _snap(page, "compress-3-progress")
    page.get_by_text("Done: compressed for WhatsApp").wait_for(timeout=240_000)
    _snap(page, "compress-4-done")
    assert page.get_by_text(re.compile(r"\d+% smaller")).first.is_visible()
    # The original size sits on the title line; the result reads "15 MB  2.6% of original (584 MB)".
    assert re.fullmatch(r"[0-9.]+ [KMG]B", page.get_by_test_id("source-size").inner_text())
    result = page.get_by_test_id("result-size").inner_text()
    original = page.get_by_test_id("original-size").inner_text()
    assert re.fullmatch(r"[0-9.]+ [KMG]B", result), result
    assert re.fullmatch(r"[0-9.<]+% of original \([0-9.]+ [KMG]B\)", original), original
    assert page.get_by_test_id("source-size").inner_text() in original

    link = page.get_by_role("link", name=re.compile(r"^Download [0-9.]+ [KMG]?B$"))
    href = link.get_attribute("href")
    resp = page.request.get(f"{BASE}{href}")
    assert resp.status == 200 and resp.headers["content-type"] == "video/mp4"
    assert len(resp.body()) <= 16_000_000

    # Compare tab switches the player to the original.
    page.get_by_role("tab", name="Original").click()
    assert page.locator("video").first.get_attribute("src").startswith("blob:")

    # A reload brings the result back.
    page.reload()
    page.get_by_text("Done: compressed for WhatsApp").wait_for(timeout=30_000)

    # Run again with another setting: an impossible custom size is caught before compressing, with a fix.
    page.get_by_role("button", name="Try other settings").click()
    page.get_by_role("button", name=re.compile(r"^Custom")).click()
    page.get_by_label("Size limit in MB").fill("0.5")
    page.get_by_text(re.compile(r"Compress to under 0.5 MB")).wait_for()
    page.get_by_role("button", name=re.compile(r"Compress to under 0\.5 MB again")).click()
    page.get_by_text(re.compile(r"Done: compressed to under 0.5 MB")).wait_for(timeout=240_000)
    _snap(page, "compress-5-rerun")
    assert not errors, errors
    page.close()


@pytest.fixture(scope="module")
def long_video(tmp_path_factory):
    """30 minutes of small, noisy video (~35 MB): far too long for Discord's 10 MB, quick to make and upload."""
    import subprocess

    from app.reframe.media import ffmpeg_bin
    p = tmp_path_factory.mktemp("long") / "lecture.mp4"
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "color=c=navy:s=160x90:r=5:d=1800",
                    "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "1800", "-vf", "noise=alls=40:allf=t",
                    "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "150k", "-c:a", "aac", "-b:a", "16k", str(p)], check=True)
    assert p.stat().st_size > 12_000_000   # bigger than the 10 MB it'll be asked to fit
    return p


def test_impossible_size_offers_the_minimum(browser, long_video):  # noqa: F811
    page, errors = _page(browser)
    page.goto(f"{BASE}/compress-video-for-discord")
    page.set_input_files("input[type=file]", str(long_video))
    alert = page.get_by_role("alert").filter(has_text="can't fit in 10 MB")
    alert.wait_for(timeout=60_000)
    _snap(page, "compress-8-too-small")
    assert page.get_by_role("button", name="Compress for Discord").is_disabled()
    fix = alert.get_by_role("button", name=re.compile(r"^Use \d+(\.\d)? MB$"))
    mb = fix.inner_text().split()[1]
    fix.click()
    page.get_by_text(f"guaranteed under {mb} MB").wait_for(timeout=30_000)
    assert page.get_by_role("button", name=re.compile(r"^Custom")).get_attribute("aria-pressed") == "true"
    page.get_by_role("button", name=f"Compress to under {mb} MB").wait_for()
    assert not errors, errors
    page.close()


def test_phone_layout_and_handoff_from_reframe(browser, media):  # noqa: F811
    page, errors = _page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    # A finished Reframe video, made through the API (same visitor IP as the browser).
    req = page.request
    data = media["plain"].read_bytes()
    up = req.post(f"{BASE}/api/uploads", data={"filename": "plain.mp4", "size": len(data)}).json()
    assert req.put(f"{BASE}/api/uploads/{up['id']}?offset=0", data=data).ok
    assert req.post(f"{BASE}/api/uploads/{up['id']}/complete").ok
    rj = req.post(f"{BASE}/api/reframe/jobs", data={"source": {"type": "upload", "id": up["id"]}, "mode": "blur"}).json()
    for _ in range(240):
        j = req.get(f"{BASE}/api/reframe/jobs/{rj['id']}").json()
        if j["state"] in ("done", "error"):
            break
        page.wait_for_timeout(500)
    assert j["state"] == "done", j["error"]

    # The Reframe page's "Compress" button would write this handoff; open the compressor with it.
    page.goto(f"{BASE}/video-compressor")
    out = j["outputs"][0]
    page.evaluate("h => sessionStorage.setItem('klyprima:compress-source', JSON.stringify(h))",
                  {"kind": "reframe", "job": j["id"], "aspect": "9x16", "title": j["title"], "url": out["url"]})
    page.goto(f"{BASE}/video-compressor?from=reframe")
    page.get_by_text("From Smart Reframe").wait_for(timeout=30_000)
    page.get_by_role("button", name=re.compile(r"^Discord")).click()
    page.get_by_text(re.compile(r"guaranteed under 10 MB")).wait_for(timeout=30_000)
    _no_overflow(page)
    _snap(page, "compress-6-phone")
    page.get_by_role("button", name="Compress for Discord").click()
    page.get_by_text("Done: compressed for Discord").wait_for(timeout=240_000)
    _no_overflow(page)
    _snap(page, "compress-7-phone-done")
    assert not errors, errors
    page.close()


def test_site_wide_integration(browser):  # noqa: F811
    page, errors = _page(browser)
    page.goto(BASE)
    # Header, footer, tools showcase and workflow all list the compressor.
    nav = page.get_by_role("navigation", name="Main")
    assert nav.get_by_role("link", name="Compress").get_attribute("href") == "/video-compressor"
    assert page.locator("footer").get_by_role("link", name="Video Compressor", exact=True).count() >= 1
    assert page.locator("footer a[href='/compress-video-for-whatsapp']").count() == 1
    assert page.locator("#tools").get_by_text("Video Compressor").count() >= 1
    _snap(page, "site-1-home")

    sitemap = page.request.get(f"{BASE}/sitemap.xml").text()
    for slug in ("video-compressor", "compress-video-for-discord", "reduce-video-size", "ai-video-clipper",
                 "youtube-to-tiktok", "add-subtitles-to-video", "square-video-converter"):
        assert f"/{slug}</loc>" in sitemap, slug
    manifest = page.request.get(f"{BASE}/manifest.webmanifest").json()
    assert any(s["url"] == "/video-compressor" for s in manifest["shortcuts"])

    # New SEO pages render with their own OG image and twitter card.
    for slug, h1 in (("ai-video-clipper", "The AI video clipper"), ("add-subtitles-to-video", "Add subtitles"),
                     ("square-video-converter", "Make any video square")):
        page.goto(f"{BASE}/{slug}")
        assert page.get_by_role("heading", level=1).inner_text().startswith(h1)
        tw = page.locator('meta[name="twitter:title"]').get_attribute("content")
        assert tw and "Free AI Clip Generator" not in tw, (slug, tw)
        og = page.locator('meta[property="og:image"]').first.get_attribute("content")
        assert og and page.request.get(og.replace("http://localhost:3000", BASE)).status == 200
    page.goto(f"{BASE}/privacy")
    assert page.get_by_role("heading", name="Videos you upload (Video Compressor and Video Splitter)").is_visible()
    assert not errors, errors
    page.close()
