import type { MetadataRoute } from "next";
import { SITE_PAGES } from "@/lib/pages";
import { getNoindexIds, getPublishedPosts } from "@/lib/seoData";
import { SITE } from "@/lib/site";

// Page dates live in src/lib/pages.ts. Blog posts come from the ZACBOS database; pages set to noindex in ZACBOS are left out.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [noindex, posts] = await Promise.all([getNoindexIds(), getPublishedPosts()]);
  const hidden = new Set(noindex);
  if (!posts.length) hidden.add("blog"); // an empty blog isn't worth crawling

  return [
    ...SITE_PAGES.filter((p) => !hidden.has(p.id)).map((p) => ({
      url: p.path === "/" ? SITE.url : `${SITE.url}${p.path}`,
      lastModified: new Date(p.updated),
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
    ...posts
      .filter((p) => !hidden.has(`post-${p.id}`))
      .map((p) => ({ url: `${SITE.url}/blog/${p.slug}`, lastModified: new Date(p.updated_at), changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
