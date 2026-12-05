import { Gauge, Layers, MapPinOff, MonitorSmartphone, Scaling, Share2, ShieldCheck, Target } from "lucide-react";
import { ClosingCta } from "@/components/marketing";
import { FaqSection, HowItWorks, PageLinks, SectionHeading, Tips, ToolHero, ToolJsonLd, ToolsShowcase } from "@/components/sections";
import type { CompressPage } from "@/lib/compressTools";
import { CompressTool } from "./CompressTool";

export function CompressLanding({ page }: { page: CompressPage }) {
  return (
    <>
      <ToolJsonLd name="Video Compressor" slug={page.slug} description={page.description} howTo={page.howTo} faqs={page.faqs} h1={page.h1} />
      <ToolHero tool="compress" slug={page.slug} label={page.nav} h1={page.h1} highlight={page.highlight} intro={page.intro}>
        <CompressTool preset={page.preset} />
      </ToolHero>

      <HowItWorks steps={page.howTo} title="Smaller video in three steps" />
      <Tips tips={page.tips} />
      <CompressWhy />
      <FaqSection faqs={page.faqs} title="Video Compressor FAQ" />
      <PageLinks tool="compress" current={page.slug} />
      <ToolsShowcase exclude="compress" eyebrow="More tools" title="Make the video before you send it" />
      <ClosingCta
        href="#tool"
        label="Compress my video"
        title="Small enough to send. Sharp enough to watch."
        body="Pick where it's going, see the size first, download or share. Free, no watermark, no sign-up."
      />
    </>
  );
}

function CompressWhy() {
  const items = [
    { icon: Target, title: "Hits the limit, guaranteed", body: "Size targets are checked after encoding. Over by a byte? It's redone to fit." },
    { icon: Gauge, title: "See the size first", body: "The estimated size, resolution and frame rate update as you pick, before anything runs." },
    { icon: Layers, title: "Two-pass encoding", body: "Pass one studies every scene, pass two spends the space where your eye notices." },
    { icon: Scaling, title: "Sharp, not blocky", body: "On a tight budget the picture gets smaller instead of smeared: a clean 720p beats a muddy 1080p." },
    { icon: MonitorSmartphone, title: "Plays everywhere", body: "MP4, H.264 + AAC, ready to stream. Or H.265 for a third less size on newer devices." },
    { icon: Share2, title: "Share straight to apps", body: "On your phone, send it to WhatsApp, Telegram or Discord right from the result." },
    { icon: MapPinOff, title: "Location removed", body: "Hidden metadata, like the GPS spot your phone saved, is left out of the compressed file." },
    { icon: ShieldCheck, title: "Free & private", body: "No sign-up, no watermark. Your video is deleted within 24 hours." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow="Why it's better" title="Smaller files without the blur" />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((it) => (
          <div key={it.title} className="rounded-3xl border border-line bg-elev p-5">
            <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
              <it.icon className="size-5" />
            </span>
            <h3 className="mt-4 font-semibold tracking-tight">{it.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">{it.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
