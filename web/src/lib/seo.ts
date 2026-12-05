import type { Metadata } from "next";
import { SITE } from "./site";

/**
 * Full metadata for one page. Next.js merges metadata shallowly: a page that sets `openGraph` replaces the
 * layout's whole `openGraph` (siteName, type and locale were lost), and a page that doesn't set `twitter`
 * inherits the home page's X card title. So every page builds all three from the same title/description here.
 *
 * `title` is the full <title> text without the brand; ` | Klyprima` is added unless `brand: false`.
 */
export function pageMeta({
  title,
  description,
  path,
  brand = true,
  keywords,
}: {
  title: string;
  description: string;
  path: string;
  brand?: boolean;
  keywords?: string[];
}): Metadata {
  const full = brand ? `${title} | ${SITE.name}` : title;
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: path },
    ...(keywords?.length ? { keywords } : {}),
    openGraph: {
      type: "website",
      siteName: SITE.name,
      locale: "en_US",
      url: path,
      title,
      description,
    },
    twitter: { card: "summary_large_image", title, description },
  };
}
