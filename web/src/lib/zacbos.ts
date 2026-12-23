/* =============================================================================
 *  ZACBOS CONNECTOR — Next.js (App Router)
 *  Protocol: zacbos-simple/1
 * =============================================================================
 *  WHAT THIS FILE DOES
 *    Lets ZACBOS (an SEO platform) read this website's pages and apply the SEO
 *    fixes the site owner approved in ZACBOS: SEO titles, meta descriptions,
 *    canonical URLs, noindex, structured data (JSON-LD) and redirects. It also
 *    serves /sitemap.xml and /robots.txt and applies redirects. It can never
 *    change page content, prices or users. (The site has no blog, so it takes
 *    no posts.)
 *
 *  HOW IT IS WIRED IN THIS PROJECT (Klyprima)
 *    - Endpoint:   src/app/api/zacbos/route.ts  (POST /api/zacbos)
 *    - Redirects:  src/proxy.ts (Next 16 renamed middleware.ts to proxy.ts; it always runs on Node.js)
 *    - Storage:    src/lib/seoDb.ts, a SQLite file (ZACBOS_DB_PATH, default web/.data/zacbos.db) with
 *                  migrations: tables seo, redirects.
 *    - Pages:      the site's pages come from src/lib/pages.ts (code, not a CMS). Page ids are "home" or the
 *                  page's path ("about", "tiktok-downloader").
 *    - Rendering:  every page's generateMetadata() goes through withSeo() (src/lib/seoData.ts) and renders
 *                  <SeoSchema>.
 *    - Sitemap / robots: the project keeps its own src/app/sitemap.ts and robots.ts (the sitemap leaves out
 *                  noindex pages), so zacbosSitemap / zacbosRobots below are not routed.
 *    - Key:        the environment variable ZACBOS_CONNECTION_KEY.
 * ========================================================================== */
import crypto from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { SITE_PAGES, sitePageById, type SitePage } from "./pages";
import { redirectCreate, redirectDelete, redirectsAll, seoAll, seoGet, seoSave, type SeoPatch, type SeoRow, ZACBOS_TAG } from "./seoDb";
import { SITE } from "./site";

const KEY = process.env.ZACBOS_CONNECTION_KEY ?? "";
const ALLOWED_FIELDS = ["meta_title", "meta_description", "canonical", "noindex", "schema"];
const CAPABILITIES = [...ALLOWED_FIELDS, "redirect"];

class NotConnected extends Error {}
/** Input ZACBOS sent that can't be saved: answered with 400 and the message. */
class BadRequest extends Error {}
/** update_page for an id that isn't a page: answered like get_page, 404 "Page not found". */
class PageNotFound extends Error {}

function keyIsValid(header: string | null): boolean {
  const expected = Buffer.from(`Bearer ${KEY}`);
  const given = Buffer.from(header ?? "");
  return KEY !== "" && given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

const origin = (req: NextRequest) => `https://${req.headers.get("host")}`;

export async function zacbosApi(req: NextRequest) {
  if (!keyIsValid(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Invalid ZACBOS key" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.action) {
      case "ping":
        return NextResponse.json({ ok: true, site_url: origin(req), site_name: SITE.name, capabilities: CAPABILITIES });
      case "list_pages": {
        const { pages, nextCursor } = await listPages(body.cursor ?? null, Number(body.limit) || 100);
        return NextResponse.json({ pages, next_cursor: nextCursor });
      }
      case "get_page": {
        const page = await getPage(String(body.id));
        return page ? NextResponse.json({ page }) : NextResponse.json({ error: "Page not found" }, { status: 404 });
      }
      case "update_page": {
        const fields = Object.fromEntries(Object.entries(body.fields ?? {}).filter(([k]) => ALLOWED_FIELDS.includes(k)));
        await saveSeo(String(body.id), fields);
        return NextResponse.json({ page: await getPage(String(body.id)) });
      }
      case "list_redirects":
        return NextResponse.json({ redirects: await listRedirects() });
      case "create_redirect":
        return NextResponse.json({ redirect: await saveRedirect(String(body.source), String(body.target), Number(body.status_code) || 301) });
      case "delete_redirect":
        return (await deleteRedirect(String(body.id)))
          ? NextResponse.json({ deleted: true })
          : NextResponse.json({ error: "Redirect not found" }, { status: 404 });
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof NotConnected) return NextResponse.json({ error: error.message }, { status: 422 });
    if (error instanceof BadRequest) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof PageNotFound) return NextResponse.json({ error: "Page not found" }, { status: 404 });
    throw error;
  }
}

