import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CaptionLanding } from "@/components/captions/CaptionLanding";
import { ClipLanding } from "@/components/clips/ClipLanding";
import { CompressLanding } from "@/components/compress/CompressLanding";
import { JsonLd } from "@/components/JsonLd";
import { SeoSchema } from "@/components/SeoSchema";
import { ToolLanding } from "@/components/reframe/ToolLanding";
import { SplitLanding } from "@/components/split/SplitLanding";
import { FaqSection, Features, Hero, HowItWorks, PlatformStrip, Tips, ToolsShowcase, faqJsonLd } from "@/components/sections";
import { captionPageBySlug } from "@/lib/captionTools";
import { clipPageBySlug } from "@/lib/clipTools";
import { compressPageBySlug } from "@/lib/compressTools";
import { CONTENT } from "@/lib/content";
import { bySlug } from "@/lib/platforms";
import { SLUGS } from "@/lib/routes";
import { pageMeta } from "@/lib/seo";
import { withSeo } from "@/lib/seoData";
import { SITE } from "@/lib/site";
import { splitPageBySlug } from "@/lib/splitTools";
import { toolBySlug } from "@/lib/tools";

export function generateStaticParams() {
  return SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const tool = toolBySlug(slug) ?? captionPageBySlug(slug) ?? clipPageBySlug(slug) ?? compressPageBySlug(slug) ?? splitPageBySlug(slug);
  if (tool) return withSeo(tool.slug, pageMeta({ title: tool.title, description: tool.description, path: `/${tool.slug}` }));
  const p = bySlug(slug);
  if (!p) notFound();
  const c = CONTENT[p.id];
  return withSeo(p.slug, pageMeta({ title: c.title, description: c.description, path: `/${p.slug}` }));
}

/** Every slug is prerendered (generateStaticParams). Reading `params` inside a Suspense boundary keeps
 * client navigations between these pages instant: the shell shows at once, the page streams in. */
export default function SlugPage({ params }: PageProps<"/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-[80vh]" aria-busy="true" />}>
      <SlugSchema params={params} />
      <SlugContent params={params} />
    </Suspense>
  );
}

/** Structured data saved for this page in ZACBOS (the page id is its slug). */
async function SlugSchema({ params }: { params: PageProps<"/[slug]">["params"] }) {
  return <SeoSchema id={(await params).slug} />;
}

async function SlugContent({ params }: { params: PageProps<"/[slug]">["params"] }) {
  const { slug } = await params;
  const tool = toolBySlug(slug);
  if (tool) return <ToolLanding page={tool} />;
  const captions = captionPageBySlug(slug);
  if (captions) return <CaptionLanding page={captions} />;
  const clips = clipPageBySlug(slug);
  if (clips) return <ClipLanding page={clips} />;
  const compress = compressPageBySlug(slug);
  if (compress) return <CompressLanding page={compress} />;
  const split = splitPageBySlug(slug);
  if (split) return <SplitLanding page={split} />;

  const p = bySlug(slug);
  if (!p) notFound();
  const c = CONTENT[p.id];

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: `${SITE.name} ${p.name} Downloader`,
          url: `${SITE.url}/${p.slug}`,
          applicationCategory: "MultimediaApplication",
          operatingSystem: "Any",
          description: c.description,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "HowTo",
          name: `How to download ${p.noun}`,
          step: c.howTo.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
        }}
      />
      <JsonLd data={faqJsonLd(c.faqs)} />

      <Hero title={c.h1} subtitle={c.intro} platformHint={p.id} crumbs={[{ href: `/${p.slug}`, label: `${p.short} downloader` }]} />
      <PlatformStrip current={p.id} />
      <HowItWorks steps={c.howTo} platformName={p.short} />
      <Tips tips={c.tips} />
      <Features />
      <ToolsShowcase exclude="download" eyebrow="Do more with it" title={`Turn ${p.short} videos into ready-to-post Shorts`} />
      <FaqSection faqs={c.faqs} title={`${p.short} downloader FAQ`} />
    </>
  );
}
