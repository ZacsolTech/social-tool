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
    <div className="mx-auto max-w-2xl px-4 pt-14 sm:px-6 sm:pt-20">
      <SeoSchema id="blog" />
      <h1 className="text-4xl font-medium tracking-[-0.03em]">Blog</h1>
      <p className="mt-3 text-muted">{FIXED.blog.description}</p>
      {posts.length === 0 ? (
        <p className="mt-10 text-sm text-subtle">No posts yet.</p>
      ) : (
        <ul className="mt-10 divide-y divide-line border-y border-line">
          {posts.map((p) => (
            <li key={p.id} className="py-6">
              <Link href={`/blog/${p.slug}`} className="group block">
                <h2 className="text-lg font-medium transition-colors group-hover:text-accent-ink">{p.title}</h2>
                {p.excerpt && <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{p.excerpt}</p>}
                <p className="mt-2 text-xs text-subtle">{formatDate(p.published_at)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
