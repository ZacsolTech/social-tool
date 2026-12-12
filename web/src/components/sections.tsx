import { ArrowRight, Check, ChevronDown, ChevronRight, X as XIcon } from "lucide-react";
import Link from "next/link";
import { FEATURED, SECONDARY, type ToolId, toolById } from "@/lib/catalog";
import type { Faq } from "@/lib/content";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import { SITE } from "@/lib/site";
import { Downloader } from "./downloader/Downloader";
import { JsonLd } from "./JsonLd";
import { TrustRow } from "./marketing";
import { ToolTile } from "./ToolIcon";

/* ------------------------------------------------------------------ hero */

/** Shared headline type for every page hero. */
const H1 = "text-balance text-4xl font-medium leading-[1.04] tracking-[-0.03em] sm:text-6xl";

export function Hero({
  title,
  subtitle,
  platformHint,
  crumbs,
}: {
  title: string;
  subtitle: string;
  platformHint?: PlatformId;
  /** breadcrumbs above the headline */
  crumbs?: { href: string; label: string }[];
}) {
  return (
    <section>
      <div className={`mx-auto max-w-3xl px-4 pb-10 sm:px-6 ${crumbs ? "pt-6 sm:pt-10" : "pt-12 sm:pt-20"}`}>
        {crumbs && (
          <div className="mb-8 sm:mb-12">
            <Breadcrumbs items={crumbs} />
          </div>
        )}
        <h1 className={H1}>{title}</h1>
        <p className="mt-4 max-w-xl text-pretty text-lg leading-relaxed text-muted">{subtitle}</p>
        <p className="mt-3 text-sm text-subtle">Free · No watermark · No sign-up · No pop-ups</p>

        <div className="mt-8">
          <Downloader platformHint={platformHint} />
        </div>

        <p className="mt-4 hidden items-center gap-1.5 text-xs text-subtle sm:flex">
          <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">Ctrl</kbd>
          <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">V</kbd>
          anywhere on the page to paste and go
        </p>
        <p className="mt-4 text-xs text-subtle sm:hidden">Tip: install {SITE.name}, then share links to it straight from TikTok or Instagram</p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- platforms */

export function PlatformStrip({ current }: { current?: PlatformId }) {
  return (
    <section aria-label="Supported platforms" className="mx-auto max-w-3xl px-4 sm:px-6">
      <p className="text-sm text-subtle">Works with</p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        {PLATFORMS.map((p) => (
          <li key={p.id}>
            <Link
              href={`/${p.slug}`}
              aria-current={current === p.id ? "page" : undefined}
              className="text-muted underline-offset-4 transition-colors hover:text-fg hover:underline aria-[current=page]:text-fg aria-[current=page]:underline"
            >
              {p.short}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------ how it works */

export function HowItWorks({ steps, platformName, title }: { steps?: string[]; platformName?: string; title?: string }) {
  const defaults = [
    "Copy the link of any public video from YouTube, TikTok, Instagram, Facebook, X and more.",
    "Paste it above, or press Ctrl+V anywhere. We detect the platform instantly.",
    "Pick HD MP4, MP3 or cover image. It downloads straight to your browser or IDM.",
  ];
  const list = steps ?? defaults;
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading
        eyebrow="How it works"
        title={title ?? (platformName ? `Download ${platformName} videos in 3 steps` : "Three steps, about five seconds")}
      />
      <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
        {list.map((s, i) => (
          <li key={i} className="border-t border-line-strong pt-5">
            <span className="font-mono text-xs tabular-nums text-subtle">{String(i + 1).padStart(2, "0")}</span>
            <p className="mt-3 text-pretty text-[15px] leading-relaxed">{s}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* --------------------------------------------------------------- features */

/** A product's strengths as a plain two-column list: heading on the left, short facts on the right. */
export function FeatureList({ eyebrow, title, items }: { eyebrow: string; title: string; items: { title: string; body: React.ReactNode }[] }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
        <SectionHeading eyebrow={eyebrow} title={title} />
        <dl className="grid gap-x-10 sm:grid-cols-2">
          {items.map((it) => (
            <div key={it.title} className="border-t border-line py-5">
              <dt className="font-medium">{it.title}</dt>
              <dd className="mt-1.5 text-pretty text-[15px] leading-relaxed text-muted">{it.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** What the downloader does better (downloader pages). */
export function Features() {
  return (
    <FeatureList
      eyebrow={`Why ${SITE.name}`}
      title="What other downloader sites get wrong, fixed"
      items={[
        { title: "No pop-ups, no fake buttons", body: "One input and your file. No redirects, no spam tabs, no sign-up." },
        { title: "No watermark, in HD", body: "We pick the original, highest-quality file that plays on every phone." },
        { title: "Straight to your download bar", body: "Files go to your browser or IDM directly, with resume support." },
        { title: "Carousels and threads", body: "Posts with several videos? Download one, or all of them in one tap." },
        { title: "MP3 and cover image", body: "Save the sound as 192 kbps MP3 or grab the cover in full size." },
        { title: "Share from the app", body: `Install ${SITE.name} on your phone, then tap Share → ${SITE.name} in TikTok or Instagram. The download starts on its own.` },
      ]}
    />
  );
}

/* ------------------------------------------------------------- comparison */

type Row = [string, boolean | string, boolean | string];

/** The downloader against typical downloader sites (downloader pages). */
export function Comparison() {
  const rows: Row[] = [
    ["Pop-up & redirect ads", false, "Common"],
    ["Fake download buttons", false, "Common"],
    ["No watermark (TikTok)", true, "Sometimes"],
    ["Works with IDM & download managers", true, "Sometimes"],
    ["Carousel / multi-video posts", true, "Rare"],
    ["Reddit videos with sound", true, "Rare"],
    ["Share-to-app on mobile", true, false],
    ["Turn the video into Shorts with AI", true, false],
    ["Stores your files", false, "Often"],
  ];
  return <CompareTable title={`${SITE.name} vs. typical downloader sites`} rows={rows} other="Others" />;
}

/** Klyprima against typical paid clipping and caption apps (home page). */
export function StudioComparison() {
  const rows: Row[] = [
    ["Price", "Free", "$10–30 / month"],
    ["Watermark on free exports", false, "Usually"],
    ["Account needed", false, true],
    ["Long video → scored viral clips", true, "Paid plans"],
    ["Captions checked by two AI models", true, false],
    ["Urdu Nastaliq & Roman Urdu captions", true, "Rare"],
    ["Speaker-tracking 9:16 reframe", true, "Paid plans"],
    ["Downloader built in", true, false],
  ];
  return <CompareTable title={`${SITE.name} vs. paid clipping apps`} rows={rows} other="Typical apps" />;
}

function CompareTable({ title, rows, other }: { title: string; rows: Row[]; other: string }) {
  const cell = (v: boolean | string, good: boolean) =>
    typeof v === "string" ? (
      <span className={good ? "font-medium" : "text-muted"}>{v}</span>
    ) : v ? (
      <Check className={`mx-auto size-[18px] ${good ? "text-ok" : "text-muted"}`} aria-label="Yes" />
    ) : (
      <XIcon className={`mx-auto size-[18px] ${good ? "text-ok" : "text-subtle"}`} aria-label="No" />
    );
  return (
    <section className="mx-auto grid max-w-6xl gap-10 px-4 pt-24 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
      <SectionHeading eyebrow="Compared" title={title} />
      <div className="overflow-hidden rounded-2xl border border-line bg-elev">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              <th className="px-4 py-3 font-normal text-muted">Feature</th>
              <th className="w-28 bg-raised/60 px-4 py-3 text-center font-medium sm:w-36">{SITE.name}</th>
              <th className="w-28 px-4 py-3 text-center font-normal text-muted sm:w-36">{other}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, ours, theirs]) => (
              <tr key={label} className="border-b border-line last:border-0">
                <td className="px-4 py-3">{label}</td>
                <td className="bg-raised/60 px-4 py-3 text-center">{cell(ours, true)}</td>
                <td className="px-4 py-3 text-center">{cell(theirs, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- the tools */

/** The other tools as a short list of links. `exclude` leaves the current tool out. */
export function ToolsShowcase({
  exclude,
  eyebrow = "More tools",
  title = "Free tools for the rest of the job",
}: {
  exclude?: ToolId;
  eyebrow?: string;
  title?: string;
}) {
  const tools = [FEATURED, ...SECONDARY].filter((t) => t.id !== exclude);
  return (
    <section id="tools" className="mx-auto max-w-6xl scroll-mt-24 px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow={eyebrow} title={title} />
      <ul className="mt-8 border-b border-line">
        {tools.map((t) => (
          <li key={t.id} className="border-t border-line">
            <Link href={t.href} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-4 sm:grid-cols-[auto_12rem_minmax(0,1fr)_auto]">
              <ToolTile tool={t} size="sm" />
              <span className="font-medium transition-colors group-hover:text-accent-ink">{t.name}</span>
              <span className="hidden truncate text-muted sm:block">{t.tagline}</span>
              <ArrowRight className="size-4 text-subtle transition-colors group-hover:text-fg" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* --------------------------------------------------------------------- tips */

export function Tips({ tips }: { tips: { title: string; body: string }[] }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-16 sm:px-6">
      <div className="rounded-2xl bg-raised/60 p-6 sm:p-8">
        <p className="text-sm text-subtle">Good to know</p>
        <div className="mt-4 grid gap-6 md:grid-cols-3 md:gap-8">
          {tips.map((t) => (
            <div key={t.title}>
              <h3 className="font-medium">{t.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{t.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------- faq */

export function FaqSection({ faqs, title = "Questions, answered" }: { faqs: Faq[]; title?: string }) {
  return (
    <section id="faq" className="mx-auto grid max-w-6xl scroll-mt-24 gap-10 px-4 pt-24 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
      <SectionHeading eyebrow="FAQ" title={title} />
      <div className="divide-y divide-line border-y border-line">
        {faqs.map((f) => (
          <details key={f.q} className="group">
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-5 font-medium transition-colors hover:text-accent-ink">
              {f.q}
              <ChevronDown className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-180" />
            </summary>
            <p className="-mt-1 pb-5 text-[15px] leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function faqJsonLd(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

/* ------------------------------------------------------------ tool pages */

/** Breadcrumbs (Klyprima › Tool › Page) with their structured data. */
export function Breadcrumbs({ items }: { items: { href: string; label: string }[] }) {
  const all = [{ href: "/", label: SITE.name }, ...items];
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: all.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.label, item: `${SITE.url}${it.href}` })),
        }}
      />
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-subtle">
        {all.map((it, i) => (
          <span key={it.href} className="inline-flex items-center gap-1">
            {i > 0 && <ChevronRight aria-hidden className="size-3" />}
            {i < all.length - 1 ? (
              <Link href={it.href} className="transition-colors hover:text-fg">
                {it.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-muted">
                {it.label}
              </span>
            )}
          </span>
        ))}
      </nav>
    </>
  );
}

/** The headline sits on the same left edge as the tool under it: some tools are a centred panel, some span the page. */
const TOOL_COLUMN: Record<ToolId, string> = {
  clips: "mx-auto max-w-3xl",
  compress: "mx-auto max-w-4xl",
  download: "mx-auto max-w-3xl",
  captions: "",
  reframe: "",
};

/** Top of every AI tool page: breadcrumbs, the headline, then the tool itself. */
export function ToolHero({
  tool,
  slug,
  label,
  h1,
  intro,
  children,
}: {
  tool: ToolId;
  slug: string;
  label: string;
  h1: string;
  intro: string;
  children: React.ReactNode;
}) {
  const t = toolById(tool);
  const href = `/${slug}`;
  const crumbs = href === t.href ? [{ href, label: t.name }] : [{ href: t.href, label: t.name }, { href, label }];
  return (
    <section>
      <div className="mx-auto max-w-6xl px-4 pb-8 pt-6 sm:px-6 sm:pt-10">
        <div className={TOOL_COLUMN[tool]}>
          <Breadcrumbs items={crumbs} />
          <h1 className={`mt-8 max-w-3xl sm:mt-12 ${H1}`}>{h1}</h1>
          <p className="mt-4 max-w-2xl text-pretty text-lg leading-relaxed text-muted">{intro}</p>
          {tool !== "clips" && <p className="mt-3 text-sm text-subtle">Free · No watermark · No sign-up</p>}
        </div>
        <div id="tool" className="mt-8 scroll-mt-24">
          {children}
        </div>
        {tool === "clips" && <TrustRow />}
      </div>
    </section>
  );
}

/** JSON-LD every tool page carries: the app, its how-to, its FAQ. */
export function ToolJsonLd({ name, slug, description, howTo, faqs, h1 }: { name: string; slug: string; description: string; howTo: string[]; faqs: Faq[]; h1: string }) {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: `${SITE.name} ${name}`,
          url: `${SITE.url}/${slug}`,
          applicationCategory: "MultimediaApplication",
          operatingSystem: "Any",
          description,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "HowTo",
          name: h1,
          step: howTo.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
        }}
      />
      <JsonLd data={faqJsonLd(faqs)} />
    </>
  );
}

/** Links to the tool's other pages (bottom of its landing pages). */
export function PageLinks({ tool, current }: { tool: ToolId; current: string }) {
  const t = toolById(tool);
  return (
    <section aria-label={`More ${t.name} pages`} className="mx-auto max-w-6xl px-4 pt-16 sm:px-6">
      <p className="text-sm text-subtle">More {t.name} pages</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {t.pages
          .filter((p) => p.href !== `/${current}`)
          .map((p) => (
            <Link key={p.href} href={p.href} className="rounded-lg border border-line bg-elev px-3 py-1.5 text-sm transition-colors hover:border-line-strong">
              {p.label}
            </Link>
          ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ shared */

export function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm text-subtle">{eyebrow}</p>
      <h2 className="mt-2 text-balance text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{title}</h2>
    </div>
  );
}
