/** The Klyprima tool catalog: one place that the header, footer, home page and "more tools" cards read from. */

import { CAPTION_PAGES, CAPTIONS_SLUG } from "./captionTools";
import { CLIP_PAGES, CLIPS_SLUG } from "./clipTools";
import { COMPRESS_PAGES, COMPRESS_SLUG } from "./compressTools";
import { PLATFORMS } from "./platforms";
import { SPLIT_PAGES, SPLIT_SLUG } from "./splitTools";
import { REFRAME_SLUG, TOOL_PAGES } from "./tools";

export type ToolId = "download" | "clips" | "captions" | "reframe" | "compress" | "split";

export type CatalogTool = {
  id: ToolId;
  name: string;            // full name: "AI Clips"
  short: string;           // in the header: "Clips"
  href: string;
  /** one line under the name */
  tagline: string;
  /** a short paragraph for tool cards */
  body: string;
  cta: string;
  /** the main tool we lead with (AI Clips): shown first and bigger everywhere */
  featured?: boolean;
  pages: { href: string; label: string }[];
};

export const TOOLS: CatalogTool[] = [
  {
    id: "clips",
    featured: true,
    name: "AI Clips",
    short: "AI Clips",
    href: `/${CLIPS_SLUG}`,
    tagline: "Long video to viral Shorts",
    body: "Drop a podcast, interview or stream. The AI finds the best moments, scores them, cuts them on full sentences and makes captioned vertical clips.",
    cta: "Find viral clips",
    pages: CLIP_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.nav })),
  },
  {
    id: "captions",
    name: "AI Captions",
    short: "Captions",
    href: `/${CAPTIONS_SLUG}`,
    tagline: "Word-by-word animated captions",
    body: "Accurate captions in 40+ languages, checked twice by AI. Urdu in Nastaliq, Roman Urdu, Hindi, Arabic. Style them, then export MP4 or SRT.",
    cta: "Add captions",
    pages: CAPTION_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.nav })),
  },
  {
    id: "reframe",
    name: "Smart Reframe",
    short: "Reframe",
    href: `/${REFRAME_SLUG}`,
    tagline: "Landscape to 9:16, speaker in frame",
    body: "Turn 16:9 into vertical for TikTok, Reels and Shorts. The AI follows whoever talks, splits two people and keeps slides whole.",
    cta: "Make it vertical",
    pages: TOOL_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.nav })),
  },
  {
    id: "download",
    name: "Video Downloader",
    short: "Downloader",
    href: "/video-downloader",
    tagline: "Save any social video in HD",
    body: "Paste a YouTube, TikTok, Instagram, Facebook or X link. HD MP4 with no watermark, MP3 or the cover image. No pop-ups, no sign-up.",
    cta: "Paste a link",
    pages: [{ href: "/video-downloader", label: "All sites" }, ...PLATFORMS.map((p) => ({ href: `/${p.slug}`, label: `${p.short} downloader` }))],
  },
  {
    id: "compress",
    name: "Video Compressor",
    short: "Compress",
    href: `/${COMPRESS_SLUG}`,
    tagline: "Smaller files for any app",
    body: "Shrink a video for WhatsApp, Discord, email or Instagram, or to any size in MB. See the size before you start, guaranteed under the limit.",
    cta: "Compress a video",
    pages: COMPRESS_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.nav })),
  },
  {
    id: "split",
    name: "Video Splitter",
    short: "Split",
    href: `/${SPLIT_SLUG}`,
    tagline: "Cut a video into parts",
    body: "Split on a timeline with the pictures and sound, every N seconds or into equal parts, cut in the pauses. Lossless, or frame-exact.",
    cta: "Split a video",
    pages: SPLIT_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.nav })),
  },
];

export const toolById = (id: ToolId) => TOOLS.find((t) => t.id === id)!;

export const FEATURED = TOOLS.find((t) => t.featured)!;
/** Everything except the main tool. */
export const SECONDARY = TOOLS.filter((t) => !t.featured);

/** Which tool a page belongs to (for "more tools" sections and breadcrumbs). */
export function toolOfSlug(slug: string): ToolId | null {
  if (CLIP_PAGES.some((p) => p.slug === slug)) return "clips";
  if (CAPTION_PAGES.some((p) => p.slug === slug)) return "captions";
  if (TOOL_PAGES.some((p) => p.slug === slug)) return "reframe";
  if (COMPRESS_PAGES.some((p) => p.slug === slug)) return "compress";
  if (SPLIT_PAGES.some((p) => p.slug === slug)) return "split";
  if (slug === "video-downloader" || PLATFORMS.some((p) => p.slug === slug)) return "download";
  return null;
}
