/** Blog post bodies: cleaned once when saved, so pages can print them as they are. */
import sanitizeHtml from "sanitize-html";

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "h1", "h2", "figure", "figcaption", "picture", "source"],
  allowedAttributes: {
    a: ["href", "title", "rel", "target"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    source: ["srcset", "type", "media"],
    "*": ["id"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https", "data"] },
  transformTags: {
    // Every image gets an alt attribute (maybe empty) so ZACBOS can set it later.
    img: (tagName, attribs) => ({ tagName, attribs: { alt: "", loading: "lazy", ...attribs } }),
  },
};

export const sanitizePostHtml = (html: string) => sanitizeHtml(html, OPTIONS);

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unescapeAttr = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// The sanitizer writes every attribute as name="value" with ", < and > escaped, so a tag never contains a raw ">".
const IMG = /<img\b[^>]*>/gi;
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"));
  return m ? unescapeAttr(m[1]) : "";
};

/** The images inside a (sanitized) body, in order: ids "img-1", "img-2", ... */
export function bodyImages(html: string): { id: string; src: string; alt: string }[] {
  return [...html.matchAll(IMG)].map((m, i) => ({ id: `img-${i + 1}`, src: attr(m[0], "src"), alt: attr(m[0], "alt") }));
}

/** The body with new alt text on the images named in `alts` (by their bodyImages id). */
export function setBodyImageAlts(html: string, alts: Map<string, string>): string {
  let i = 0;
  return html.replace(IMG, (tag) => {
    const alt = alts.get(`img-${++i}`);
    if (alt === undefined) return tag;
    const value = `alt="${escapeHtml(alt)}"`;
    return /\salt="[^"]*"/i.test(tag) ? tag.replace(/\salt="[^"]*"/i, ` ${value}`) : tag.replace(/^<img\b/i, `<img ${value}`);
  });
}

/** Plain paragraphs from Markdown, for a post sent without HTML. (Headings and lists come through as text.) */
export function markdownToBasicHtml(md: string): string {
  return md
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br />")}</p>`)
    .join("\n");
}
