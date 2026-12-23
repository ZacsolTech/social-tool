"""Browser system test of the Video Splitter and the site around it (real Next.js build + real API).

Not part of the normal run. Start both servers, then:
    KLY_E2E_URL=http://localhost:3010 pytest tests/e2e/test_split_browser.py -s
Screenshots are written to .tmp/e2e/.
"""

from __future__ import annotations

import io
import json
import os
import re
import subprocess
import zipfile

import pytest

from app.reframe.media import ffprobe_bin
from tests.e2e.test_browser import _snap, browser  # noqa: F401  (fixture)
from tests.test_split_api import shots  # noqa: F401  (fixture)

BASE = os.environ.get("KLY_E2E_URL")
pytestmark = pytest.mark.skipif(not BASE, reason="set KLY_E2E_URL to run browser tests")


def _page(browser, **kw):  # noqa: F811
    page = browser.new_page(**{"viewport": {"width": 1366, "height": 900}, **kw})
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    return page, errors


def _no_overflow(page) -> None:
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 1, f"page scrolls sideways by {wide}px"


def _cuts(page) -> list[float]:
    return [float(v) for v in page.get_by_test_id("cut").evaluate_all("els => els.map(e => e.getAttribute('aria-valuenow'))")]


def _seek(page, frac: float) -> None:
    """Click the timeline track at a fraction of its width (moves the playhead there)."""
    page.get_by_test_id("timeline").scroll_into_view_if_needed()
    box = page.get_by_test_id("timeline").bounding_box()
    page.mouse.click(box["x"] + box["width"] * frac, box["y"] + box["height"] - 12)


def _wait_ready(page) -> None:
    """The video is uploaded and listened to: the waveform and the filmstrip are on the timeline."""
    page.wait_for_function("() => !document.body.innerText.includes('Opening the video')", timeout=60_000)
    page.get_by_test_id("timeline").wait_for(timeout=60_000)
    page.wait_for_function("() => document.querySelector('[data-testid=timeline] [style*=filmstrip]') !== null", timeout=120_000)


