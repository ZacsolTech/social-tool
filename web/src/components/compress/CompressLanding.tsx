import { FaqSection, FeatureList, HowItWorks, PageLinks, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { CompressPage } from "@/lib/compressTools";
import { CompressTool } from "./CompressTool";

export function CompressLanding({ page }: { page: CompressPage }) {
  return (
    <>
      <ToolJsonLd name="Video Compressor" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="compress" slug={page.slug} label={page.nav} h1={page.h1} intro={page.intro}>
        <CompressTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Smaller video in three steps" />
      <Tips tips={page.tips} />
      <CompressWhy />
      <FaqSection faqs={page.faqs} title="Video Compressor FAQ" />
      <PageLinks tool="compress" current={page.slug} />
      <ToolsShowcase exclude="compress" />
    </>
  );
}

function CompressWhy() {
  return (
    <FeatureList
      eyebrow="Why it's better"
      title="Smaller files without the blur"
      items={[
        { title: "Hits the limit, guaranteed", body: "Size targets are checked after encoding. Over by a byte? It's redone to fit." },
        { title: "See the size first", body: "The estimated size, resolution and frame rate update as you pick, before anything runs." },
        { title: "Two-pass encoding", body: "Pass one studies every scene, pass two spends the space where your eye notices." },
        { title: "Sharp, not blocky", body: "On a tight budget the picture gets smaller instead of smeared: a clean 720p beats a muddy 1080p." },
        { title: "Plays everywhere", body: "MP4 with H.264 and AAC, ready to stream. Or H.265 for a third less size on newer devices." },
        { title: "Location removed", body: "Hidden metadata, like the GPS spot your phone saved, is left out of the compressed file." },
      ]}
    />
  );
}
