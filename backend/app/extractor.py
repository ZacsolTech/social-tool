"""Resolve a social link into a clean list of download options using yt-dlp."""

from __future__ import annotations

import logging
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import yt_dlp
from yt_dlp.utils import DownloadError, ExtractorError

from . import fallback
from .config import Settings, get_settings
from .platforms import Platform

log = logging.getLogger("uvicorn.error")


class ResolveError(Exception):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass
class Option:
    id: str
    label: str
    kind: str                     # "video" | "audio" | "image"
    ext: str                      # extension of the file the user receives
    formats: list[str]            # yt-dlp format ids to fetch (1 = single file, 2 = video+audio merge)
    transcode: str | None = None  # "mp3" = convert audio, "remux" = merge / pack streams into a regular MP4 (copy),
                                  # "h264" = re-encode video to H.264 + AAC (Facebook VP9/AV1)
    image_url: str | None = None  # for kind == "image"
    quality: int = 0              # short side in px (video) or kbps (audio)
    size: int | None = None       # bytes (estimate)
    note: str | None = None
    has_audio: bool = True
    best: bool = False
    rank: int = 0                 # internal: yt-dlp order, worst -> best

    @property
    def direct(self) -> bool:
        """Single file, no processing: relayed byte-for-byte (resumable, multi-connection)."""
        return len(self.formats) == 1 and self.transcode is None

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id, "label": self.label, "kind": self.kind, "ext": self.ext,
            "quality": self.quality, "size": self.size, "note": self.note,
            "has_audio": self.has_audio, "best": self.best,
            # MP3 / ffmpeg fallbacks take a few seconds before bytes flow; the UI says so.
            "instant": self.kind == "image" or self.direct or (len(self.formats) == 2 and self.transcode is None),
            # Converted by ffmpeg: the page prepares the file first (POST /api/prepare), then downloads it.
            "prepare": self.transcode is not None,
        }


@dataclass
class Item:
    index: int
    title: str
    duration: float | None
    thumbnail: str | None
    width: int | None
    height: int | None
    info: dict[str, Any]
    options: list[Option] = field(default_factory=list)
    error: str | None = None

    def format(self, format_id: str) -> dict[str, Any] | None:
        return next((f for f in self.info.get("formats") or [self.info] if f.get("format_id") == format_id), None)


@dataclass
class Resolved:
    token: str
    platform: Platform
    url: str
    title: str
    uploader: str | None
    webpage_url: str
    items: list[Item]
    created: float
    http_headers: dict[str, str]
    # The yt-dlp session that extracted this link. Kept open so downloads reuse its
    # cookies (TikTok/Instagram media URLs need them) and network settings.
    ydl: Any = None
    lock: threading.Lock = field(default_factory=threading.Lock)
    active: int = 0               # downloads streaming right now (don't expire mid-download)
    vmux: dict = field(default_factory=dict)   # (item, option) -> planned virtual MP4 (or None)
    source: str = "ytdlp"         # "ytdlp" or "api" (fallback.py): decides how expired URLs are refreshed
    relay_errors: dict = field(default_factory=dict)   # format id -> last relay error (shown when ffmpeg fails)
    generation: int = 0           # +1 whenever the item's info/options are replaced (refresh or source switch)
    tried: set = field(default_factory=set)        # sources switch_source already tried for this link
    old_ydls: list = field(default_factory=list)   # sessions replaced by switch_source (closed with the link)

    def item(self, index: int) -> Item:
        if not 0 <= index < len(self.items):
            raise ResolveError("Item not found", 404)
        return self.items[index]

    def close(self) -> None:
        for old in self.old_ydls:
            try:
                old.close()
            except Exception:  # noqa: BLE001
                pass
        self.old_ydls.clear()
        if self.ydl is not None:
            try:
                self.ydl.close()
            except Exception:  # noqa: BLE001
                pass
            self.ydl = None


