/**
 * What pages read from the ZACBOS database, cached ('use cache') so pages stay prerendered.
 * The connector expires the "zacbos" tag on every save, so a change shows on the next visit; the short cache
 * life also refreshes pages soon after a deploy (the build itself runs without the database).
 */
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { ZACBOS_TAG, postBySlug, postsPublished, seoAll, seoGet, type PostRow, type SeoRow } from "./seoDb";

/** A broken or missing database must never break a page: it just means "no overrides". */
function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch (error) {
    console.error("[zacbos] database read failed:", error);
    return fallback;
  }
}

export async function getSeo(pageId: string): Promise<SeoRow | null> {
  "use cache";
  cacheTag(ZACBOS_TAG);
  cacheLife("minutes");
  return safely(() => seoGet(pageId), null);
}

/** page id -> noindex, for the sitemap. */
export async function getNoindexIds(): Promise<string[]> {
  "use cache";
  cacheTag(ZACBOS_TAG);
  cacheLife("minutes");
  return safely(() => [...seoAll()].filter(([, s]) => s.noindex).map(([id]) => id), []);
}

/** Published posts, newest first. */
export async function getPublishedPosts(): Promise<PostRow[]> {
  "use cache";
  cacheTag(ZACBOS_TAG);
  cacheLife("minutes");
  return safely(() => postsPublished().reverse(), []);
}

/** A published post, or null (drafts are never shown). */
export async function getPublishedPost(slug: string): Promise<PostRow | null> {
  "use cache";
  cacheTag(ZACBOS_TAG);
  cacheLife("minutes");
  return safely(() => {
    const p = postBySlug(slug);
    return p?.status === "published" ? p : null;
  }, null);
}

/**
 * The page's metadata with the SEO fields saved in ZACBOS on top: meta_title (the whole <title>), meta_description,
 * canonical and noindex. Every page's generateMetadata() returns this.
 */
export async function withSeo(pageId: string, base: Metadata): Promise<Metadata> {
  const seo = await getSeo(pageId);
  if (!seo) return base;
  const title = seo.meta_title || undefined;
  const description = seo.meta_description || undefined;
  const canonical = seo.canonical || undefined;
  return {
    ...base,
    ...(title && { title: { absolute: title } }),
    ...(description && { description }),
    ...(canonical && { alternates: { ...base.alternates, canonical } }),
    ...(seo.noindex && { robots: { index: false, follow: true } }),
    openGraph: { ...base.openGraph, ...(title && { title }), ...(description && { description }), ...(canonical && { url: canonical }) },
    twitter: { ...base.twitter, ...(title && { title }), ...(description && { description }) },
  };
}
