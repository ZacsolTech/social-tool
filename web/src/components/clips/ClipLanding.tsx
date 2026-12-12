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
      eyebrow="Why creators switch"
      title="What paid clipping apps do, free"
      items={[
        { title: "A virality score you can read", body: "Every clip is scored on hook, flow, value and shareability, with the reason in one line." },
        { title: "Cut on full sentences", body: "Clips start and end on whole sentences with a breath of room. Never mid-word." },
        { title: "Speaker always in frame", body: "Smart Reframe follows whoever talks, splits two people and keeps slides whole." },
        { title: "Captions and a hook built in", body: "Animated word-by-word captions, keyword colours, emojis and a hook title on top." },
        { title: "Urdu, Hindi and 40+ languages", body: "Roman Urdu, Nastaliq, Hindi and Arabic right-to-left. Titles in your own language." },
        { title: "Edit, then download all", body: "Move a clip by a sentence or rewrite its hook. Then take every clip in one ZIP with its SRT, titles and hashtags." },
      ]}
    />
  );
}
