import { Suspense } from "react";
import { ClipWhy } from "@/components/clips/ClipLanding";
import { ClipTool } from "@/components/clips/ClipTool";
import { ShareRedirect } from "@/components/downloader/ShareRedirect";
import { JsonLd } from "@/components/JsonLd";
import { ClipsDemo, ClosingCta, TrustRow, UseCaseMarquee } from "@/components/marketing";
import {
  FaqSection,
  HowItWorks,
  StudioComparison,
  StudioFeatures,
  ToolChips,
  ToolsShowcase,
  Workflow,
  faqJsonLd,
} from "@/components/sections";
import { TOOLS } from "@/lib/catalog";
import { CLIP_PAGES } from "@/lib/clipTools";
import { HOME_FAQS } from "@/lib/content";
import { SITE } from "@/lib/site";

const clips = CLIP_PAGES[0];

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

      <section>
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-12 sm:px-6 sm:pt-20">
          <div className="mx-auto max-w-3xl">
            <h1 className="text-balance text-4xl font-medium leading-[1.04] tracking-[-0.03em] sm:text-6xl">Long videos in, Shorts out</h1>
            <p className="mt-4 max-w-2xl text-pretty text-lg leading-relaxed text-muted">
              Drop a podcast, interview or stream, or paste a YouTube link. {SITE.name} finds the best moments, scores them, keeps the speaker in
              frame and adds accurate captions, ready for TikTok, Reels and Shorts.
            </p>
          </div>
          <div id="tool" className="mt-8 scroll-mt-24">
            <ClipTool />
          </div>
          <TrustRow />
          <ToolChips />
        </div>
      </section>

      <UseCaseMarquee />
      <HowItWorks steps={clips.howTo} title="Long video to viral clips in three steps" />
      <ClipsDemo />
      <ClipWhy />
      <ToolsShowcase exclude="clips" eyebrow="More free tools" title="Everything else your Shorts need" />
      <Workflow />
      <StudioFeatures />
      <StudioComparison />
      <FaqSection faqs={HOME_FAQS} />
      <ClosingCta
        href="#tool"
        label="Find my viral clips"
        title="Your best Shorts are already inside your video"
        body="Drop it in. In a few minutes you have scored, captioned, vertical clips ready to post. Free, no sign-up."
      />
    </>
  );
}
