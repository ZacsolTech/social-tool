#!/bin/sh
# Starts the helpers YouTube needs, then the API. Every helper is optional and never delays the API:
# if one fails, the API simply works without it (see the [start] lines in the deploy logs).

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
#    Runs in the background: the API starts at once and uses WARP only after a real request through it
#    worked (it then finds the proxy address in $WARP_DIR/proxy).
#    CF_WARP_PROFILE  = a saved wgcf-profile.conf (optional; otherwise a new account is made at every start)
#    CF_WARP_ENDPOINT = Cloudflare endpoint(s) to try first, space separated (optional)
WARP_DIR=/tmp/warp
SOCKS=127.0.0.1:40000

warp_works() {
  curl -s --max-time 8 -x "socks5://$SOCKS" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | grep -q '^warp=on'
}

warp_setup() {
  if ! command -v wgcf >/dev/null 2>&1 || ! command -v wireproxy >/dev/null 2>&1; then
    echo "[start] WARP tools are not in this image; YouTube runs without it"
    return
  fi
  mkdir -p "$WARP_DIR" && cd "$WARP_DIR" || return
  rm -f proxy
  if [ -n "${CF_WARP_PROFILE:-}" ]; then
    printf '%s\n' "$CF_WARP_PROFILE" > wgcf-profile.conf
  elif [ ! -s wgcf-profile.conf ]; then
    if ! { timeout 40 wgcf register --accept-tos > register.log 2>&1 && timeout 40 wgcf generate > generate.log 2>&1; }; then
      echo "[start] WARP registration failed; YouTube runs without it: $(tail -n 2 register.log generate.log 2>/dev/null | tr '\n' ' ')"
      return
    fi
  fi
  default_ep=$(sed -n 's/^Endpoint *= *//p' wgcf-profile.conf | head -n 1)
  # Some cloud networks pass WARP's handshake but not its traffic on the default endpoint/port:
  # try the documented WARP IPs and ports until one carries traffic.
  for ep in ${CF_WARP_ENDPOINT:-} "$default_ep" 162.159.192.1:2408 162.159.193.10:2408 \
            162.159.192.1:500 162.159.192.1:1701 162.159.192.1:4500 162.159.195.1:2408; do
    [ -n "$ep" ] || continue
    # Profile with this endpoint, local DNS (no DNS inside the tunnel) and a SOCKS5 listener.
    sed -e "s/^Endpoint *=.*/Endpoint = $ep/" -e '/^DNS *=/d' wgcf-profile.conf > wireproxy.conf
    printf '\n[Socks5]\nBindAddress = %s\n' "$SOCKS" >> wireproxy.conf
    wireproxy -s -c wireproxy.conf > wireproxy.log 2>&1 &
    pid=$!
    ok=""
    for i in 1 2 3; do
      sleep 2
      if warp_works; then ok=1; break; fi
    done
    if [ -n "$ok" ]; then
      echo "socks5://$SOCKS" > proxy
      echo "[start] WARP proxy ready via $ep: YouTube falls back to it when the server's IP is blocked"
      wait "$pid"
      rm -f proxy
      echo "[start] WARP proxy stopped: $(tail -n 3 wireproxy.log | tr '\n' ' ')"
      return
    fi
    kill "$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    echo "[start] WARP endpoint $ep carries no traffic, trying the next one"
  done
  echo "[start] WARP does not work from this server; YouTube runs without it"
}

if [ "${CF_WARP:-false}" = "true" ] && [ -z "${CF_YOUTUBE_PROXY:-}" ]; then
  (warp_setup) &
fi

# On a deploy Railway sends SIGTERM: stop taking connections, give open requests (downloads) up to
# CF_SHUTDOWN_GRACE_SEC to finish, then save every job (app/persist.py) and exit. Set Railway's
# RAILWAY_DEPLOYMENT_DRAINING_SECONDS a bit higher (e.g. 30) so it doesn't kill the process before that.
exec uvicorn app.main:app --host :: --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'   --timeout-graceful-shutdown "${CF_SHUTDOWN_GRACE_SEC:-15}"
