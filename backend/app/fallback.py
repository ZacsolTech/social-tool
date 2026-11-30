"""Fallback extractors: paid APIs used when yt-dlp is blocked on the server's IP.

Data-centre IPs (Railway, AWS, ...) get YouTube's "confirm you're not a bot" check and
Instagram's login wall. These RapidAPI APIs extract the video on their own network and return
media links that work from anywhere. Their answers are turned into yt-dlp style info dicts, so
options, MP3 and downloads work the same way as with yt-dlp.

Providers, tried in this order (one that is out of quota or failing is skipped for a while):
1. "smvd": "Social Media Video Downloader" (YouTube + Instagram). 1 request per link. Returns
   YouTube's own DASH files (named by itag, like yt-dlp), so downloads are resumable.
2. "fastsaver": "Auto Download All In One" (YouTube). /youtube/info costs 2 credits per link and
   /youtube/download 15 credits per file, so the download link is only asked for when someone
   actually downloads (media_url below). One ready MP4 (H.264 + AAC) per quality, no resume.

Only used when yt-dlp fails: reading the link (extractor.resolve) or, for YouTube, downloading
its files (extractor.switch_source).
"""

from __future__ import annotations

import logging
import re
import threading
import time
from typing import Any

import httpx

from .config import Settings

log = logging.getLogger("uvicorn.error")

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
TIMEOUT = 30

_YT_ID = re.compile(r"(?:[?&]v=|youtu\.be/|/shorts/|/live/|/embed/|/v/)([\w-]{11})")
_IG_CODE = re.compile(r"(?:instagram\.com|instagr\.am)/(?:[\w.]+/)?(?:p|reels?|tv)/([\w-]+)")

SMVD, FASTSAVER = "smvd", "fastsaver"
LAZY = "lazy+fastsaver:"        # format url placeholder: the real link is fetched on first download
_QUOTA_PAUSE = 60 * 60          # out of quota / bad key: skip the provider this long
_ERROR_PAUSE = 5 * 60           # server errors / unreachable
_paused_until: dict[str, float] = {}


class FallbackError(Exception):
    def __init__(self, message: str, pause: float = 0):
        super().__init__(message)
        self.pause = pause      # seconds to skip this provider (0 = the error is about this video only)


def _providers(platform_id: str, settings: Settings) -> list[str]:
    if not settings.rapidapi_key:
        return []
    out = []
    if platform_id in ("youtube", "instagram") and settings.rapidapi_host:
        out.append(SMVD)
    if platform_id == "youtube" and settings.rapidapi_host2:
        out.append(FASTSAVER)
    return out


def available(platform_id: str, settings: Settings) -> bool:
    return bool(_providers(platform_id, settings))


def _call(host: str, method: str, path: str, settings: Settings, params: dict[str, str] | None = None,
          json: dict[str, Any] | None = None, timeout: float = TIMEOUT) -> dict[str, Any]:
    key = settings.rapidapi_key or ""
    try:
        r = httpx.request(method, f"https://{host}{path}", params=params, json=json, timeout=timeout,
                          headers={"x-rapidapi-key": key, "x-rapidapi-host": host})
    except httpx.HTTPError as e:
        raise FallbackError(f"API unreachable: {e}", _ERROR_PAUSE) from e
    if r.status_code != 200:
        # 401/403 = bad key or not subscribed, 429 = out of quota: the whole provider is unusable for now.
        pause = _QUOTA_PAUSE if r.status_code in (401, 403, 429) else _ERROR_PAUSE if r.status_code >= 500 else 0
        # Key fingerprint (never the key itself) so a wrong/old key is easy to spot in host logs.
        raise FallbackError(f"API HTTP {r.status_code}: {r.text[:200]} (key ...{key[-4:]}, {len(key)} chars)", pause)
    try:
        return r.json()
    except ValueError as e:
        raise FallbackError("API returned invalid JSON", _ERROR_PAUSE) from e


def _smvd_call(path: str, params: dict[str, str], settings: Settings) -> dict[str, Any]:
    data = _call(settings.rapidapi_host, "GET", path, settings, params=params)
    if data.get("error"):
        err = data["error"]
        raise FallbackError(err.get("message") if isinstance(err, dict) else str(err))
    if not data.get("contents"):
        raise FallbackError("API returned no media")
    return data