def ydl_params(settings: Settings, **extra: Any) -> dict[str, Any]:
    params: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "socket_timeout": 15,
        "retries": 3,
        "extractor_retries": 0,      # resolve() retries network errors itself, within a time budget
        "playlistend": 12,            # carousels / multi-video posts, but never whole profiles
        "noplaylist": False,
        # Node is installed on this machine; deno is yt-dlp's default if present.
        "js_runtimes": {"deno": {}, "node": {}},
        # yt-dlp caches YouTube player code; keep it inside the project (D:), not in the user profile.
        "cachedir": str(settings.ytdlp_cache_dir),
    }
    if settings.ffmpeg_location:
        params["ffmpeg_location"] = settings.ffmpeg_location
    if settings.proxy:
        params["proxy"] = settings.proxy
    if settings.pot_url:
        params["extractor_args"] = {"youtubepot-bgutilhttp": {"base_url": [settings.pot_url]}}
    if settings.cookies_file:
        params["cookiefile"] = str(settings.cookies_file)
    params.update(extra)
    return params


# ---------------------------------------------------------------- errors

_FRIENDLY = [
    # YouTube's bot check on data-centre IPs (Railway etc.). Its text also says "sign in" and
    # "cookies", so it must be matched before the "private" rule or users see a wrong reason.
    (r"not a bot|confirm you.?re not|bot detection",
     "YouTube is blocking our server right now. Please try again later."),
    # Instagram's login wall for data-centre IPs ("redirected to the login page ... rate-limit").
    (r"redirected to the login page|rate.?limit (reached|for accessing)|exceeded the rate.?limit",
     "Instagram is limiting our server right now. Please try again in a few minutes."),
    (r"private|login required|log in|sign in|authenticat|cookies", "This post is private or needs a login. Only public posts can be downloaded."),
    (r"no video|There is no video", "This post has no video in it (it may be photos only)."),
    (r"not available in your country|geo.?restrict", "This video is blocked in the server's region."),
    (r"removed|deleted|does not exist|not found|404|unavailable", "This video is unavailable. It may have been deleted."),
    (r"unsupported url", "This link is not a video page. Copy the link of the post itself."),
    (r"rate.?limit|429|too many requests", "The platform is limiting requests right now. Please try again in a minute."),
    (r"HTTP Error 403|ip address is blocked", "The platform is blocking our server right now. Please try again in a minute."),
    (r"timed out|timeout|connection|transport|failed to perform|universal data|rehydration",
     "We couldn't reach the platform just now. Please try again in a few seconds."),
]


def friendly_error(exc: Exception) -> str:
    msg = str(exc)
    for pattern, text in _FRIENDLY:
        if re.search(pattern, msg, re.I):
            return text
    return "We couldn't read this link. Check that the post is public and try again."


# ---------------------------------------------------------------- options


def _short_side(f: dict[str, Any]) -> int:
    w, h = f.get("width"), f.get("height")
    if w and h:
        return min(w, h)
    return h or 0


_VIDEO_EXTS = {"mp4", "webm", "mov", "mkv", "flv", "3gp", "m4v", "ts"}


def _has_video(f: dict[str, Any]) -> bool:
    vc = f.get("vcodec")
    if vc == "none":
        return False
    if vc or f.get("height") or f.get("width"):
        return True
    # Facebook/X often give plain "hd"/"sd" MP4 links with no codec metadata.
    return f.get("ext") in _VIDEO_EXTS or str(f.get("protocol", "")).startswith("m3u8")


def _has_audio(f: dict[str, Any]) -> bool:
    ac = f.get("acodec")
    if ac == "none":
        return False
    if ac:
        return True
    # Unknown codec info: a format with no video info is probably audio,
    # and most direct MP4s from social sites are muxed.
    return f.get("vcodec") != "none" or not _has_video(f)


def _size(f: dict[str, Any], duration: float | None) -> int | None:
    s = f.get("filesize") or f.get("filesize_approx")
    if s:
        return int(s)
    if f.get("tbr") and duration:
        return int(f["tbr"] * 1000 / 8 * duration)
    return None


