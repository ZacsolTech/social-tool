/**
 * Which one-segment paths ("/something") the site answers. The proxy uses this to send a real 404 for anything
 * else before rendering starts: app/[slug] serves a prerendered shell with status 200 for any unknown slug and
 * only reports "not found" inside the stream, which search engines record as a soft 404.
 * (Cache Components doesn't allow `dynamicParams = false`, the usual fix.)
 *
 * When you add a top-level folder under src/app, add it to STATIC_ROUTES, or the proxy will answer 404 for it.
 */
import { CAPTION_PAGES } from "./captionTools";
import { CLIP_PAGES } from "./clipTools";
import { COMPRESS_PAGES } from "./compressTools";
import { PLATFORMS } from "./platforms";
import { SPLIT_PAGES } from "./splitTools";
import { TOOL_PAGES } from "./tools";

/** The slugs app/[slug] renders. */
export const SLUGS: string[] = [...PLATFORMS, ...TOOL_PAGES, ...CAPTION_PAGES, ...CLIP_PAGES, ...COMPRESS_PAGES, ...SPLIT_PAGES].map((p) => p.slug);

/** The other top-level routes (folders and files in src/app without a file extension in their URL). */
const STATIC_ROUTES = ["about", "blog", "contact", "dmca", "privacy", "terms", "video-downloader", "opengraph-image", "pwa-icon", "_not-found"];

const KNOWN = new Set([...SLUGS, ...STATIC_ROUTES]);

/** False only for a one-segment path, without a file extension, that no route serves. */
export function isKnownTopLevel(pathname: string): boolean {
  const m = pathname.match(/^\/([^/.]+)\/?$/);
  return !m || KNOWN.has(decodeURIComponent(m[1]));
}
