/**
 * The site's own small database (SQLite, built into Node): the SEO fields ZACBOS sets on pages and its redirects.
 * Everything else on the site is code.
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
  // 1: SEO fields per page and redirects. (It used to create the blog's tables too; 2 removes them.)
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
  `,
  // 2: the blog is gone: its posts, their cover images and their SEO fields.
  `
  DROP TABLE IF EXISTS post_images;
  DROP TABLE IF EXISTS posts;
  DELETE FROM seo WHERE page_id LIKE 'post-%' OR page_id = 'blog';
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
