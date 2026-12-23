import type { MetadataRoute } from "next";
import { SITE_PAGES } from "@/lib/pages";
import { getNoindexIds } from "@/lib/seoData";
import { SITE } from "@/lib/site";

// Page dates live in src/lib/pages.ts; pages set to noindex in ZACBOS are left out.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const hidden = new Set(await getNoindexIds());

  return [
    ...SITE_PAGES.filter((p) => !hidden.has(p.id)).map((p) => ({
      url: p.path === "/" ? SITE.url : `${SITE.url}${p.path}`,
      lastModified: new Date(p.updated),
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
  ];
}
