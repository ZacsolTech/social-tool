/**
 * Every fixed page of the site, in one list: the sitemap and the ZACBOS connector both read it.
 * Blog posts are not here; they live in the database (see seoDb.ts).
 *
 * `id` is the stable key ZACBOS uses for a page and the key of its SEO overrides: "home" for "/", else the path
 * without the leading slash. Never change an id: its saved SEO fields would be orphaned.
 */
import { CAPTION_PAGES } from "./captionTools";
import { CLIP_PAGES } from "./clipTools";
import { COMPRESS_PAGES } from "./compressTools";
import { CONTENT } from "./content";
import { PLATFORMS } from "./platforms";
import { SITE } from "./site";
import { SPLIT_PAGES } from "./splitTools";
import { TOOL_PAGES } from "./tools";

// Bump a date when that group's pages change: search engines re-crawl what changed first.
const SITE_UPDATED = "2026-12-04";
const DOWNLOADER_UPDATED = "2026-12-04";
const REFRAME_UPDATED = "2026-12-04";
const CAPTIONS_UPDATED = "2026-12-04";
const CLIPS_UPDATED = "2026-12-04";
const COMPRESS_UPDATED = "2026-12-04";
const SPLIT_UPDATED = "2026-12-21";
const LEGAL_UPDATED = "2026-12-04";

export type SitePage = {
  id: string;
  path: string;
  type: "home" | "tool" | "downloader" | "legal" | "blog";
  title: string;
  description: string;
  updated: string;
  priority: number;
  changeFrequency: "weekly" | "yearly";
};

export const HOME_TITLE = `${SITE.name}: Free AI Clip Generator, Long Video to Shorts`;

/** Titles and descriptions of the pages whose files don't take them from a catalog. */
export const FIXED = {
  downloader: {
    title: "Free Video Downloader: No Watermark, HD & MP3",
    description:
      "Download YouTube, TikTok, Instagram, Facebook and X videos in HD without watermark, or as MP3. One paste, no sign-up, no pop-up ads. Free.",
  },
  blog: {
    title: "Blog",
    description: `Guides and tips from ${SITE.name}: turning long videos into Shorts, captions that get watched, and posting to TikTok, Reels and YouTube.`,
  },
  about: {
    title: "About",
    description: `${SITE.name} is a free AI studio for creators: AI Clips turns long videos into Shorts, plus AI Captions, Smart Reframe, a Video Compressor, a Video Splitter and a video downloader.`,
  },
  contact: {
    title: "Contact",
    description: `Contact the ${SITE.name} team: questions, feedback or a problem with AI Clips, Captions, Reframe, the Video Compressor, the Splitter or the video downloader. We reply within two days.`,
  },
  privacy: {
    title: "Privacy Policy",
    description: `How ${SITE.name} handles your data: most downloads stream straight to you, converted files are deleted within 30 minutes, uploads within 24 hours, and nothing is used to train AI.`,
  },
  terms: {
    title: "Terms of Service",
    description: `The terms for using ${SITE.name} AI Clips, Captions, Reframe, the Video Compressor, the Video Splitter and the video downloader: fair use, your content and AI results.`,
  },
  dmca: {
    title: "Copyright & DMCA",
    description: `How to send a copyright or DMCA notice to ${SITE.name}, what to include, and how we act on valid notices quickly.`,
  },
} as const;

const tool = (updated: string) => (t: { slug: string; title: string; description: string }, i: number): SitePage => ({
  id: t.slug,
  path: `/${t.slug}`,
  type: "tool",
  title: t.title,
  description: t.description,
  updated,
  // Each tool's main page first, a little above its keyword pages.
  priority: i === 0 ? 0.95 : 0.9,
  changeFrequency: "weekly",
});

const legal = (id: "about" | "contact" | "privacy" | "terms" | "dmca"): SitePage => ({
  id,
  path: `/${id}`,
  type: "legal",
  ...FIXED[id],
  updated: LEGAL_UPDATED,
  priority: 0.3,
  changeFrequency: "yearly",
});

/** In sitemap order. */
export const SITE_PAGES: SitePage[] = [
  { id: "home", path: "/", type: "home", title: HOME_TITLE, description: SITE.description, updated: SITE_UPDATED, priority: 1, changeFrequency: "weekly" },
  ...CLIP_PAGES.map(tool(CLIPS_UPDATED)),
  ...CAPTION_PAGES.map(tool(CAPTIONS_UPDATED)),
  ...TOOL_PAGES.map(tool(REFRAME_UPDATED)),
  ...COMPRESS_PAGES.map(tool(COMPRESS_UPDATED)),
  ...SPLIT_PAGES.map(tool(SPLIT_UPDATED)),
  { id: "video-downloader", path: "/video-downloader", type: "downloader", ...FIXED.downloader, updated: DOWNLOADER_UPDATED, priority: 0.9, changeFrequency: "weekly" },
  ...PLATFORMS.map((p): SitePage => ({
    id: p.slug,
    path: `/${p.slug}`,
    type: "downloader",
    title: CONTENT[p.id].title,
    description: CONTENT[p.id].description,
    updated: DOWNLOADER_UPDATED,
    priority: 0.8,
    changeFrequency: "weekly",
  })),
  { id: "blog", path: "/blog", type: "blog", ...FIXED.blog, updated: SITE_UPDATED, priority: 0.7, changeFrequency: "weekly" },
  ...(["about", "contact", "privacy", "terms", "dmca"] as const).map(legal),
];

export const sitePageById = (id: string) => SITE_PAGES.find((p) => p.id === id) ?? null;