export async function zacbosSitemap() {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
  let cursor: string | null = null;
  do {
    const { pages, nextCursor }: { pages: Page[]; nextCursor: string | null } = await listPages(cursor, 500);
    for (const page of pages) {
      if (page.noindex) continue;
      xml += `<url><loc>${esc(page.url)}</loc>${page.updated_at ? `<lastmod>${esc(page.updated_at)}</lastmod>` : ""}</url>`;
    }
    cursor = nextCursor;
  } while (cursor);
  return new NextResponse(xml + "</urlset>", { headers: { "Content-Type": "application/xml" } });
}

export async function zacbosRobots(req: NextRequest) {
  return new NextResponse(`User-agent: *\nAllow: /\nSitemap: ${origin(req)}/sitemap.xml\n`, {
    headers: { "Content-Type": "text/plain" },
  });
}

/** A redirect response when ZACBOS created one for this path, else null. Call from middleware. */
export async function zacbosRedirect(req: NextRequest): Promise<NextResponse | null> {
  const path = req.nextUrl.pathname.replace(/\/$/, "");
  if (req.method !== "GET" || !path) return null;
  try {
    const hit = (await listRedirects()).find((r) => r.source.replace(/\/$/, "") === path);
    return hit ? NextResponse.redirect(new URL(hit.target, req.url), Number(hit.status_code) || 301) : null;
  } catch (error) {
    if (error instanceof NotConnected) return null;
    throw error;
  }
}

/* =============================================================================
 *  Connected to this project's storage (src/lib/pages.ts + src/lib/seoDb.ts).
 *  Only id and url are required on a page. Return published pages only.
 * ========================================================================== */
export type Page = {
  id: string;
  url: string;
  type?: string;
  title?: string;
  excerpt?: string;
  updated_at?: string;
  meta_title?: string;
  meta_description?: string;
  canonical?: string;
  noindex?: boolean;
  schema?: object[];
  images?: { id: string; src: string; alt: string }[];
};
export type Redirect = { id: string; source: string; target: string; status_code: number };

const pageUrl = (path: string) => (path === "/" ? SITE.url : `${SITE.url}${path}`);

function seoFields(seo: SeoRow | null | undefined) {
  return {
    meta_title: seo?.meta_title ?? "",
    meta_description: seo?.meta_description ?? "",
    canonical: seo?.canonical ?? "",
    noindex: seo?.noindex ?? false,
    schema: seo?.schema ?? [],
  };
}

function sitePageToPage(p: SitePage, seo: SeoRow | null | undefined): Page {
  return {
    id: p.id,
    url: pageUrl(p.path),
    type: p.type,
    title: p.title,
    excerpt: p.description,
    updated_at: p.updated,
    ...seoFields(seo),
    images: [], // the pages have no content images (their pictures are icons and generated share cards)
  };
}

/** Published pages after `cursor` (null = from the start), oldest first. */
async function listPages(cursor: string | null, limit: number): Promise<{ pages: Page[]; nextCursor: string | null }> {
  const seo = seoAll();
  const all = SITE_PAGES.map((p) => sitePageToPage(p, seo.get(p.id)));

  let start = 0;
  if (cursor) {
    const at = all.findIndex((p) => p.id === cursor);
    start = at >= 0 ? at + 1 : all.length;
  }
  const take = Math.min(Math.max(Math.floor(limit), 1), 500);
  const pages = all.slice(start, start + take);
  return { pages, nextCursor: start + take < all.length ? pages[pages.length - 1].id : null };
}

