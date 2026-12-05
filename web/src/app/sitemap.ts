import type { MetadataRoute } from "next";
import { CAPTION_PAGES } from "@/lib/captionTools";
import { CLIP_PAGES } from "@/lib/clipTools";
import { COMPRESS_PAGES } from "@/lib/compressTools";
import { PLATFORMS } from "@/lib/platforms";
import { SITE } from "@/lib/site";
import { TOOL_PAGES } from "@/lib/tools";

// Bump a date when that group's pages change: search engines re-crawl what changed first.
const SITE_UPDATED = new Date("2026-12-04");
const DOWNLOADER_UPDATED = new Date("2026-12-04");
const REFRAME_UPDATED = new Date("2026-12-04");
const CAPTIONS_UPDATED = new Date("2026-12-04");
const CLIPS_UPDATED = new Date("2026-12-04");
const COMPRESS_UPDATED = new Date("2026-12-04");
const LEGAL_UPDATED = new Date("2026-12-04");

const page = (slug: string, lastModified: Date, priority = 0.9) => ({
  url: `${SITE.url}/${slug}`,
  lastModified,
  changeFrequency: "weekly" as const,
  priority,
});

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE.url, lastModified: SITE_UPDATED, changeFrequency: "weekly", priority: 1 },
    // Each tool's main page first, a little above its keyword pages.
    ...CLIP_PAGES.map((t, i) => page(t.slug, CLIPS_UPDATED, i === 0 ? 0.95 : 0.9)),
    ...CAPTION_PAGES.map((t, i) => page(t.slug, CAPTIONS_UPDATED, i === 0 ? 0.95 : 0.9)),
    ...TOOL_PAGES.map((t, i) => page(t.slug, REFRAME_UPDATED, i === 0 ? 0.95 : 0.9)),
    ...COMPRESS_PAGES.map((t, i) => page(t.slug, COMPRESS_UPDATED, i === 0 ? 0.95 : 0.9)),
    page("video-downloader", DOWNLOADER_UPDATED),
    ...PLATFORMS.map((p) => page(p.slug, DOWNLOADER_UPDATED, 0.8)),
    ...["about", "contact", "privacy", "terms", "dmca"].map((s) => ({
      url: `${SITE.url}/${s}`,
      lastModified: LEGAL_UPDATED,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];
}
