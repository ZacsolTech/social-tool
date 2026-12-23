import { FaqSection, FeatureList, HowItWorks, PageLinks, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { SplitPage } from "@/lib/splitTools";
import { SplitTool } from "./SplitTool";

export function SplitLanding({ page }: { page: SplitPage }) {
  return (
    <>
      <ToolJsonLd name="Video Splitter" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="split" slug={page.slug} label={page.nav} h1={page.h1} intro={page.intro}>
        <SplitTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Split a video in three steps" />
      <Tips tips={page.tips} />
      <SplitWhy />
      <FaqSection faqs={page.faqs} title="Video Splitter FAQ" />
      <PageLinks tool="split" current={page.slug} />
      <ToolsShowcase exclude="split" />
    </>
  );
}

function SplitWhy() {
  return (
    <FeatureList
      eyebrow="Why it's better"
      title="A real timeline, not a form with two boxes"
      items={[
        { title: "See where you cut", body: "Pictures, the sound wave and the quiet gaps are drawn on the timeline, so you cut in the right place the first time." },
        { title: "Works like an editor", body: "S splits, Delete deletes the selected part, Q / W delete before or after the playhead. Playback skips what you deleted." },
        { title: "Lossless or frame-exact", body: "Fast copies the original bit for bit in seconds. Precise cuts on the exact frame you pick." },
        { title: "Keep or remove any part", body: "Split into separate files, or remove the bits you don't want and join the rest into one video." },
        { title: "Starts instantly", body: "Your video opens in the editor while it uploads. Start cutting straight away." },
        { title: "Undo everything", body: "Every change can be undone, and your cuts are kept if the page reloads." },
      ]}
    />
  );
}