def _duration(data: bytes, tmp_path) -> float:
    p = tmp_path / "out.mp4"
    p.write_bytes(data)
    out = subprocess.run([ffprobe_bin(), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True).stdout
    return float(out)


def test_equal_parts_edit_and_split(browser, shots):  # noqa: F811
    page, errors = _page(browser)
    page.goto(f"{BASE}/split-video-into-equal-parts")

    # SEO: page-specific title, canonical, social card and structured data.
    assert "Split Video into Equal Parts" in page.title() and page.title().endswith("| Klyprima")
    assert page.locator('link[rel="canonical"]').get_attribute("href").endswith("/split-video-into-equal-parts")
    types = [json.loads(s).get("@type") for s in page.locator('script[type="application/ld+json"]').all_text_contents()]
    assert {"WebApplication", "FAQPage", "BreadcrumbList", "HowTo"} <= set(types)
    og = page.locator('meta[property="og:image"]').first.get_attribute("content")
    assert og and page.request.get(re.sub(r"^https?://[^/]+", BASE, og)).status == 200

    page.get_by_text("Drop the video you want to split").wait_for()
    _snap(page, "split-1-empty")
    page.set_input_files("input[type=file]", str(shots["talk"]))

    # The preset cuts it into 3 parts straight away; once it has been listened to, the first cut moves into the
    # pause at 7.05-8 s (the second has none near it and stays on 13.33).
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2", timeout=60_000)
    assert page.get_by_test_id("part-row").count() == 3
    _wait_ready(page)
    page.wait_for_function("() => document.querySelector('[data-testid=cut]').getAttribute('aria-valuenow') !== '6.67'", timeout=60_000)
    assert _cuts(page) == [7.47, 13.33], _cuts(page)
    page.get_by_test_id("split-button").filter(has_text="Split into 3 videos").wait_for(timeout=60_000)
    _snap(page, "split-2-editor")

    # Add a cut with S at the playhead, undo and redo it.
    _seek(page, 0.5)
    page.keyboard.press("s")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 3")
    page.keyboard.press("Control+z")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2")
    page.keyboard.press("Control+y")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 3")
    page.keyboard.press("Control+z")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2")

    # Drag the first cut to the right.
    before = _cuts(page)
    page.get_by_test_id("cut").first.scroll_into_view_if_needed()
    handle = page.get_by_test_id("cut").first.bounding_box()
    track = page.get_by_test_id("timeline").bounding_box()
    page.mouse.move(handle["x"] + handle["width"] / 2, handle["y"] + 30)
    page.mouse.down()
    page.mouse.move(handle["x"] + handle["width"] / 2 + track["width"] * 0.05, handle["y"] + 30, steps=8)
    page.mouse.up()
    after = _cuts(page)
    assert after[0] > before[0] + 0.3, (before, after)
    assert after[1] == before[1]

    # Name the first part, delete the second from the list.
    page.get_by_label("Name of part 1").fill("Intro / hello")
    page.get_by_label("Name of part 1").press("Tab")
    page.get_by_test_id("part-row").nth(1).get_by_role("button", name="Delete").click()
    page.get_by_test_id("split-button").filter(has_text="Split into 2 videos").wait_for()

    # Reorder in the side panel: drag part 3 above part 1 by its handle (the files come out in this order).
    grip = page.get_by_test_id("part-handle").nth(2).bounding_box()
    row = page.get_by_test_id("part-row").first.bounding_box()
    page.mouse.move(grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2)
    page.mouse.down()
    page.mouse.move(grip["x"] + grip["width"] / 2, row["y"] + 4, steps=10)
    page.mouse.up()
    page.wait_for_function("() => [...document.querySelectorAll('[data-testid=part-row]')].map(r => r.dataset.index).join() === '2,0,1'")
    _snap(page, "split-3-edited")

    # The timeline follows the new order (part 3, part 1, then the deleted part 2); only parts still side by side
    # keep a cut handle between them.
    labels = page.evaluate(
        "() => [...document.querySelectorAll('[data-testid=clip]')]"
        ".sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)"
        ".map((c) => c.querySelector('span')?.textContent.split(' ')[0])"
    )
    assert labels == ["3", "1", "2"], labels
    assert _cuts(page) == after[:1]
    # Playback too: from the end of part 3 (the end of the video) it goes on with part 1.
    first = page.get_by_test_id("clip").first.bounding_box()
    page.mouse.click(first["x"] + first["width"] - 8, first["y"] + 20)
    page.keyboard.press(" ")
    page.wait_for_function("() => { const v = document.querySelector('[data-testid=player]'); return !v.paused && v.currentTime > 0.2 && v.currentTime < 5; }", timeout=10_000)
    page.keyboard.press(" ")

    page.get_by_test_id("split-button").click()
    page.get_by_text(re.compile(r"Done: 2 videos ready")).wait_for(timeout=180_000)
    _snap(page, "split-4-done")
    assert page.get_by_test_id("result-part").count() == 2
    assert page.get_by_test_id("result-part").nth(1).get_by_text("Intro / hello").is_visible()

    # Each part downloads, and so does the ZIP of both, in the order chosen.
    first = page.get_by_test_id("result-part").nth(1).get_by_role("link", name=re.compile("Download")).get_attribute("href")
    resp = page.request.get(f"{BASE}{first}")
    assert resp.status == 200 and resp.headers["content-type"] == "video/mp4"
    assert "Intro-hello.mp4" in resp.headers.get("content-disposition", "")
    z = page.get_by_role("link", name=re.compile(r"Download all \(2,")).get_attribute("href")
    names = zipfile.ZipFile(io.BytesIO(page.request.get(f"{BASE}{z}").body())).namelist()
    assert names == ["01-talk-part-01.mp4", "02-Intro-hello.mp4"], names   # numbered in the chosen order

    # A reload brings the result back; the cuts can still be changed.
    page.reload()
    page.get_by_text(re.compile(r"Done: 2 videos ready")).wait_for(timeout=30_000)
    page.get_by_role("button", name="Change the cuts").click()
    page.get_by_test_id("split-button").filter(has_text="Split into 2 videos").wait_for()
    assert _cuts(page) == after[:1]
    assert [r.get_attribute("data-index") for r in page.get_by_test_id("part-row").all()] == ["2", "0", "1"]
    assert not errors, errors
    page.close()


def test_cutter_join(browser, shots, tmp_path):  # noqa: F811
    page, errors = _page(browser)
    page.goto(f"{BASE}/video-cutter")
    page.set_input_files("input[type=file]", str(shots["talk"]))
    _wait_ready(page)

    # The editor opens full screen once the video is chosen; no cutting options to pick (Precise by default).
    page.get_by_test_id("editor").wait_for()
    assert page.get_by_role("radio", name=re.compile(r"^(Fast|Precise)")).count() == 0
    _seek(page, 0.26)
    page.keyboard.press("s")
    _seek(page, 0.74)
    page.keyboard.press("s")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2")
    cuts = _cuts(page)
    assert abs(cuts[0] - 5.2) < 0.15 and abs(cuts[1] - 14.8) < 0.15, cuts   # frame-exact, where you clicked

    # Like in an editor: the second split selected the piece it ended, so Delete deletes the middle straight away.
    page.keyboard.press("Delete")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=clip]')[1]?.dataset.deleted === 'true'")
    assert page.get_by_role("button", name="Restore Del").is_visible()

    # Q / W delete what's before / after the playhead in its clip, in one step each; undo takes them back.
    _seek(page, 0.1)
    page.keyboard.press("w")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 3")
    assert page.locator("[data-testid=clip][data-deleted]").count() == 2
    page.keyboard.press("Control+z")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2")
    _seek(page, 0.9)
    page.keyboard.press("q")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 3")
    page.keyboard.press("Control+z")
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 2")
    assert _cuts(page) == cuts
    label = page.get_by_test_id("split-button").inner_text()
    assert "Join 2 parts into one video" in label, label
    _snap(page, "split-5-cutter")

    # Back closes the editor and keeps the cuts; Continue editing opens it again.
    page.get_by_role("button", name="Close the editor").click()
    page.get_by_role("button", name="Continue editing").click()
    page.get_by_test_id("editor").wait_for()
    assert _cuts(page) == cuts

    page.get_by_test_id("split-button").click()
    page.get_by_text("Done: your video is ready").wait_for(timeout=120_000)
    _snap(page, "split-6-joined")
    href = page.get_by_test_id("result-part").get_by_role("link", name=re.compile("Download")).get_attribute("href")
    got = _duration(page.request.get(f"{BASE}{href}").body(), tmp_path)
    assert abs(got - (cuts[0] + 20 - cuts[1])) < 0.15, (got, cuts)
    assert not errors, errors
    page.close()


