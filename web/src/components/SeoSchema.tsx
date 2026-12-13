import { JsonLd } from "./JsonLd";
import { getSeo } from "@/lib/seoData";

/** The structured data (JSON-LD) blocks saved for this page in ZACBOS, added to the page's own. */
export async function SeoSchema({ id }: { id: string }) {
  const seo = await getSeo(id);
  return seo?.schema.map((block, i) => <JsonLd key={i} data={block as Record<string, unknown>} />) ?? null;
}
