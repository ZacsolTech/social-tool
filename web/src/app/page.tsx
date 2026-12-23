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
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-6 sm:px-6 sm:pt-8">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-balance text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
              Long videos in, <span className="font-serif font-normal italic text-gold">Shorts</span> out
            </h1>
            <p className="mx-auto mt-2 max-w-xl text-pretty text-base leading-relaxed text-muted">
              Upload a video or paste a link. {SITE.name} finds the best moments and turns them into captioned vertical clips.
            </p>
          </div>
          <div id="tool" className="mt-5 scroll-mt-20">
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
        title="Ready to clip your video?"
        body="Drop a video above and get scored, captioned Shorts in minutes."
      />
    </>
  );
}
