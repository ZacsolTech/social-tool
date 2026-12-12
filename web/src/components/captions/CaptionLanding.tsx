import { FaqSection, FeatureList, HowItWorks, PageLinks, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { CaptionPage } from "@/lib/captionTools";
import { CaptionTool } from "./CaptionTool";

export function CaptionLanding({ page }: { page: CaptionPage }) {
  return (
    <>
      <ToolJsonLd name="Captions" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="captions" slug={page.slug} label={page.nav} h1={page.h1} intro={page.intro}>
        <CaptionTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Captions in three steps" />
      <Tips tips={page.tips} />
      <Why />
      <FaqSection faqs={page.faqs} title="Captions FAQ" />
      <PageLinks tool="captions" current={page.slug} />
      <ToolsShowcase exclude="captions" />
    </>
  );
}

function Why() {
  return (
    <FeatureList
      eyebrow="Why creators switch"
      title="Everything paid caption apps do, free"
      items={[
        { title: "Heard twice, checked by AI", body: "Two speech models listen, an AI judge settles where they differ, and unsure lines are marked for you." },
        { title: "Urdu, Roman Urdu, Hindi", body: "Nastaliq, Roman Urdu, Hinglish, Arabic right-to-left and 40+ languages, done properly." },
        { title: "14 caption styles", body: "Bold Pop, Karaoke, One Word, Highlight Box, Story and more. Save your own." },
        { title: "Highlights, emojis and a hook", body: "Key words light up, emojis land on the right moments, and a hook title and progress bar keep people watching." },
        { title: "Cut ums and pauses", body: "Filler words and long silences are removed when you export. Captions follow." },
        { title: "Your brand", body: "Add your logo, pick your colours and fonts, and save them as your style." },
      ]}
    />
  );
}
