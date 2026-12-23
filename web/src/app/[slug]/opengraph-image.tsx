import { ImageResponse } from "next/og";
import { CAPTION_PAGES } from "@/lib/captionTools";
import { CLIP_PAGES } from "@/lib/clipTools";
import { COMPRESS_PAGES } from "@/lib/compressTools";
import { CONTENT } from "@/lib/content";
import { PLATFORMS } from "@/lib/platforms";
import { SITE } from "@/lib/site";
import { SPLIT_PAGES } from "@/lib/splitTools";
import { TOOL_PAGES } from "@/lib/tools";

export const alt = `${SITE.name}: free AI video tools`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

type Card = { tool: string; h1: string };

const CARDS: Record<string, Card> = {};
for (const p of CLIP_PAGES) CARDS[p.slug] = { tool: "AI Clips", h1: p.h1 };
for (const p of CAPTION_PAGES) CARDS[p.slug] = { tool: "AI Captions", h1: p.h1 };
for (const p of TOOL_PAGES) CARDS[p.slug] = { tool: "Smart Reframe", h1: p.h1 };
for (const p of COMPRESS_PAGES) CARDS[p.slug] = { tool: "Video Compressor", h1: p.h1 };
for (const p of SPLIT_PAGES) CARDS[p.slug] = { tool: "Video Splitter", h1: p.h1 };
for (const p of PLATFORMS) CARDS[p.slug] = { tool: `${p.short} Downloader`, h1: CONTENT[p.id].h1 };

export function generateStaticParams() {
  return Object.keys(CARDS).map((slug) => ({ slug }));
}

/** Share card: the page's headline on the site's warm dark ground, the tool's name as a quiet label. */
export default async function OgImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = CARDS[slug] ?? { tool: SITE.name, h1: SITE.slogan };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: "#0f1014", color: "#f4f4f5" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34, fontWeight: 600 }}>
          <svg width="52" height="52" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#e11d48" />
            <path d="M12 9.5v13l11-6.5-11-6.5Z" fill="#ffffff" />
          </svg>
          {SITE.name}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 28, color: "#fb7185" }}>{c.tool}</div>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 600, letterSpacing: -2.5, lineHeight: 1.04, maxWidth: 1000 }}>{c.h1}</div>
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#71717a" }}>Free · No watermark · No sign-up</div>
      </div>
    ),
    size,
  );
}
