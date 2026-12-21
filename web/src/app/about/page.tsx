import type { Metadata } from "next";
import { FIXED } from "@/lib/pages";
import { pageMeta } from "@/lib/seo";
import { withSeo } from "@/lib/seoData";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { SeoSchema } from "@/components/SeoSchema";
import { TOOLS } from "@/lib/catalog";
import { SITE } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return withSeo("about", pageMeta({ ...FIXED.about, path: "/about" }));
}

export default function Page() {
  return (
    <LegalPage title={`About ${SITE.name}`}>
      <SeoSchema id="about" />
      <p>
        {SITE.name} is a free studio of video tools for creators. Our slogan is the whole workflow: <strong>grab it, clip it, post
        it</strong>. Get a video from a link, find the moments worth posting, make them vertical, caption them, and post. All without
        a sign-up, a watermark or a pop-up.
      </p>
      <h2>The tools</h2>
      <ul>
        {TOOLS.map((t) => (
          <li key={t.id}>
            <Link href={t.href}>{t.name}</Link>: {t.body}
          </li>
        ))}
      </ul>
      <p>
        The tools hand off to each other. A downloaded video opens in AI Clips or Reframe with one click, a clip opens in the
        caption editor with its words already there, any finished video can be compressed for WhatsApp, Discord or email in one
        tap, and a long video can be split into Status-length parts on a timeline. Coming next: merging clips.
      </p>
      <h2>Built for every language</h2>
      <p>
        Most creator apps treat anything other than English as an afterthought. We don&apos;t. Urdu is written in proper Nastaliq,
        Roman Urdu the way people actually type it, and Hindi, Hinglish and Arabic (right-to-left) work just as well as English,
        along with 40+ other languages.
      </p>
      <h2>Our principles</h2>
      <ul>
        <li>One clear action per page. No dark patterns, no fake buttons.</li>
        <li>Free means free: no watermark on what you make, no &quot;upgrade to export&quot;.</li>
        <li>Accuracy you can check: the AI tells you when it isn&apos;t sure, instead of guessing silently.</li>
        <li>Private by design: most downloads stream straight to you, converted files are deleted within 30 minutes, uploads within 24 hours, and nothing is used to train AI.</li>
        <li>Respect creators: only download or edit content you own or have permission to use.</li>
      </ul>
    </LegalPage>
  );
}
