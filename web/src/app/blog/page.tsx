import type { Metadata } from "next";
import Link from "next/link";
import { SeoSchema } from "@/components/SeoSchema";
import { FIXED } from "@/lib/pages";
import { pageMeta } from "@/lib/seo";
import { getPublishedPosts, withSeo } from "@/lib/seoData";

export async function generateMetadata(): Promise<Metadata> {
  const meta = await withSeo("blog", pageMeta({ ...FIXED.blog, path: "/blog" }));
  // An empty blog stays out of search results until the first post is published.
  return (await getPublishedPosts()).length ? meta : { ...meta, robots: { index: false, follow: true } };
}

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "";

export default async function BlogIndex() {
  const posts = await getPublishedPosts();
  return (
    <div className="mx-auto max-w-3xl px-4 pt-12 sm:px-6 sm:pt-16">
      <SeoSchema id="blog" />
      <h1 className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">Blog</h1>
      <p className="mt-3 text-base text-muted">{FIXED.blog.description}</p>
      {posts.length === 0 ? (
        <p className="mt-10 rounded-2xl border border-line bg-elev p-6 text-sm text-subtle shadow-card">No posts yet.</p>
      ) : (
        <ul className="mt-10 space-y-4">
          {posts.map((p) => (
            <li key={p.id}>
              <Link
                href={`/blog/${p.slug}`}
                className="group block rounded-2xl border border-line bg-elev p-6 shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
              >
                <h2 className="text-lg font-semibold text-fg transition-colors group-hover:text-accent-ink">{p.title}</h2>
                {p.excerpt && <p className="mt-2 text-[15px] leading-relaxed text-muted">{p.excerpt}</p>}
                <p className="mt-3 text-xs font-medium text-subtle">{formatDate(p.published_at)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
