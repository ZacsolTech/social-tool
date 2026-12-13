import type { Metadata } from "next";
import { FIXED } from "@/lib/pages";
import { pageMeta } from "@/lib/seo";
import { withSeo } from "@/lib/seoData";
import { LegalPage } from "@/components/LegalPage";
import { SeoSchema } from "@/components/SeoSchema";
import { SITE } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return withSeo("contact", pageMeta({ ...FIXED.contact, path: "/contact" }));
}

export default function Page() {
  return (
    <LegalPage title="Contact">
      <SeoSchema id="contact" />
      <p>
        Questions, feedback, a link that doesn&apos;t work, a clip the AI picked badly or a caption it got wrong? Email us at{" "}
        <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. We usually reply within two working days. If it&apos;s about a
        video, tell us which tool you used and the link (if any): it helps us fix it faster.
      </p>
      <p>
        For copyright notices, please follow the steps on our <a href="/dmca">Copyright &amp; DMCA</a> page so we can act quickly.
      </p>
    </LegalPage>
  );
}