def _is_watermarked(f: dict[str, Any]) -> bool:
    text = f"{f.get('format_note') or ''} {f.get('format_id') or ''}".lower()
    return "watermark" in text


def _quality_label(px: int) -> str:
    for std in (2160, 1440, 1080, 720, 540, 480, 360, 240, 144):
        if px >= std * 0.9:
            return {2160: "4K", 1440: "2K"}.get(std, f"{std}p")
    return f"{px}p" if px else "SD"


def _usable(f: dict[str, Any]) -> bool:
    if f.get("ext") in ("mhtml", "json") or "storyboard" in (f.get("format_note") or "").lower():
        return False
    # YouTube "-sr" = AI super-resolution upscale; "-drc" audio handled by _audio_score.
    if str(f.get("format_id") or "").endswith("-sr"):
        return False
    if f.get("protocol") in ("http_dash_segments", "f4m", "ism", "mhtml", "rtmp", "rtsp"):
        return False  # fragment lists we can't stream; every platform also offers plain/HLS files
    return bool(f.get("url") or f.get("fragments") or f.get("manifest_url"))


def _is_plain_http(f: dict[str, Any]) -> bool:
    """One plain file at one URL (can be relayed as-is), as opposed to HLS/DASH fragments."""
    return f.get("protocol") in ("http", "https", None) and bool(f.get("url")) and not f.get("fragments")


def _audio_score(f: dict[str, Any]) -> tuple:
    note = f"{f.get('format_id') or ''} {f.get('format_note') or ''}".lower()
    return (
        (f.get("ext") == "m4a") or str(f.get("acodec") or "").startswith("mp4a"),  # AAC plays in every MP4 player
        "drc" not in note,                            # YouTube: skip dynamic-range-compressed copies
        (f.get("audio_channels") or 2) <= 2,          # stereo over 5.1 (phones, social re-uploads)
        f.get("language_preference") or 0,            # YouTube: original-language track first
        f.get("abr") or f.get("tbr") or 0,
    )


def _is_h264(f: dict[str, Any]) -> bool:
    return str(f.get("vcodec") or "").startswith(("avc", "h264"))


