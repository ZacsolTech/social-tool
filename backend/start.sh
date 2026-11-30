#!/bin/sh
# Starts the helpers YouTube needs, then the API. Every helper is optional: if one fails to start,
# the API still starts and simply works without it (see the [start] lines in the deploy logs).

# ffmpeg reaches this API on the same machine. "::" binds IPv6-only, so use [::1] (see config.py).
export CF_INTERNAL_API="${CF_INTERNAL_API:-http://[::1]:${PORT:-8000}}"

# 1. PO token provider (bgutil-ytdlp-pot-provider) on 127.0.0.1:4416. The yt-dlp plugin asks it for
#    YouTube "proof of origin" tokens, which data-centre IPs increasingly need. CF_POT_SERVER=false = off.
if [ "${CF_POT_SERVER:-true}" = "true" ] && [ -d /opt/bgutil/server/node_modules ]; then
  echo "[start] PO token server starting on 127.0.0.1:4416"
  (cd /opt/bgutil/server/node_modules \
    && deno run --allow-env --allow-net --allow-ffi=. --allow-read=. ../src/main.ts --port 4416 2>&1 \
    | sed -u 's/^/[pot] /') &
fi

# 2. Cloudflare WARP (CF_WARP=true): a second, free IP for YouTube, used when the server's own IP is
#    blocked (app/extractor.py, source "proxy"). wgcf creates a free WARP account + WireGuard profile;
#    wireproxy runs it as a SOCKS5 proxy on 127.0.0.1:40000 (no root / TUN device needed).
#    CF_WARP_PROFILE = a saved wgcf-profile.conf (optional; otherwise a new one is made at every start).
if [ "${CF_WARP:-false}" = "true" ] && [ -z "${CF_YOUTUBE_PROXY:-}" ]; then
  if command -v wgcf >/dev/null 2>&1 && command -v wireproxy >/dev/null 2>&1; then
    W=/tmp/warp
    mkdir -p "$W"
    (
      cd "$W" || exit 1
      if [ -n "${CF_WARP_PROFILE:-}" ]; then
        printf '%s\n' "$CF_WARP_PROFILE" > wgcf-profile.conf
      elif [ ! -s wgcf-profile.conf ]; then
        timeout 40 wgcf register --accept-tos > register.log 2>&1 && timeout 40 wgcf generate > generate.log 2>&1
      fi
    )
    if [ -s "$W/wgcf-profile.conf" ]; then
      { cat "$W/wgcf-profile.conf"; printf '\n[Socks5]\nBindAddress = 127.0.0.1:40000\n'; } > "$W/wireproxy.conf"
      (wireproxy -c "$W/wireproxy.conf" 2>&1 | sed -u 's/^/[warp] /') &
      ok=""
      for i in 1 2 3 4 5 6 7 8 9 10; do
        if curl -s --max-time 6 -x socks5h://127.0.0.1:40000 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | grep -q '^warp=on'; then
          ok=1
          break
        fi
        sleep 2
      done
      if [ -n "$ok" ]; then
        export CF_YOUTUBE_PROXY="socks5h://127.0.0.1:40000"
        echo "[start] WARP proxy ready: YouTube falls back to it when the server's IP is blocked"
      else
        echo "[start] WARP proxy did not come up; YouTube runs without it"
      fi
    else
      echo "[start] WARP registration failed; YouTube runs without it ($(tail -n 2 "$W/register.log" 2>/dev/null))"
    fi
  else
    echo "[start] WARP tools are not in this image; YouTube runs without it"
  fi
fi

exec uvicorn app.main:app --host :: --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
