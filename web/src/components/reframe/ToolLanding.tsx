import { FaqSection, FeatureList, HowItWorks, PageLinks, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { ToolPage } from "@/lib/tools";
import { ReframeTool } from "./ReframeTool";

export function ToolLanding({ page }: { page: ToolPage }) {
  return (
    <>
      <ToolJsonLd name="Reframe" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="reframe" slug={page.slug} label={page.nav} h1={page.h1} intro={page.intro}>
        <ReframeTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Vertical video in three steps" />
      <Tips tips={page.tips} />
      <Layouts />
      <FaqSection faqs={page.faqs} title="Reframe FAQ" />
      <PageLinks tool="reframe" current={page.slug} />
      <ToolsShowcase exclude="reframe" />
    </>
  );
}

function Layouts() {
  return (
    <FeatureList
      eyebrow="The AI director"
      title="Picks the right layout for every shot"
      items={[
        { title: "Follow", body: "A full-screen crop on the active speaker, eyes on the upper third, smooth like a camera operator." },
        { title: "Split screen", body: "Two people talking back and forth, stacked top and bottom, each in their own crop." },
        { title: "Screen and facecam", body: "Your webcam box is found automatically and stacked above the gameplay or screen." },
        { title: "Text stays whole", body: "Slides, lower thirds and big on-screen text are kept whole instead of cut in half." },
        { title: "Follow anything", body: "Type “ball” or “dog”, or tap any object in the shot editor, and the crop follows it." },
        { title: "Every size from one analysis", body: "9:16, 4:5 and 1:1 from a single analysis. Fix a shot and re-render in seconds." },
      ]}
    />
  );
}
