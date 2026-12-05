# Deploying Klyprima to Railway

The project deploys as **two Railway services** from one GitHub repo:

| Service | Folder | What it is | Public? |
|---|---|---|---|
| `backend` | `/backend` | FastAPI + yt-dlp + FFmpeg + Deno (Dockerfile) | No, private network only |
| `web` | `/web` | Next.js website (Dockerfile); forwards `/api/*` to `backend` | Yes |

Both Dockerfiles are already in the repo. They haven't been test-built locally (Docker on this PC stores data on C:), so the first Railway build is the real test. If a build fails, copy the build log and fix from there.

---

## Step 1: Put the code on GitHub

Create an **empty private** repo on github.com (no README), then:

```powershell
cd "D:\Shehryar Bhai Work\video downloader"
git init
git add .
git commit -m "Klyprima phase 1"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

`.gitignore` already excludes the venv, node_modules, caches, `.tmp` and `backend/.env`.

---

## Step 2: Create the `backend` service

1. railway.com → **New Project → Deploy from GitHub repo** → pick the repo.
2. Open the service → **Settings**:
   - **Service name:** `backend` (exactly this; the web service refers to it by name)
   - **Root Directory:** `/backend` (the Dockerfile there is detected automatically)
   - **Healthcheck Path:** `/api/health`
   - **Replicas:** 1 (pasted links are remembered in memory)
3. **Variables:**

   | Name | Value | Required |
   |---|---|---|
   | `PORT` | `8000` | Yes |
   | `CF_ENABLE_YOUTUBE` | `true` / `false` | No (default `true`) |
   | `CF_COOKIES_TXT` | whole cookies.txt file (see Step 6) | Only if platforms block the server |
   | `CF_PROXY` | `http://user:pass@host:port` | Only if platforms block the server |
   | `CF_GROQ_API_KEY` | Groq key, free tier (Captions speech-to-text + AI text, see Step 4c) | Strongly recommended |
   | `CF_CLOUDFLARE_ACCOUNT_ID`, `CF_CLOUDFLARE_API_TOKEN` | Cloudflare Workers AI, free tier (backup speech-to-text) | Recommended |
   | `CF_ANTHROPIC_API_KEY` | Anthropic key (paid; best AI text quality) | Later |

4. Do **not** generate a public domain for this service.

---

## Step 3: Create the `web` service

1. Same project → **+ New → GitHub Repo** → same repo.
2. **Settings:**
   - **Service name:** `web`
   - **Root Directory:** `/web`
3. **Variables:**

   | Name | Value |
   |---|---|
   | `PORT` | `3000` |
   | `API_ORIGIN` | `http://${{backend.RAILWAY_PRIVATE_DOMAIN}}:8000` |

4. **Settings → Networking → Generate Domain** (target port `3000`).
5. Copy that domain and add one more variable:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SITE_URL` | `https://<the generated domain>` |

   This is baked into the build (sitemap, canonical links), so set it **before** the build runs.

---

## Step 4: Deploy and test

1. Redeploy `backend` first, then `web`.
2. Watch the build logs until both show **Active**.
3. Open the web domain and test, starting with the platforms least likely to be blocked:
   1. Pinterest or Facebook link
   2. YouTube link (try a 720p/1080p option: it should start in the browser/IDM immediately with a known size)
   3. TikTok link
4. Backend check: in the backend service's logs you should see `GET /api/health 200`.

---

## Step 4b: Reframe tool (landscape → portrait)

Nothing extra to install: the AI model files are inside the image (`backend/models/`) and the Docker build checks them. Things to know:

| Topic | Detail |
|---|---|
| CPU | Converting is CPU work. Measured on a 12-thread PC: about **1.5× the video length** for Smart Reframe and **~3× faster than real time** for Blur Fill. Give the backend **at least 4 vCPU / 4 GB RAM** in Railway (Settings → Resources) and keep `CF_REFRAME_WORKERS=1` per 4 vCPU. Extra jobs wait in a queue with their position shown. |
| Disk | Uploads and results live in `/.tmp` inside the container and are deleted after 24 h (`CF_REFRAME_TTL_SEC`). New uploads are refused when free space drops below `CF_REFRAME_MIN_FREE_GB` (2 GB). A redeploy wipes them, which is fine (people just convert again). |
| Bandwidth | Uploads are free on Railway; every finished video downloaded counts as egress (~$0.05/GB). |
| Limits | 1 GB per upload, 30 min per conversion, 40 conversions per visitor per day, 2 at a time. All in `backend/.env.example`. |
| Links | "Paste a link" and the downloader's **Make it vertical** reuse the downloader (same proxy/cookies/RapidAPI fallback). Turn off with `CF_REFRAME_ALLOW_LINKS=false` (e.g. for the AdSense review). |

Test after deploying: open `/landscape-to-portrait-video-converter`, upload a short video, convert with Smart Reframe, open the shot editor and apply one change.

---

## Step 4c: Captions tool (AI captions)