def build_options(info: dict[str, Any], max_bytes: int | None = None, platform_id: str | None = None) -> list[Option]:
    duration = info.get("duration")
    # Facebook serves VP9/AV1 video (stutters and drifts out of sync in many players) and its
    # plain "hd"/"sd" files often have no audio track despite giving no codec info.
    facebook = platform_id == "facebook"
    formats = [f for f in (info.get("formats") or [info]) if _usable(f)]

    clean = [f for f in formats if not _is_watermarked(f)]
    if clean:  # TikTok: always prefer the no-watermark files
        formats = clean

    audio_only = [f for f in formats if _has_audio(f) and not _has_video(f)]
    best_audio = max(audio_only, key=_audio_score) if audio_only else None

    # one best candidate per quality bucket
    buckets: dict[str, dict[str, Any]] = {}
    for rank, f in enumerate(formats):   # yt-dlp lists formats worst -> best
        if not _has_video(f):
            continue
        px = _short_side(f)
        if px:
            label = _quality_label(px)
        else:
            fid = str(f.get("format_id") or "")
            label = {"hd": "HD", "sd": "SD"}.get(fid.lower(), (f.get("format_note") or fid or "Video")[:12])
        score = (
            _has_audio(f) or best_audio is not None,                 # must end up with sound
            str(f.get("vcodec") or "").startswith(("avc", "h264")),  # plays everywhere
            f.get("ext") == "mp4",                                   # MP4 DASH -> instant, resumable merge
            _is_plain_http(f),                                       # plain file beats HLS: faster, exact size
            _has_audio(f),                                           # single file = instant, resumable
            f.get("tbr") or 0,
            px,
            rank,
        )
        cur = buckets.get(label)
        if cur is None or score > cur["score"]:
            buckets[label] = {"f": f, "score": score, "px": px, "rank": rank}

    options: list[Option] = []
    for label, b in buckets.items():
        f = b["f"]
        muxed = _has_audio(f)
        if facebook and best_audio is not None and f.get("acodec") is None:
            muxed = False   # unknown audio: add the DASH audio track rather than risk a silent file
        transcode = None
        if muxed or best_audio is None:
            ids = [f["format_id"]]
            size = _size(f, duration)
            has_audio = muxed
            if _is_plain_http(f):
                # A single progressive file keeps its own container (almost always mp4).
                ext = f.get("ext") if f.get("ext") in ("mp4", "webm", "mov", "m4v") else "mp4"
            else:
                ext, transcode = "mp4", "remux"   # HLS/DASH stream -> ffmpeg packs it into one MP4
        else:
            ids = [f["format_id"], best_audio["format_id"]]
            vs, as_ = _size(f, duration), _size(best_audio, duration)
            size = vs + (as_ or 0) if vs else None   # unknown video size: show none, not just the audio's
            # ffmpeg merges into a regular MP4 on the server (no re-encode). The instant virtual merge
            # (vmux.py) makes a fragmented MP4, which Windows' players and many phones play with lag,
            # A/V drift or no sound at all, even though the file is correct.
            has_audio, ext, transcode = True, "mp4", "remux"
        if facebook and not _is_h264(f):
            transcode = "h264"   # re-encode to H.264 + AAC-LC: plays smoothly and in sync everywhere
        if max_bytes and size and size > max_bytes:
            continue  # e.g. YouTube 4K: over the server file-size limit
        options.append(Option(
            id="v" + (str(b["px"]) if b["px"] else re.sub(r"\W", "", label.lower()) or str(b["rank"])),
            label=label, kind="video", ext=ext, formats=ids, transcode=transcode,
            quality=b["px"], size=size, has_audio=has_audio, rank=b["rank"],
            note=None if has_audio else "No sound",
        ))
    options.sort(key=lambda o: (o.has_audio, o.quality, o.rank), reverse=True)
    if options:
        # "Best" = sharpest version up to 1080p: 4K/2K files are huge and most phones can't show them.
        best = next((o for o in options if o.has_audio and o.quality <= 1080), options[0])
        best.best = True
        options.remove(best)
        options.insert(0, best)

    # Audio: from the best audio-only stream, or from the smallest muxed file.
    audio_src = best_audio
    if audio_src is None:
        muxed = [f for f in formats if _has_audio(f)]
        audio_src = min(muxed, key=lambda f: _size(f, duration) or 1 << 60) if muxed else None
    if audio_src is not None:
        options.append(Option(
            id="mp3", label="MP3", kind="audio", ext="mp3", formats=[audio_src["format_id"]], transcode="mp3",
            quality=192, size=int(192_000 / 8 * duration) if duration else None, note="192 kbps",
        ))
        if best_audio is not None and best_audio.get("ext") == "m4a" and _is_plain_http(best_audio):
            options.append(Option(
                id="m4a", label="M4A", kind="audio", ext="m4a", formats=[best_audio["format_id"]],
                quality=int(best_audio.get("abr") or 0), size=_size(best_audio, duration), note="Original quality",
            ))

    thumb = info.get("thumbnail")
    if thumb:
        options.append(Option(
            id="thumb", label="Cover", kind="image", ext="jpg", formats=[], image_url=thumb, note="Thumbnail",
        ))
    return options


# ---------------------------------------------------------------- resolve


def _make_item(i: int, e: dict[str, Any], settings: Settings, platform_id: str | None = None) -> Item:
    item = Item(
        index=i,
        title=e.get("title") or e.get("description") or f"Video {i + 1}",
        duration=e.get("duration"),
        thumbnail=e.get("thumbnail"),
        width=e.get("width"),
        height=e.get("height"),
        info=e,
    )
    if item.duration and item.duration > settings.max_duration_sec:
        item.error = f"Too long (max {settings.max_duration_sec // 60} min)."
    else:
        item.options = build_options(e, settings.max_filesize_mb * 1024 * 1024, platform_id)
        if not item.options:
            item.error = "No downloadable formats found."
    return item