# ---------------------------------------------------------------- format mapping


def _mime(md: dict[str, Any]) -> tuple[str, str | None]:
    """'video/mp4; codecs="avc1.4D401F"' -> ('video/mp4', 'avc1.4D401F')."""
    raw = md.get("mime_type") or ""
    mime = raw.split(";")[0].strip().lower()
    m = re.search(r'codecs="?([^";]+)', raw)
    return mime, (m.group(1) if m else md.get("codecs"))


_EXT = {"video/mp4": "mp4", "audio/mp4": "m4a", "video/webm": "webm", "audio/webm": "webm"}


def _format(f: dict[str, Any], fid: str, is_audio: bool, chunked: bool, post_has_audio: bool | None) -> dict[str, Any] | None:
    md = f.get("metadata") or {}
    if not f.get("url") or md.get("is_sr"):
        return None
    mime, codecs = _mime(md)
    if is_audio:
        vcodec, acodec = "none", codecs or "mp4a"
    elif codecs and not md.get("has_audio"):
        vcodec, acodec = codecs, "none"           # DASH video-only track
    elif md.get("has_audio"):
        vcodec, acodec = codecs, None              # muxed, codec names unknown
    else:
        # Instagram's progressive MP4 (no codec info): carries the sound, if the post has any.
        # It is H.264 (checked with ffprobe), so it ranks as a "plays everywhere" single file.
        vcodec = codecs or ("avc1" if mime == "video/mp4" else None)
        acodec = "none" if post_has_audio is False else None
    bitrate = md.get("bitrate") or md.get("average_bitrate") or md.get("bandwidth")
    out = {
        "format_id": fid,
        "url": f["url"],
        "ext": _EXT.get(mime, "m4a" if is_audio else "mp4"),
        "protocol": "https",
        "vcodec": vcodec,
        "acodec": acodec,
        "width": md.get("width") if not is_audio else None,
        "height": md.get("height") if not is_audio else None,
        "fps": md.get("fps") or md.get("frame_rate"),
        "filesize": md.get("content_length"),
        "tbr": bitrate / 1000 if bitrate else None,
        "abr": bitrate / 1000 if is_audio and bitrate else None,
        "format_note": f.get("label"),
        "http_headers": {"User-Agent": UA},
    }
    if chunked:  # YouTube throttles single big requests; same as yt-dlp's default for YouTube
        out["downloader_options"] = {"http_chunk_size": 10 * 1024 * 1024}
    return out


def _itag(f: dict[str, Any]) -> str:
    tag = (f.get("metadata") or {}).get("itag")
    return str(tag) if isinstance(tag, int) or (isinstance(tag, str) and tag.isdigit()) else ""


def _formats(content: dict[str, Any], prefix: str, chunked: bool, post_has_audio: bool | None,
             itag_ids: bool = False) -> list[dict[str, Any]]:
    """itag_ids (YouTube): name each format by its YouTube itag ("137", "140"), the same id yt-dlp uses,
    so a link that switches from yt-dlp to the API mid-download (extractor.switch_source) keeps its
    formats. Same itag of the same video = the same file, byte for byte."""
    videos, audios = content.get("videos") or [], content.get("audios") or []
    tags = [_itag(f) for f in (*videos, *audios)]
    fmts = []
    for n, (i, f, is_audio) in enumerate([(i, f, False) for i, f in enumerate(videos)]
                                         + [(i, f, True) for i, f in enumerate(audios)]):
        tag = tags[n]
        fid = tag if itag_ids and tag and tags.count(tag) == 1 else f"{prefix}{'a' if is_audio else 'v'}{i}"
        x = _format(f, fid, is_audio, chunked, post_has_audio)
        if x:
            fmts.append(x)
    # yt-dlp lists formats worst -> best; build_options relies on that order for ties.
    fmts.reverse()
    return fmts


