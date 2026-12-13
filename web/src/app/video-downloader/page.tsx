import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { SeoSchema } from "@/components/SeoSchema";
import { Comparison, FaqSection, Features, Hero, HowItWorks, PlatformStrip, ToolsShowcase, faqJsonLd } from "@/components/sections";
import { DOWNLOADER_FAQS } from "@/lib/content";
import { FIXED } from "@/lib/pages";
import { pageMeta } from "@/lib/seo";
import { withSeo } from "@/lib/seoData";
import { SITE } from "@/lib/site";

const { title: TITLE, description: DESCRIPTION } = FIXED.downloader;

export async function generateMetadata(): Promise<Metadata> {
  return withSeo("video-downloader", pageMeta({ title: TITLE, description: DESCRIPTION, path: "/video-downloader" }));
}

export default function Page() {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: `${SITE.name} Video Downloader`,
          url: `${SITE.url}/video-downloader`,
          applicationCategory: "MultimediaApplication",
          operatingSystem: "Any",
          description: DESCRIPTION,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <JsonLd data={faqJsonLd(DOWNLOADER_FAQS)} />
      <SeoSchema id="video-downloader" />

      <Hero
        title="Download any social video, without the junk"
        subtitle="Paste a YouTube, TikTok, Instagram, Facebook or X link. Get HD MP4 with no watermark, or MP3, in seconds."
        crumbs={[{ href: "/video-downloader", label: "Video Downloader" }]}
      />
      <PlatformStrip />
      <HowItWorks />
      <Features />
      <Comparison />
      <ToolsShowcase exclude="download" eyebrow="Do more with it" title="Turn the video into ready-to-post Shorts" />
      <FaqSection faqs={DOWNLOADER_FAQS} title="Video downloader FAQ" />
    </>
  );
}