_NET_RETRIES = 5
_NET_BUDGET = 25   # seconds of retrying; keeps the whole request under hosts' 60 s idle cutoff (Railway)
_NET_ERR = re.compile(
    r"connection (was )?reset|forcibly closed|connection aborted|timed out|recv failure|"
    r"failed to perform|ssl|universal data|rehydration|remote end closed",
    re.I,
)


# yt-dlp errors that mean "the platform is blocking this server", not "this post is gone".
# These switch to the fallback API (fallback.py).
_BLOCKED_ERR = re.compile(
    r"not a bot|sign in|log ?in|cookies|rate.?limit|429|403|blocked|private|"
    r"empty media response|unable to extract|requested content is not available",
    re.I,
)
_SKIP_SEC = 10 * 60
# (platform id, source) -> monotonic time: that source was blocked recently, try the others first.
_skip_until: dict[tuple[str, str], float] = {}

# Where a link's info came from, in the order they are tried:
#   "ytdlp": yt-dlp from this server's IP (free)
#   "proxy": yt-dlp through CF_YOUTUBE_PROXY, e.g. Cloudflare WARP (free, another IP; YouTube only)
#   "api":   the paid fallback APIs (fallback.py)
SOURCES = ("ytdlp", "proxy", "api")


def _skip(platform_id: str, source: str) -> None:
    _skip_until[(platform_id, source)] = time.monotonic() + _SKIP_SEC


def _skipped(platform_id: str, source: str) -> bool:
    return _skip_until.get((platform_id, source), 0) > time.monotonic()


def _proxy_for(platform_id: str, settings: Settings) -> str | None:
    """YouTube's second route: CF_YOUTUBE_PROXY, or Cloudflare WARP once start.sh has checked that it carries
    traffic (it writes the proxy address to a file then, and removes it if WARP stops)."""
    if platform_id != "youtube":
        return None
    if settings.youtube_proxy:
        return settings.youtube_proxy
    try:
        return settings.warp_proxy_file.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def _new_ydl(settings: Settings, platform_id: str, source: str) -> Any:
    extra: dict[str, Any] = {"noplaylist": platform_id == "youtube"}
    if source == "proxy":
        extra["proxy"] = _proxy_for(platform_id, settings)
    return yt_dlp.YoutubeDL(ydl_params(settings, **extra))


def _api_fetch(url: str, platform: Platform, settings: Settings) -> dict[str, Any] | None:
    try:
        info = fallback.fetch(url, platform.id, settings)
        log.info("resolved via fallback API %s: %s", info.get("_provider"), url)
        return info
    except fallback.FallbackError as e:
        log.warning("fallback API failed for %s: %s", url, e)
        return None


def _ytdlp_extract(ydl: Any, url: str) -> dict[str, Any]:
    deadline = time.monotonic() + _NET_BUDGET
    for attempt in range(_NET_RETRIES):
        try:
            return ydl.sanitize_info(ydl.extract_info(url, download=False))
        except (DownloadError, ExtractorError) as exc:
            # Connection resets / timeouts come in short bursts on some networks (seen with
            # TikTok): retry a few times before giving up. Real errors (private, deleted) don't retry.
            if attempt == _NET_RETRIES - 1 or not _NET_ERR.search(str(exc)) or time.monotonic() > deadline:
                raise
            log.info("resolve retry %d for %s: %s", attempt + 1, url, str(exc)[:120])
            time.sleep(1.0)
    raise AssertionError("unreachable")