/** One page by id, or null. */
async function getPage(id: string): Promise<Page | null> {
  const page = sitePageById(id);
  return page ? sitePageToPage(page, seoGet(id)) : null;
}

const optionalText = (v: unknown) => {
  const s = v == null ? "" : String(v).trim();
  return s === "" ? null : s;
};

function toBool(v: unknown): boolean {
  if (typeof v === "string") return ["true", "1", "yes"].includes(v.trim().toLowerCase());
  return !!v;
}

function toSchema(v: unknown): object[] {
  if (v == null || v === "") return [];
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      throw new BadRequest("schema must be a JSON array of objects");
    }
  }
  const list = Array.isArray(v) ? v : [v];
  if (!list.every((x) => x && typeof x === "object" && !Array.isArray(x))) throw new BadRequest("schema must be a JSON array of objects");
  return list as object[];
}

function toCanonical(v: unknown): string | null {
  const s = optionalText(v);
  if (s && !s.startsWith("/") && !/^https?:\/\//i.test(s)) throw new BadRequest("canonical must be a full http(s) URL or a path starting with /");
  return s;
}

/** Only the keys present in `fields`, cleaned. */
function toSeoPatch(fields: Record<string, unknown>): SeoPatch {
  const patch: SeoPatch = {};
  if ("meta_title" in fields) patch.meta_title = optionalText(fields.meta_title);
  if ("meta_description" in fields) patch.meta_description = optionalText(fields.meta_description);
  if ("canonical" in fields) patch.canonical = toCanonical(fields.canonical);
  if ("noindex" in fields) patch.noindex = toBool(fields.noindex);
  if ("schema" in fields) patch.schema = toSchema(fields.schema);
  return patch;
}

/** Pages re-read the database on their next visit. */
const refreshPages = () => revalidateTag(ZACBOS_TAG, { expire: 0 });

/** Save only the keys present in `fields` (schema is an array: store as JSON). */
async function saveSeo(id: string, fields: Record<string, unknown>): Promise<void> {
  if (!sitePageById(id)) throw new PageNotFound();
  const patch = toSeoPatch(fields);
  if (Object.keys(patch).length) seoSave(id, patch);
  refreshPages();
}

/** All redirects. */
async function listRedirects(): Promise<Redirect[]> {
  return redirectsAll().map((r) => ({ ...r, id: String(r.id) }));
}

/** "/old-page" from "old-page/", "https://this-site/old-page?x=1" etc. */
function toSourcePath(source: string): string {
  let s = source.trim();
  if (/^https?:\/\//i.test(s)) s = new URL(s).pathname;
  s = s.split(/[?#]/)[0];
  if (!s.startsWith("/")) s = `/${s}`;
  return s.length > 1 ? s.replace(/\/+$/, "") : s;
}

/** Create a redirect (or return the existing one for the same source) and return it. */
async function saveRedirect(source: string, target: string, statusCode: number): Promise<Redirect> {
  const from = toSourcePath(source);
  const to = target.trim();
  if (from === "/") throw new BadRequest("The home page can't be redirected");
  if (/^\/(api|_next)(\/|$)/.test(from)) throw new BadRequest("Paths under /api and /_next can't be redirected");
  if (!to || (!to.startsWith("/") && !/^https?:\/\//i.test(to))) throw new BadRequest("target must be a path starting with / or a full http(s) URL");
  if (to.replace(/\/+$/, "") === from) throw new BadRequest("A redirect can't point to itself");
  const code = [301, 302, 307, 308].includes(statusCode) ? statusCode : 301;
  const r = redirectCreate(from, to, code);
  return { ...r, id: String(r.id) };
}

/** Delete a redirect. Return false if it does not exist. */
async function deleteRedirect(id: string): Promise<boolean> {
  const n = Number(id);
  return Number.isInteger(n) && redirectDelete(n);
}