def _size_fields(formats: list[dict[str, Any]]) -> dict[str, Any]:
    """Top-level width/height (the UI shows the aspect ratio) from the largest video format."""
    vids = [f for f in formats if f.get("width") and f.get("height")]
    if not vids:
        return {}
    best = max(vids, key=lambda f: f["width"] * f["height"])
    return {"width": best["width"], "height": best["height"]}


# ---------------------------------------------------------------- platforms


def _smvd_youtube(url: str, settings: Settings) -> dict[str, Any]:
    m = _YT_ID.search(url)
    if not m:
        raise FallbackError("no YouTube video id in link")
    vid = m.group(1)
    data = _smvd_call("/youtube/v3/video/details", {"videoId": vid}, settings)
    md = data.get("metadata") or {}
    content = data["contents"][0]
    formats = _formats(content, "", True, None, itag_ids=True)
    dur_ms = next((f.get("metadata", {}).get("approx_duration_ms") for f in content.get("videos") or []
                   if f.get("metadata", {}).get("approx_duration_ms")), None)
    author = md.get("author") if isinstance(md.get("author"), dict) else {}
    return {
        "id": vid,
        "title": md.get("title") or "YouTube video",
        "uploader": author.get("name"),
        "webpage_url": f"https://www.youtube.com/watch?v={vid}",
        "thumbnail": md.get("thumbnailUrl") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
        "duration": int(dur_ms) / 1000 if dur_ms else None,
        "formats": formats,
        "http_headers": {"User-Agent": UA},
        **_size_fields(formats),
    }


def _smvd_instagram(url: str, settings: Settings) -> dict[str, Any]:
    m = _IG_CODE.search(url)
    if not m:
        raise FallbackError("no Instagram post code in link")
    code = m.group(1)
    data = _smvd_call("/instagram/v3/media/post/details", {"shortcode": code}, settings)
    md = data.get("metadata") or {}
    extra = md.get("additionalData") if isinstance(md.get("additionalData"), dict) else {}
    author = md.get("author") if isinstance(md.get("author"), dict) else {}
    caption = (md.get("title") or "").strip()
    title = caption.splitlines()[0][:100] if caption else f"Instagram post by {author.get('username') or code}"
    page = f"https://www.instagram.com/p/{code}/"

    entries = []
    contents = data["contents"]
    for i, c in enumerate(contents):
        vids = c.get("videos") or []
        imgs = c.get("images") or []
        thumb = next((v.get("metadata", {}).get("thumbnailUrl") for v in vids if v.get("metadata", {}).get("thumbnailUrl")), None)
        if not thumb and imgs:
            thumb = imgs[0].get("url") if isinstance(imgs[0], dict) else imgs[0]
        formats = _formats(c, f"{i}", False, extra.get("has_audio") if len(contents) == 1 else None)
        entries.append({
            "id": f"{code}_{i}",
            "title": title if len(contents) == 1 else f"{title} ({i + 1})",
            "uploader": author.get("username"),
            "webpage_url": page,
            "thumbnail": thumb or md.get("thumbnailUrl"),
            "duration": None,
            "formats": formats,
            "http_headers": {"User-Agent": UA},
            **_size_fields(formats),
        })
    if len(entries) == 1:
        return entries[0]
    return {"_type": "playlist", "id": code, "title": title, "uploader": author.get("username"),
            "webpage_url": page, "entries": entries}