def resolve(url: str, platform: Platform, settings: Settings) -> Resolved:
    """yt-dlp first (free); if the platform blocks this server: yt-dlp through the YouTube proxy (WARP,
    free), then the paid APIs. A source that was blocked recently is tried last for a while."""
    sources = ["ytdlp"]
    if _proxy_for(platform.id, settings):
        sources.append("proxy")
    if fallback.available(platform.id, settings):
        sources.append("api")
    sources.sort(key=lambda src: _skipped(platform.id, src))   # stable: recently blocked ones go last
    info, source, ydl, first_exc = None, "ytdlp", None, None
    for src in sources:
        if src == "api":
            info = _api_fetch(url, platform, settings)
            if info is not None:
                # Downloads are relayed through a plain yt-dlp session (API links work from any IP).
                ydl, source = _new_ydl(settings, platform.id, "ytdlp"), "api"
                break
            continue
        cand = _new_ydl(settings, platform.id, src)
        try:
            info, ydl, source = _ytdlp_extract(cand, url), cand, src
            if src != "ytdlp":
                log.info("resolved via %s: %s", src, url)
            break
        except (DownloadError, ExtractorError) as exc:
            cand.close()
            log.warning("resolve (%s) failed for %s: %s", src, url, exc)
            if src == "proxy":   # the proxy itself may be down: never let it decide, move on to the API
                _skip(platform.id, src)
                continue
            first_exc = first_exc or exc
            if not _BLOCKED_ERR.search(str(exc)):
                raise ResolveError(friendly_error(exc)) from exc   # private / deleted: no other source helps
            _skip(platform.id, src)
        except BaseException:
            cand.close()
            raise
    if info is None:
        if first_exc is not None:
            raise ResolveError(friendly_error(first_exc)) from first_exc
        raise ResolveError("We couldn't read this link. Please try again in a minute.")

    if not info:
        ydl.close()
        raise ResolveError("Nothing to download was found at this link.")

    entries = (
        [e for e in info.get("entries") or [] if e]
        if info.get("_type") in ("playlist", "multi_video")
        else [info]
    )
    if not entries:
        ydl.close()
        raise ResolveError("Nothing to download was found at this link.")

    first = entries[0]
    return Resolved(
        token=secrets.token_urlsafe(12),
        platform=platform,
        url=url,
        title=info.get("title") or first.get("title") or platform.name + " video",
        uploader=info.get("uploader") or info.get("channel") or first.get("uploader"),
        webpage_url=info.get("webpage_url") or url,
        items=[_make_item(i, e, settings, platform.id) for i, e in enumerate(entries)],
        created=time.time(),
        http_headers=dict(first.get("http_headers") or {}),
        ydl=ydl,
        source=source,
    )


def _adopt(resolved: Resolved, item: Item, info: dict[str, Any], settings: Settings) -> int:
    """Use a newly extracted `info` for `item` (fresh URLs, or another source). Options whose files exist
    in the new info with the same id and size keep working unchanged, even mid-download (YouTube itags:
    same itag of the same video = the same file). The others are replaced by the new option with the
    same id (a request still using the old files gets "changed, try again" and starts over).
    Call with resolved.lock held. Returns how many options were kept unchanged."""
    new_formats = {f.get("format_id"): f for f in info.get("formats") or [info]}

    def same_file(fid: str) -> bool:
        old, new = item.format(fid), new_formats.get(fid)
        if old is None or new is None:
            return False
        a, b = old.get("filesize"), new.get("filesize")
        return not a or not b or a == b

    if all(same_file(fid) for o in item.options for fid in o.formats):
        item.info = info
        resolved.generation += 1
        return len(item.options)
    new_options = {o.id: o for o in build_options(info, settings.max_filesize_mb * 1024 * 1024, resolved.platform.id)}
    options, kept = [], 0
    for o in item.options:
        if all(same_file(fid) for fid in o.formats):
            options.append(o)
            kept += 1
        else:
            resolved.vmux.pop((item.index, o.id), None)   # planned from the old files
            if o.id in new_options:
                new = new_options.pop(o.id)
                new.best = o.best
                options.append(new)
    if not any(o.best for o in options):
        best = next((o for o in options if o.kind == "video" and o.has_audio), None)
        if best:
            best.best = True
    item.info = info
    item.options = options
    resolved.generation += 1
    return kept