It works with **no setup** (speech-to-text on the backend's own CPU), but that is slow and much less accurate. For accurate captions **at no cost**, add the free keys below to the **backend** variables. The app uses them in this order and moves to the next one automatically when a free daily limit is used up:

| Order | Provider (free tier) | Variables | Free amount | What it does |
|---|---|---|---|---|
| 1 | **Groq** (Whisper large-v3-turbo + gpt-oss-120b). Sign up at console.groq.com → API Keys, no card | `CF_GROQ_API_KEY` | ~8 h of audio/day (2,000 requests); ~1,000 AI text requests/day | Accurate speech-to-text in seconds, plus AI translation (25 languages), Roman Urdu, highlights + emojis, hook ideas |
| 2 | **Cloudflare Workers AI** (same Whisper model). Free account → Workers AI → "Use REST API" | `CF_CLOUDFLARE_ACCOUNT_ID`, `CF_CLOUDFLARE_API_TOKEN` (permission: Workers AI) | 10,000 neurons/day ≈ 3.5 h of audio | Backup speech-to-text when Groq's daily limit is reached |
| 3 | Local faster-whisper ("small", in the Docker image) | none | unlimited, CPU-bound | Last resort; slower, weaker on Urdu/Hindi |
| later | **Anthropic** (paid) | `CF_ANTHROPIC_API_KEY` | pay per use | Best-quality AI text features; used instead of Groq's text model when set |

Free limits are set by the providers and change from time to time; check their dashboards. Together the two free tiers cover roughly 11 hours of audio a day (about 650 one-minute videos).

| Topic | Detail |
|---|---|
| CPU / RAM | Burning captions in is FFmpeg work (about real-time or faster for 1080p). Without a Groq key, the local speech model also uses the CPU (~1 GB RAM for "small"). 4 vCPU / 4 GB as for Reframe is fine; raise `CF_CAPTIONS_WORKERS` with more CPU. |
| Image size | The local model adds ~480 MB. If you use Groq, you can build without it: set the build variable `WHISPER_PRELOAD` to empty (Railway → Variables, available at build time); it's then downloaded only if ever needed. |
| Limits | 60 min per video, 30 new caption projects per visitor per day, 60 AI actions per day, 40 exports per hour (all `CF_CAPTIONS_*` in `backend/.env.example`). |
| Privacy | The privacy page already describes Groq (audio) and Anthropic (caption text). If you don't set those keys, nothing leaves your server. |

Test after deploying: open `/auto-caption-generator`, upload a short talking video, press **Generate captions**, edit a word, pick a style, open **Boost → Auto-highlight**, then **Export video** and download the MP4 and SRT. Then try `/roman-urdu-caption-generator` with an Urdu clip.

---

## Step 4d: Video Compressor

Nothing to install or sign up for: it's FFmpeg only, and the Docker image's Debian FFmpeg already has libx264, libx265 and zimg (HDR). Things to know:

| Topic | Detail |
|---|---|
| CPU | Two-pass encoding of a 1-minute 1080p video takes ~20–40 s on 4 vCPU. It shares the backend's CPU with Reframe and Captions; keep `CF_COMPRESS_WORKERS=1` per 4 vCPU. Extra jobs wait in a queue with their position shown. |
| Disk | Uses the same uploads folder and 24 h cleanup as Reframe. |
| Limits | 60 min per video, 40 compressions per visitor per day, 2 at a time, max target 2000 MB (all `CF_COMPRESS_*` in `backend/.env.example`; defaults need no variables). |
| Links | "Paste a link" uses the downloader, so `CF_REFRAME_ALLOW_LINKS=false` also turns it off here. |

Test after deploying: open `/compress-video-for-whatsapp`, upload a phone video over 16 MB, check the estimate, compress, and confirm the download is under 16 MB. On a phone, try **Share to an app**.

---

## Step 5: Custom domain (klyprima.com)

0. Register `klyprima.com` first (normal price, about $10–12/year, at any registrar such as Cloudflare Registrar, Namecheap or Porkbun). Also register `klyprima.ai` so nobody else can take it, and `clipprima.com` (the spelling people type when they hear the name) and forward it to `klyprima.com`.
1. `web` service → **Settings → Networking → Custom Domain** → enter `klyprima.com` (and `www.klyprima.com`).
2. Add the DNS records Railway shows at your domain registrar.
3. Change `NEXT_PUBLIC_SITE_URL` to `https://klyprima.com` and redeploy `web`.
4. Create the `support@klyprima.com` mailbox (e.g. Zoho Mail free plan or Google Workspace). The site already shows this address on the Contact, Privacy, Terms and DMCA pages.

---

## Step 6: If YouTube / TikTok / Instagram fail on Railway

Data-centre IPs (Railway, AWS, etc.) are often blocked. Typical errors: *"Sign in to confirm you're not a bot"*, *"The platform is blocking our server"*, *"This post is private or needs a login"*.

For YouTube the backend tries these in order, cheapest first, both when reading a link and when YouTube refuses to send the video files (every download 403, "The platform refused the download"). In the second case it switches the link in the middle of the download (`extractor.switch_source`, log line `youtube refused downloads for ... switched the link to ...`):

| Order | Route | Cost | Setup |
|---|---|---|---|
| 1 | yt-dlp from Railway's IP, with **PO tokens** (bgutil server inside the image, started by `start.sh`) | free | nothing; logs show `[start] PO token server starting` and `[pot] ...` lines |
| 2 | yt-dlp through **Cloudflare WARP** (another IP) | free | backend variable `CF_WARP` = `true`; logs show `[start] WARP proxy ready` |
| 3 | **API 1**, "Social Media Video Downloader" | 1 request per link (BASIC: 200/month) | `CF_RAPIDAPI_KEY` |
| 4 | **API 2**, "Auto Download All In One" | 2 credits per link + 15 per downloaded file (BASIC: 1,000/month, about 55 downloads) | same key, subscribe to the API; `CF_RAPIDAPI_HOST2` has the right default |

A route that was blocked goes last for the next 10 minutes; an API that is out of quota (HTTP 429) or rejects the key is skipped for an hour (log line `fallback API ... paused`). Instagram uses yt-dlp, then API 1.

- **`CF_RAPIDAPI_KEY`**: your RapidAPI key (the `x-rapidapi-key` value in an API's Code snippet tab). One key works for every API the RapidAPI app is subscribed to.
- **`CF_WARP`**: `true` turns WARP on. A new free WARP account is made at every start. To keep one, copy `/tmp/warp/wgcf-profile.conf` from a running container into `CF_WARP_PROFILE`.
- PO tokens need no variable (`CF_POT_SERVER=false` turns the server off).

Downloads, MP3 and merging work the same way on every route. API 2 files can't be resumed (the API doesn't support it). Keep an eye on usage in the RapidAPI dashboard.

Other options (no API cost, more upkeep):

1. **`CF_COOKIES_TXT`**
   - Log in to YouTube (and/or Instagram) in a browser with a **throwaway account**. Never use your main account: it can get flagged.
   - Export cookies in Netscape format with a "Get cookies.txt LOCALLY"-type extension.
   - Paste the whole file contents as the variable value.
2. **`CF_PROXY`**
   - A residential proxy, in the form `http://user:pass@host:port`.
   - Cookies alone often aren't enough from cloud IPs; a residential proxy is what works reliably. It is the proxy cost already budgeted in the proposal (§9).

---

## Step 7: Updating

- Every `git push` to `main` redeploys automatically.
- YouTube breaks yt-dlp regularly. About **once a week**:

  ```powershell
  cd "D:\Shehryar Bhai Work\video downloader\backend"
  uv lock --upgrade-package yt-dlp
  cd ..
  git commit -am "Update yt-dlp"
  git push
  ```

- DMCA takedowns: add the URL or video ID to `backend/blocklist.txt`, commit and push.

---

## Costs and limits

| Item | Detail |
|---|---|
| Plan | Hobby plan (about $5/month, includes $5 of usage) |
| Bandwidth | About **$0.05 per GB** sent out. Every downloaded byte passes through the server. Example: 1,000 downloads/day × 30 MB ≈ 900 GB/month ≈ **$45/month** extra. |
| Request length | Railway cuts any request at **15 minutes**. Video downloads can be resumed by the browser/IDM; MP3 can't. |
| Idle cutoff | Requests that send nothing for **60 seconds** are cancelled. The app is already tuned to stay under this. |
| Replicas | Keep **1** backend replica (links and Reframe jobs are kept in memory). |

**Recommendation:** Railway is good for launch and testing. When traffic grows, move to a VPS (e.g. Hetzner, ~20 TB bandwidth included). The same Dockerfiles work there.

---

## Before launch checklist

- [ ] `klyprima.com` bought and connected
- [ ] `NEXT_PUBLIC_SITE_URL` set to `https://klyprima.com`
- [ ] `support@klyprima.com` mailbox created and receiving mail
- [ ] YouTube, TikTok and Instagram tested from the Railway server (cookies/proxy added if needed)
- [ ] Decide on YouTube before applying for AdSense (`CF_ENABLE_YOUTUBE=false`, or a separate domain; see proposal §6)
- [ ] yt-dlp updated within the last week
- [ ] Free `CF_GROQ_API_KEY` (and Cloudflare account ID + token) set on the backend (Captions), and one caption export tested on Railway

## Sources

- [Railway private networking](https://docs.railway.com/private-networking)
- [Railway specs & limits](https://docs.railway.com/networking/public-networking/specs-and-limits.md)
- [Railway 60 s idle cutoff](https://station.railway.com/questions/edge-kills-requests-with-no-response-byt-c65210de)
- [Railway video egress costs](https://station.railway.com/questions/huge-egress-costs-for-video-streaming-d51e2c9d)
- [Railway pricing breakdown](https://www.withorb.com/pricing-atlas/railway)
- [yt-dlp data-centre bot-check issue](https://github.com/yt-dlp/yt-dlp/issues/10128)
- [Cookies vs proxies from cloud servers](https://dev.to/osovsky/i-was-building-a-cloud-video-service-youtube-turned-me-into-an-ip-trafficker-1l9o)
