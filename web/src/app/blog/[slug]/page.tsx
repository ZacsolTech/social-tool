import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JsonLd } from "@/components/JsonLd";
import { SeoSchema } from "@/components/SeoSchema";
import { pageMeta } from "@/lib/seo";
import { getPublishedPost, getPublishedPosts, withSeo } from "@/lib/seoData";
import { SITE } from "@/lib/site";

// Posts are published from ZACBOS while the site runs; Cache Components needs at least one param at build time.
const PLACEHOLDER = "__placeholder__";

export async function generateStaticParams() {
  const posts = await getPublishedPosts();
  return posts.length ? posts.map((p) => ({ slug: p.slug })) : [{ slug: PLACEHOLDER }];
}

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();
  const base = pageMeta({ title: post.title, description: post.excerpt || post.title, path: `/blog/${post.slug}` });
  const cover = post.image ? `/blog/media/${post.id}?v=${encodeURIComponent(post.image.updated_at)}` : null;
  return withSeo(`post-${post.id}`, {
    ...base,
    openGraph: {
      ...base.openGraph,
      type: "article",
      ...(post.published_at && { publishedTime: post.published_at }),
      modifiedTime: post.updated_at,
      ...(post.author && { authors: [post.author] }),
      ...(post.tags.length && { tags: post.tags }),
      ...(cover && { images: [{ url: cover, alt: post.image!.alt }] }),
    },
  });
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

export default function BlogPostPage({ params }: PageProps<"/blog/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-[80vh]" aria-busy="true" />}>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: { params: PageProps<"/blog/[slug]">["params"] }) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();
  const url = `${SITE.url}/blog/${post.slug}`;
  const cover = post.image ? `/blog/media/${post.id}?v=${encodeURIComponent(post.image.updated_at)}` : null;

  return (
    <article className="mx-auto max-w-2xl px-4 pt-14 sm:px-6 sm:pt-20">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: post.title,
          description: post.excerpt || undefined,
          url,
          mainEntityOfPage: url,
          datePublished: post.published_at ?? undefined,
          dateModified: post.updated_at,
          ...(post.author && { author: { "@type": "Person", name: post.author } }),
          publisher: { "@type": "Organization", name: SITE.name, logo: `${SITE.url}/pwa-icon/512` },
          ...(cover && { image: `${SITE.url}${cover}` }),
          ...(post.tags.length && { keywords: post.tags.join(", ") }),
        }}
      />
      <SeoSchema id={`post-${post.id}`} />

      <nav aria-label="Breadcrumb" className="text-sm text-subtle">
        <Link href="/blog" className="transition-colors hover:text-fg">
          Blog
        </Link>
        {post.category && <span> / {post.category}</span>}
      </nav>
      <h1 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">{post.title}</h1>
      <p className="mt-3 text-sm text-subtle">
        {[post.author, post.published_at && formatDate(post.published_at)].filter(Boolean).join(" · ")}
      </p>
      {cover && (
        // Served from the database by /blog/media/[id]; its alt text is set in ZACBOS.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt={post.image!.alt} className="mt-8 w-full rounded-2xl border border-line object-cover shadow-card" />
      )}
      <div
        className="mt-8 space-y-4 text-[15px] leading-relaxed text-muted [&_a]:font-medium [&_a]:text-accent-ink [&_a]:underline-offset-2 hover:[&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-accent/40 [&_blockquote]:pl-4 [&_code]:font-mono [&_h1]:mt-10 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-fg [&_h2]:mt-10 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-fg [&_h3]:mt-8 [&_h3]:font-semibold [&_h3]:text-fg [&_img]:rounded-xl [&_li]:ml-5 [&_ol>li]:list-decimal [&_pre]:overflow-x-auto [&_strong]:font-semibold [&_strong]:text-fg [&_table]:w-full [&_td]:border [&_td]:border-line [&_td]:p-2 [&_th]:border [&_th]:border-line [&_th]:p-2 [&_ul>li]:list-disc"
        // Sanitized when it was saved (src/lib/postHtml.ts); image alt text comes from ZACBOS.
        dangerouslySetInnerHTML={{ __html: post.html }}
      />
      {post.tags.length > 0 && (
        <ul className="mt-10 flex flex-wrap gap-2">
          {post.tags.map((t) => (
            <li key={t} className="rounded-full border border-line px-3 py-1 text-xs text-muted">
              {t}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