def refresh_item(resolved: Resolved, index: int) -> None:
    """Media URLs expire (TikTok within minutes). Re-extract one item from the link's current source."""
    item = resolved.item(index)
    page = item.info.get("webpage_url") or resolved.webpage_url
    settings = get_settings()
    with resolved.lock:
        if resolved.source == "api":
            info = fallback.fetch(resolved.url, resolved.platform.id, settings)
        else:
            info = resolved.ydl.sanitize_info(resolved.ydl.extract_info(page, download=False))
        if info.get("_type") in ("playlist", "multi_video"):
            entries = [e for e in info.get("entries") or [] if e]
            info = entries[index] if index < len(entries) else entries[0]
        _adopt(resolved, item, info, settings)


def _next_sources(resolved: Resolved, settings: Settings) -> list[str]:
    """Sources this link can still switch to when its downloads are refused (YouTube, single video)."""
    if resolved.platform.id != "youtube" or len(resolved.items) != 1:
        return []
    out = []
    if resolved.source == "ytdlp" and _proxy_for("youtube", settings) and "proxy" not in resolved.tried:
        out.append("proxy")
    if resolved.source != "api" and "api" not in resolved.tried and fallback.available("youtube", settings):
        out.append("api")
    return out


def can_switch_source(resolved: Resolved) -> bool:
    return bool(_next_sources(resolved, get_settings()))


def switch_source(resolved: Resolved, seen_generation: int) -> bool:
    """yt-dlp read this YouTube link, but YouTube refuses to send its files to this server's IP (every media
    request gets 403: data-centre IPs such as Railway's). Re-extract the link from the next source (the
    YouTube proxy / WARP, then the paid APIs, whose links work from any IP) and serve the rest of its
    downloads from there. Returns True if the link changed since `seen_generation` (by this call or by
    another request meanwhile), i.e. the caller should open the file again."""
    settings = get_settings()
    with resolved.lock:
        if resolved.generation != seen_generation:
            return True
        for src in _next_sources(resolved, settings):
            resolved.tried.add(src)
            if src == "api":
                try:
                    info = fallback.fetch(resolved.url, "youtube", settings)
                except Exception as e:  # noqa: BLE001
                    log.warning("downloads refused for %s and the fallback APIs failed too: %s", resolved.url, e)
                    continue
                ydl = _new_ydl(settings, "youtube", "ytdlp")
            else:
                ydl = _new_ydl(settings, "youtube", src)
                try:
                    info = _ytdlp_extract(ydl, resolved.webpage_url)
                except Exception as e:  # noqa: BLE001
                    ydl.close()
                    _skip("youtube", src)
                    log.warning("downloads refused for %s; %s couldn't read it either: %s", resolved.url, src, e)
                    continue
            if info.get("_type") in ("playlist", "multi_video"):
                entries = [e for e in info.get("entries") or [] if e]
                if not entries:
                    ydl.close()
                    continue
                info = entries[0]
            item = resolved.items[0]
            if not any(_has_video(f) for f in info.get("formats") or [info] if _usable(f)):
                ydl.close()
                log.warning("%s has no usable video for %s", src, resolved.url)
                continue
            old_source = resolved.source
            kept = _adopt(resolved, item, info, settings)
            resolved.old_ydls.append(resolved.ydl)   # may still be in use by a running request: closed later
            resolved.ydl, resolved.source = ydl, src
            # New links on this platform try the source that just failed last, for a while.
            _skip("youtube", old_source)
            via = f" ({info.get('_provider')})" if src == "api" else ""
            log.warning("youtube refused downloads for %s from %s: switched the link to %s%s "
                        "(%d of %d options unchanged)", resolved.url, old_source, src, via, kept, len(item.options))
            return True
        return False


def safe_filename(title: str, suffix: str, ext: str) -> str:
    base = re.sub(r"[^\w\s-]", "", title, flags=re.UNICODE).strip()
    base = re.sub(r"[\s_-]+", "-", base)[:60].strip("-") or "video"
    return f"{base}-{suffix}.{ext}"