def _fastsaver_youtube(url: str, settings: Settings) -> dict[str, Any]:
    m = _YT_ID.search(url)
    if not m:
        raise FallbackError("no YouTube video id in link")
    vid = m.group(1)
    page = f"https://www.youtube.com/watch?v={vid}"
    data = _call(settings.rapidapi_host2, "GET", "/youtube/info", settings, params={"url": page})
    if not data.get("ok"):
        raise FallbackError(str(data.get("detail") or data.get("message") or "API error"))
    items = data.get("formats") or []
    audio_size = next((f.get("filesize") for f in items if f.get("type") == "audio" and f.get("filesize")), None)
    formats = []
    if any(f.get("type") == "audio" for f in items):
        formats.append({
            "format_id": "fsaudio", "url": LAZY + "audio", "ext": "mp3", "protocol": "https",
            "vcodec": "none", "acodec": "mp3", "abr": 256, "format_note": "audio",
            "http_headers": {"User-Agent": UA}, "_lazy": {"page": page, "format": "audio"},
        })
    videos = []
    for f in items:
        q = re.match(r"(\d+)p", str(f.get("format") or ""))
        # Up to 1080p: the files are H.264 (plays everywhere); higher qualities aren't worth 15 credits a try.
        if f.get("type") != "video" or not q or int(q.group(1)) > 1080:
            continue
        h = int(q.group(1))
        size = (f.get("filesize") or 0) + (audio_size or 0)
        videos.append({
            "format_id": f"fs{h}", "url": LAZY + f["format"], "ext": "mp4", "protocol": "https",
            "vcodec": "avc1", "acodec": "mp4a", "height": h, "filesize_approx": size or None,
            "format_note": f["format"], "http_headers": {"User-Agent": UA},
            "_lazy": {"page": page, "format": f["format"]},
        })
    if not videos:
        raise FallbackError("API returned no video formats")
    formats += sorted(videos, key=lambda f: f["height"])   # worst -> best, like yt-dlp
    return {
        "id": vid,
        "title": data.get("title") or "YouTube video",
        "uploader": data.get("author"),
        "webpage_url": page,
        "thumbnail": data.get("thumbnail") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
        "duration": data.get("duration"),
        "formats": formats,
        "http_headers": {"User-Agent": UA},
        "height": formats[-1]["height"],
    }


_EXTRACT = {
    (SMVD, "youtube"): _smvd_youtube,
    (SMVD, "instagram"): _smvd_instagram,
    (FASTSAVER, "youtube"): _fastsaver_youtube,
}


def fetch(url: str, platform_id: str, settings: Settings) -> dict[str, Any]:
    """Extract `url` through the first API that works. Returns a yt-dlp style info dict; raises FallbackError."""
    providers = _providers(platform_id, settings)
    if not providers:
        raise FallbackError(f"no API fallback for {platform_id}")
    now = time.monotonic()
    # Paused providers (out of quota...) go last instead of being dropped: better a likely failure than none.
    order = sorted(providers, key=lambda p: _paused_until.get(p, 0) > now)
    errors = []
    for p in order:
        try:
            info = _EXTRACT[(p, platform_id)](url, settings)
            _paused_until.pop(p, None)
            info["_provider"] = p
            return info
        except FallbackError as e:
            errors.append(f"{p}: {e}")
            if e.pause:
                _paused_until[p] = time.monotonic() + e.pause
                log.warning("fallback API %s paused for %d min: %s", p, e.pause // 60, e)
    raise FallbackError(" | ".join(errors))


# ---------------------------------------------------------------- lazy download links (fastsaver)

_lazy_lock = threading.Lock()
_lazy_locks: dict[int, threading.Lock] = {}


def media_url(f: dict[str, Any], settings: Settings) -> str:
    """The URL to download format `f` from. For fastsaver formats the download link is requested on the
    first download (15 credits) and kept on the format, so every later request (ranges, retries) reuses it.
    A re-extraction (extractor.refresh_item) makes new format dicts, and so new links."""
    url = f.get("url") or ""
    if not url.startswith(LAZY):
        return url
    if f.get("_media_url"):
        return f["_media_url"]
    with _lazy_lock:
        if len(_lazy_locks) > 5000:   # ids of formats long gone; a lock is only needed while a link is fetched
            _lazy_locks.clear()
        lock = _lazy_locks.setdefault(id(f), threading.Lock())
    with lock:   # parallel requests for the same file (ffmpeg, IDM) pay for one link, not several
        if f.get("_media_url"):
            return f["_media_url"]
        lazy = f["_lazy"]
        data = _call(settings.rapidapi_host2, "POST", "/youtube/download", settings,
                     json={"url": lazy["page"], "format": lazy["format"]}, timeout=50)
        link = data.get("download_url")
        if not data.get("ok") or not link:
            raise FallbackError(str(data.get("detail") or data.get("message") or "API returned no download link"))
        f["_media_url"] = link
        log.info("fallback API fastsaver: download link for %s (%s)", lazy["page"], lazy["format"])
        return link
