import { FaqSection, FeatureList, HowItWorks, PageLinks, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { ClipPage } from "@/lib/clipTools";
import { ClipTool } from "./ClipTool";

export function ClipLanding({ page }: { page: ClipPage }) {
  return (
    <>
      <ToolJsonLd name="AI Clips" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="clips" slug={page.slug} label={page.nav} h1={page.h1} intro={page.intro}>
        <ClipTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Long video to clips in three steps" />
      <Tips tips={page.tips} />
      <ClipWhy />
      <FaqSection faqs={page.faqs} title="AI Clips FAQ" />
      <PageLinks tool="clips" current={page.slug} />
      <ToolsShowcase exclude="clips" />
    </>
  );
}

export function ClipWhy() {
  return (
    <FeatureList
      eyebrow="Features"
      title="Everything included, free"
      items={[
        { title: "Virality scoring", body: "Each clip is scored on hook, flow, value, and shareability." },
        { title: "Sentence-level cuts", body: "Clips start and end on complete sentences, never mid-word." },
        { title: "Speaker tracking", body: "Auto-reframe keeps the active speaker centered in 9:16." },
        { title: "Animated captions", body: "Word-by-word captions, keyword highlights, and hook titles." },
        { title: "40+ languages", body: "English, Urdu Nastaliq, Roman Urdu, Hindi, and Arabic RTL." },
        { title: "Batch ZIP export", body: "Edit any clip, then download all clips with SRT and titles." },
      ]}
    />
  );
}
