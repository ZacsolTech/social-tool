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
const H1 = "text-balance text-4xl font-semibold leading-[1.06] tracking-[-0.03em] sm:text-5xl";
/** Tool pages: a compact heading, so the tool itself is on screen straight away. */
const TOOL_H1 = "text-balance text-2xl font-semibold leading-tight tracking-[-0.02em] sm:text-3xl";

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
      <div className="mx-auto max-w-3xl px-4 pb-6 pt-4 sm:px-6 sm:pt-6">
        {crumbs && <Breadcrumbs items={crumbs} />}
        <h1 className={`${crumbs ? "mt-3" : ""} ${TOOL_H1}`}>{title}</h1>

        <div className="mt-4">
          <Downloader platformHint={platformHint} />
        </div>

        <p className="mt-5 max-w-2xl text-pretty leading-relaxed text-muted">{subtitle}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-subtle">
          Free · No watermark · No sign-up · No pop-ups
          <span className="hidden items-center gap-1.5 text-xs sm:inline-flex">
            <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">Ctrl</kbd>
            <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">V</kbd>
            anywhere to paste
          </span>
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- platforms */

export function PlatformStrip({ current }: { current?: PlatformId }) {
  return (
    <section aria-label="Supported platforms" className="mx-auto max-w-3xl px-4 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Works with</p>
      <ul className="mt-2.5 flex flex-wrap gap-2 text-sm">
        {PLATFORMS.map((p) => (
          <li key={p.id}>
            <Link
              href={`/${p.slug}`}
              aria-current={current === p.id ? "page" : undefined}
              className="inline-flex items-center rounded-full border border-line bg-elev px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-line-strong hover:text-fg aria-[current=page]:border-accent/30 aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-ink"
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
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 sm:pt-16">
      <SectionHeading
        eyebrow="How it works"
        title={title ?? (platformName ? `Download ${platformName} videos in 3 steps` : "Three steps, about five seconds")}
      />
      <ol className="mt-8 grid gap-4 md:grid-cols-3 md:gap-5">
        {list.map((s, i) => (
          <li key={i} className="rounded-2xl border border-line bg-elev p-6 shadow-card">
            <span className="inline-flex items-center rounded-md bg-accent-soft px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-accent-ink">
              Step {String(i + 1).padStart(2, "0")}
            </span>
            <p className="mt-4 text-pretty text-[15px] leading-relaxed text-muted">{s}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* --------------------------------------------------------------- features */

/** A product's strengths as a clean card grid. */
export function FeatureList({ eyebrow, title, items }: { eyebrow: string; title: string; items: { title: string; body: React.ReactNode }[] }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 sm:pt-16">
      <SectionHeading eyebrow={eyebrow} title={title} />
      <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((it) => (
          <div key={it.title} className="rounded-2xl border border-line bg-elev p-6 shadow-card">
            <dt className="flex items-start gap-2.5 font-semibold text-fg">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink" aria-hidden>
                <Check className="size-3" />
              </span>
              <span>{it.title}</span>
            </dt>
            <dd className="mt-2.5 pl-7.5 text-pretty text-sm leading-relaxed text-muted">{it.body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Features() {
  return (
    <FeatureList
      eyebrow={`Why ${SITE.name}`}
      title="Clean downloads, zero clutter"
      items={[
        { title: "No pop-ups or redirects", body: "One input and your file. No spam tabs or sign-up." },
        { title: "Original HD quality", body: "No watermark, ready to play on any phone or desktop." },
        { title: "Direct download", body: "Streams straight to your browser or IDM with resume support." },
        { title: "Carousels & threads", body: "Download single videos or every item in a multi-video post." },
        { title: "MP3 & cover image", body: "Extract 192 kbps MP3 audio or full-size cover art." },
        { title: "Mobile share sheet", body: `Install ${SITE.name} and share links straight from TikTok or Instagram.` },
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
      <span className={good ? "font-semibold text-accent-ink" : "text-muted"}>{v}</span>
    ) : v ? (
      <Check className={`mx-auto size-[18px] ${good ? "text-ok" : "text-muted"}`} aria-label="Yes" />
    ) : (
      <XIcon className={`mx-auto size-[18px] ${good ? "text-ok" : "text-subtle"}`} aria-label="No" />
    );
  return (
    <section className="mx-auto grid max-w-6xl gap-8 px-4 pt-12 sm:px-6 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-14">
      <SectionHeading eyebrow="Compared" title={title} />
      <div className="overflow-hidden rounded-2xl border border-line bg-elev shadow-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-raised/50 text-left">
              <th className="px-4 py-3.5 text-xs font-semibold uppercase tracking-wider text-subtle">Feature</th>
              <th className="w-28 bg-accent-soft/70 px-4 py-3.5 text-center font-semibold text-accent-ink sm:w-36">{SITE.name}</th>
              <th className="w-28 px-4 py-3.5 text-center font-medium text-muted sm:w-36">{other}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, ours, theirs]) => (
              <tr key={label} className="border-b border-line last:border-0">
                <td className="px-4 py-3.5 font-medium text-fg">{label}</td>
                <td className="bg-accent-soft/40 px-4 py-3.5 text-center">{cell(ours, true)}</td>
                <td className="px-4 py-3.5 text-center">{cell(theirs, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- the tools */

/** The other tools as clean product cards. `exclude` leaves the current tool out. */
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
    <section id="tools" className="mx-auto max-w-6xl scroll-mt-24 px-4 pt-12 sm:px-6 sm:pt-16">
      <SectionHeading eyebrow={eyebrow} title={title} />
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tools.map((t) => (
          <li key={t.id}>
            <Link
              href={t.href}
              className="group flex h-full flex-col justify-between rounded-2xl border border-line bg-elev p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <ToolTile tool={t} size="md" />
                  <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-ink" />
                </div>
                <h3 className="mt-4 font-semibold text-fg transition-colors group-hover:text-accent-ink">{t.name}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.tagline}</p>
              </div>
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
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
      <div className="rounded-2xl border border-line bg-raised/60 p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Good to know</p>
        <div className="mt-4 grid gap-6 md:grid-cols-3 md:gap-8">
          {tips.map((t) => (
            <div key={t.title}>
              <h3 className="font-semibold text-fg">{t.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.body}</p>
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
    <section id="faq" className="mx-auto grid max-w-6xl scroll-mt-24 gap-8 px-4 pt-12 sm:px-6 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-14">
      <SectionHeading eyebrow="FAQ" title={title} />
      <div className="space-y-3">
        {faqs.map((f) => (
          <details key={f.q} className="group rounded-xl border border-line bg-elev px-5 shadow-card">
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-4 font-semibold text-fg transition-colors hover:text-accent-ink">
              <span>{f.q}</span>
              <ChevronDown className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-180" />
            </summary>
            <p className="border-t border-line pb-4 pt-3 text-[15px] leading-relaxed text-muted">{f.a}</p>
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
  split: "mx-auto max-w-5xl",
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
      <div className="mx-auto max-w-6xl px-4 pb-6 pt-4 sm:px-6 sm:pt-6">
        <div className={TOOL_COLUMN[tool]}>
          <Breadcrumbs items={crumbs} />
          <h1 className={`mt-3 max-w-3xl ${TOOL_H1}`}>{h1}</h1>
        </div>
        <div id="tool" className="mt-4 scroll-mt-20">
          {children}
        </div>
        {tool === "clips" && <TrustRow />}
        <div className={`${TOOL_COLUMN[tool]} mt-6`}>
          <p className="max-w-3xl text-pretty leading-relaxed text-muted">{intro}</p>
          {tool !== "clips" && <p className="mt-2 text-sm text-subtle">Free · No watermark · No sign-up</p>}
        </div>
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
    <section aria-label={`More ${t.name} pages`} className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-subtle">More {t.name} pages</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {t.pages
          .filter((p) => p.href !== `/${current}`)
          .map((p) => (
            <Link key={p.href} href={p.href} className="rounded-lg border border-line bg-elev px-3.5 py-2 text-sm font-medium text-muted shadow-xs transition-colors hover:border-line-strong hover:text-fg">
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
      <p className="text-xs font-semibold uppercase tracking-wider text-accent-ink">{eyebrow}</p>
      <h2 className="mt-2 text-balance text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">{title}</h2>
    </div>
  );
}