def test_phone_dark_status_page(browser, shots):  # noqa: F811
    page, errors = _page(browser, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, color_scheme="dark")
    page.goto(f"{BASE}/split-video-for-whatsapp-status")
    assert page.get_by_role("heading", level=1).inner_text().lower().startswith("split")
    page.set_input_files("input[type=file]", str(shots["talk"]))
    _wait_ready(page)
    _no_overflow(page)

    # 20 s is under one Status, so nothing's cut; cut it by hand with taps: the timeline, then Split.
    assert page.get_by_test_id("cut").count() == 0
    tl = page.get_by_test_id("timeline")
    for f in (0.25, 0.5, 0.75):
        tl.scroll_into_view_if_needed()
        box = tl.bounding_box()
        tl.tap(position={"x": box["width"] * f, "y": box["height"] - 15})
        page.get_by_title("Split at the playhead (S)").tap()
    page.wait_for_function("() => document.querySelectorAll('[data-testid=cut]').length === 3")
    # Tool first: the editor's toolbar is on screen without scrolling past an intro.
    assert page.get_by_role("heading", level=1).bounding_box()["height"] < 120
    _no_overflow(page)
    _snap(page, "split-7-phone")
    page.get_by_test_id("split-button").click()
    page.get_by_text(re.compile(r"Done: 4 videos ready")).wait_for(timeout=180_000)
    _no_overflow(page)
    _snap(page, "split-8-phone-done")
    assert not errors, errors
    page.close()


def test_site_wide_integration(browser):  # noqa: F811
    page, errors = _page(browser)
    page.goto(BASE)
    nav = page.get_by_role("navigation", name="Main")
    assert nav.get_by_role("link", name="Split").get_attribute("href") == "/video-splitter"
    assert page.locator("footer").get_by_role("link", name="Video Splitter", exact=True).count() >= 1
    assert page.locator("footer a[href='/split-video-for-whatsapp-status']").count() == 1
    assert page.locator("#tools").get_by_text("Video Splitter").count() >= 1
    _snap(page, "split-9-home")
    page.set_viewport_size({"width": 1024, "height": 800})
    _no_overflow(page)
    page.locator("footer").scroll_into_view_if_needed()
    _snap(page, "split-10-footer")

    sitemap = page.request.get(f"{BASE}/sitemap.xml").text()
    for slug in ("video-splitter", "split-video-for-whatsapp-status", "split-video-for-instagram-stories",
                 "split-video-into-equal-parts", "video-cutter"):
        assert f"/{slug}</loc>" in sitemap, slug
    manifest = page.request.get(f"{BASE}/manifest.webmanifest").json()
    assert any(s["url"] == "/video-splitter" for s in manifest["shortcuts"])
    page.goto(f"{BASE}/privacy")
    assert page.get_by_role("heading", name="Videos you upload (Video Compressor and Video Splitter)").is_visible()
    assert not errors, errors
    page.close()
