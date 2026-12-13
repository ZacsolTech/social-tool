/**
 * The site's own small database (SQLite, built into Node): the SEO fields ZACBOS sets on pages, its redirects and
 * the blog posts it publishes. Everything else on the site is code.
 *
 * File: ZACBOS_DB_PATH, default `<web>/.data/zacbos.db`. In production put it on a persistent disk (a Railway
 * Volume mounted at /app/.data), or every deploy starts with an empty database.
 *
 * Readers never create the file: while it doesn't exist (e.g. during `next build`) they return "nothing saved".
 * Uncached on purpose: the API and the proxy need fresh rows. Pages read through seoData.ts, which caches.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Cache tag of everything pages read from this database. */
export const ZACBOS_TAG = "zacbos";

// A runtime file, not part of the build: the ignore comments stop the bundler tracing the project folder.
const DB_PATH = process.env.ZACBOS_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "zacbos.db");

/** Applied in order, once each; PRAGMA user_version counts how many ran. Only ever append. */
const MIGRATIONS: string[] = [
  // 1: SEO fields per page, redirects, blog posts and their cover images.
  `
  CREATE TABLE seo (
    page_id          TEXT PRIMARY KEY,
    meta_title       TEXT,
    meta_description TEXT,
    canonical        TEXT,
    noindex          INTEGER NOT NULL DEFAULT 0,
    schema           TEXT,                       -- JSON array of JSON-LD objects
    updated_at       TEXT NOT NULL
  );
  CREATE TABLE redirects (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source      TEXT NOT NULL UNIQUE,            -- a path: "/old-page"
    target      TEXT NOT NULL,                   -- a path or a full URL
    status_code INTEGER NOT NULL DEFAULT 301,
    created_at  TEXT NOT NULL
  );
  CREATE TABLE posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    slug         TEXT NOT NULL UNIQUE,
    title        TEXT NOT NULL,
    html         TEXT NOT NULL,                  -- sanitized on save
    excerpt      TEXT NOT NULL DEFAULT '',
    tags         TEXT NOT NULL DEFAULT '[]',     -- JSON array of strings
    category     TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL CHECK (status IN ('draft', 'published')),
    published_at TEXT,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
  );
  CREATE INDEX posts_status ON posts (status, id);
  CREATE TABLE post_images (
    post_id    INTEGER PRIMARY KEY REFERENCES posts (id) ON DELETE CASCADE,
    filename   TEXT NOT NULL DEFAULT '',
    mime_type  TEXT NOT NULL,
    alt        TEXT NOT NULL DEFAULT '',
    data       BLOB NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
];

let db: DatabaseSync | null = null;

function migrate(d: DatabaseSync) {
  const done = Number((d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  for (let v = done; v < MIGRATIONS.length; v++) {
    d.exec("BEGIN IMMEDIATE");
    try {
      // Another process may have migrated meanwhile.
      const now = Number((d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
      if (now <= v) {
        d.exec(MIGRATIONS[v]);
        d.exec(`PRAGMA user_version = ${v + 1}`);
      }
      d.exec("COMMIT");
    } catch (error) {
      d.exec("ROLLBACK");
      throw error;
    }
  }
}

/** The open database, or null when it doesn't exist yet and `create` is false. */
function open(create: boolean): DatabaseSync | null {
  if (db) return db;
  if (!create && !fs.existsSync(/*turbopackIgnore: true*/ DB_PATH)) return null;
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(DB_PATH), { recursive: true });
  const d = new DatabaseSync(DB_PATH);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  migrate(d);
  db = d;
  return d;
}

const forWrite = () => open(true)!;
const now = () => new Date().toISOString();

/** Runs `fn` as one transaction: all of its writes are saved, or none. */
export function inTransaction<T>(fn: () => T): T {
  const d = forWrite();
  d.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    d.exec("COMMIT");
    return result;
  } catch (error) {
    d.exec("ROLLBACK");
    throw error;
  }
}

/* ------------------------------------------------------------------ SEO fields */

export type SeoRow = {
  meta_title: string | null;
  meta_description: string | null;
  canonical: string | null;
  noindex: boolean;
  schema: object[];
  updated_at: string;
};

type RawSeo = Omit<SeoRow, "noindex" | "schema"> & { page_id: string; noindex: number; schema: string | null };

function parseSchema(text: string | null): object[] {
  if (!text) return [];
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
  } catch {
    return [];
  }
}

const toSeo = (r: RawSeo): SeoRow => ({
  meta_title: r.meta_title,
  meta_description: r.meta_description,
  canonical: r.canonical,
  noindex: r.noindex === 1,
  schema: parseSchema(r.schema),
  updated_at: r.updated_at,
});

export function seoGet(pageId: string): SeoRow | null {
  const r = open(false)?.prepare("SELECT * FROM seo WHERE page_id = ?").get(pageId) as RawSeo | undefined;
  return r ? toSeo(r) : null;
}

export function seoAll(): Map<string, SeoRow> {
  const rows = (open(false)?.prepare("SELECT * FROM seo").all() ?? []) as RawSeo[];
  return new Map(rows.map((r) => [r.page_id, toSeo(r)]));
}

export type SeoPatch = Partial<Pick<SeoRow, "meta_title" | "meta_description" | "canonical" | "noindex" | "schema">>;

/** Sets only the keys present in `patch`; the others keep their saved value. */
export function seoSave(pageId: string, patch: SeoPatch) {
  const d = forWrite();
  const cur = seoGet(pageId);
  const next = {
    meta_title: "meta_title" in patch ? patch.meta_title ?? null : cur?.meta_title ?? null,
    meta_description: "meta_description" in patch ? patch.meta_description ?? null : cur?.meta_description ?? null,
    canonical: "canonical" in patch ? patch.canonical ?? null : cur?.canonical ?? null,
    noindex: "noindex" in patch ? !!patch.noindex : cur?.noindex ?? false,
    schema: "schema" in patch ? patch.schema ?? [] : cur?.schema ?? [],
  };
  d.prepare(
    `INSERT INTO seo (page_id, meta_title, meta_description, canonical, noindex, schema, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (page_id) DO UPDATE SET meta_title = excluded.meta_title, meta_description = excluded.meta_description,
       canonical = excluded.canonical, noindex = excluded.noindex, schema = excluded.schema, updated_at = excluded.updated_at`,
  ).run(pageId, next.meta_title, next.meta_description, next.canonical, next.noindex ? 1 : 0, next.schema.length ? JSON.stringify(next.schema) : null, now());
}

/* ------------------------------------------------------------------ redirects */

export type RedirectRow = { id: number; source: string; target: string; status_code: number };

export function redirectsAll(): RedirectRow[] {
  return (open(false)?.prepare("SELECT id, source, target, status_code FROM redirects ORDER BY id").all() ?? []) as RedirectRow[];
}

/** Creates the redirect, or returns the existing one for the same source unchanged. */
export function redirectCreate(source: string, target: string, statusCode: number): RedirectRow {
  const d = forWrite();
  d.prepare("INSERT INTO redirects (source, target, status_code, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (source) DO NOTHING").run(source, target, statusCode, now());
  return d.prepare("SELECT id, source, target, status_code FROM redirects WHERE source = ?").get(source) as RedirectRow;
}

export function redirectDelete(id: number): boolean {
  const d = open(false);
  return !!d && Number(d.prepare("DELETE FROM redirects WHERE id = ?").run(id).changes) > 0;
}

/* ------------------------------------------------------------------ blog posts */

export type PostRow = {
  id: number;
  slug: string;
  title: string;
  html: string;
  excerpt: string;
  tags: string[];
  category: string;
  author: string;
  status: "draft" | "published";
  published_at: string | null;
  created_at: string;
  updated_at: string;
  image: { alt: string; mime_type: string; updated_at: string } | null;
};

type RawPost = Omit<PostRow, "tags" | "image"> & { tags: string; img_alt: string | null; img_mime: string | null; img_updated: string | null };

const POST_SELECT = `SELECT p.*, i.alt AS img_alt, i.mime_type AS img_mime, i.updated_at AS img_updated
  FROM posts p LEFT JOIN post_images i ON i.post_id = p.id`;

function toPost(r: RawPost): PostRow {
  const { img_alt, img_mime, img_updated, tags, ...rest } = r;
  let list: string[] = [];
  try {
    const v = JSON.parse(tags);
    if (Array.isArray(v)) list = v.map(String);
  } catch {}
  return { ...rest, tags: list, image: img_mime ? { alt: img_alt ?? "", mime_type: img_mime, updated_at: img_updated ?? rest.updated_at } : null };
}

export function postById(id: number): PostRow | null {
  const r = open(false)?.prepare(`${POST_SELECT} WHERE p.id = ?`).get(id) as RawPost | undefined;
  return r ? toPost(r) : null;
}

export function postBySlug(slug: string): PostRow | null {
  const r = open(false)?.prepare(`${POST_SELECT} WHERE p.slug = ?`).get(slug) as RawPost | undefined;
  return r ? toPost(r) : null;
}

/** Published posts, oldest first. */
export function postsPublished(): PostRow[] {
  return ((open(false)?.prepare(`${POST_SELECT} WHERE p.status = 'published' ORDER BY p.id`).all() ?? []) as RawPost[]).map(toPost);
}

export type PostInput = {
  slug: string;
  title: string;
  html: string;
  excerpt: string;
  tags: string[];
  category: string;
  author: string;
  status: "draft" | "published";
  published_at: string | null;
};

/** Inserts the post, or updates the one with `id`. Returns its id. */
export function postSave(id: number | null, p: PostInput): number {
  const d = forWrite();
  const t = now();
  const args = [p.slug, p.title, p.html, p.excerpt, JSON.stringify(p.tags), p.category, p.author, p.status, p.published_at] as const;
  if (id != null) {
    d.prepare(
      `UPDATE posts SET slug = ?, title = ?, html = ?, excerpt = ?, tags = ?, category = ?, author = ?, status = ?, published_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(...args, t, id);
    return id;
  }
  const res = d.prepare(
    `INSERT INTO posts (slug, title, html, excerpt, tags, category, author, status, published_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(...args, t, t);
  return Number(res.lastInsertRowid);
}

/** Only the body (used to change the alt text of images inside it). */
export function postSetHtml(id: number, html: string) {
  forWrite().prepare("UPDATE posts SET html = ?, updated_at = ? WHERE id = ?").run(html, now(), id);
}

export function postImageSave(postId: number, img: { filename: string; mime_type: string; alt: string; data: Uint8Array }) {
  forWrite()
    .prepare(
      `INSERT INTO post_images (post_id, filename, mime_type, alt, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (post_id) DO UPDATE SET filename = excluded.filename, mime_type = excluded.mime_type, alt = excluded.alt,
         data = excluded.data, updated_at = excluded.updated_at`,
    )
    .run(postId, img.filename, img.mime_type, img.alt, img.data, now());
}

export function postImageSetAlt(postId: number, alt: string) {
  forWrite().prepare("UPDATE post_images SET alt = ? WHERE post_id = ?").run(alt, postId);
}

export function postImageData(postId: number): { mime_type: string; data: Uint8Array } | null {
  return (open(false)?.prepare("SELECT mime_type, data FROM post_images WHERE post_id = ?").get(postId) as { mime_type: string; data: Uint8Array } | undefined) ?? null;
}
