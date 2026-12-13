import type { Metadata } from "next";
import { Suspense } from "react";
import { ClipWhy } from "@/components/clips/ClipLanding";
import { ClipTool } from "@/components/clips/ClipTool";
import { ShareRedirect } from "@/components/downloader/ShareRedirect";
import { JsonLd } from "@/components/JsonLd";
import { SeoSchema } from "@/components/SeoSchema";
import { ClipsDemo, ClosingCta, TrustRow } from "@/components/marketing";
import { FaqSection, StudioComparison, ToolsShowcase, faqJsonLd } from "@/components/sections";
import { TOOLS } from "@/lib/catalog";
import { HOME_FAQS } from "@/lib/content";
import { HOME_TITLE } from "@/lib/pages";
import { pageMeta } from "@/lib/seo";
import { withSeo } from "@/lib/seoData";
import { SITE } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return withSeo("home", pageMeta({ title: HOME_TITLE, description: SITE.description, path: "/", brand: false }));
}

export default function Home() {
  return (
    <>
      <Suspense>
        <ShareRedirect />
      </Suspense>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: SITE.name,
          url: SITE.url,
          description: SITE.description,
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `${SITE.name} video tools`,
          itemListElement: TOOLS.map((t, i) => ({
            "@type": "ListItem",
            position: i + 1,
            item: {
              "@type": "WebApplication",
              name: `${SITE.name} ${t.name}`,
              url: `${SITE.url}${t.href}`,
              description: t.body,
              applicationCategory: "MultimediaApplication",
              operatingSystem: "Any",
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            },
          })),
        }}
      />
      <JsonLd data={faqJsonLd(HOME_FAQS)} />
      <SeoSchema id="home" />

      <section>
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-12 sm:px-6 sm:pt-20">
          <div className="mx-auto max-w-3xl">
            <h1 className="text-balance text-4xl font-medium leading-[1.04] tracking-[-0.03em] sm:text-6xl">Long videos in, Shorts out</h1>
            <p className="mt-4 max-w-2xl text-pretty text-lg leading-relaxed text-muted">
              Drop a podcast, interview or stream, or paste a YouTube link. {SITE.name} picks the moments worth posting and turns them into
              captioned vertical clips for TikTok, Reels and Shorts.
            </p>
          </div>
          <div id="tool" className="mt-8 scroll-mt-24">
            <ClipTool />
          </div>
          <TrustRow />
        </div>
      </section>

      <ClipsDemo />
      <ClipWhy />
      <StudioComparison />
      <ToolsShowcase exclude="clips" />
      <FaqSection faqs={HOME_FAQS} />
      <ClosingCta
        href="#tool"
        label="Find my clips"
        title="Your best Shorts are already inside your video"
        body="Drop it in. A few minutes later you have scored, captioned, vertical clips ready to post."
      />
    </>
  );
}
