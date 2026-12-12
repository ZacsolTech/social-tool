import {
  ArrowRight,
  AudioLines,
  Ban,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  Gauge,
  Languages,
  Layers,
  Share2,
  ShieldCheck,
  Smartphone,
  Workflow as WorkflowIcon,
  X as XIcon,
  BadgeCheck,
} from "lucide-react";
import Link from "next/link";
import { type CatalogTool, FEATURED, SECONDARY, type ToolId, UPCOMING, WORKFLOW, toolById } from "@/lib/catalog";
import type { Faq } from "@/lib/content";
import { PLATFORMS, type PlatformId } from "@/lib/platforms";
import { SITE } from "@/lib/site";
import { ClipFrame } from "./ClipFrame";
import { Downloader } from "./downloader/Downloader";
import { JsonLd } from "./JsonLd";
import { PlatformBadge } from "./PlatformBadge";
import { TrustRow } from "./marketing";
import { TOOL_ICONS, ToolTile } from "./ToolIcon";

/* ------------------------------------------------------------------ hero */

/** Shared headline type for every page hero. */
const H1 = "text-balance text-4xl font-medium leading-[1.04] tracking-[-0.03em] sm:text-6xl";

export function Hero({
  title,
  subtitle,
  platformHint,
  badge = "Free · No watermark · No sign-up · No pop-ups",
  crumbs,
  children,
}: {
  title: string;
  /** kept for the page data; the headline is set in one colour */
  highlight: string;
  subtitle: string;
  platformHint?: PlatformId;
  badge?: string;
  /** breadcrumbs above the headline (downloader pages) */
  crumbs?: { href: string; label: string }[];
  /** shown under the downloader (the home page lists the other tools there) */
  children?: React.ReactNode;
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
        <p className="mt-3 text-sm text-subtle">{badge}</p>

        <div className="mt-8">
          <Downloader platformHint={platformHint} />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-subtle">
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">Ctrl</kbd>
            <kbd className="rounded border border-line-strong bg-elev px-1.5 py-0.5 font-mono text-[11px] text-muted">V</kbd>
            anywhere to paste and go
          </span>
          <span aria-hidden className="hidden sm:inline">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Share2 className="size-3.5" /> On mobile: install, then share links straight to {SITE.name}
          </span>
        </div>
        {children}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- platforms */

export function PlatformStrip({ current }: { current?: PlatformId }) {
  return (
    <section aria-label="Supported platforms" className="mx-auto max-w-3xl px-4 sm:px-6">
      <div className="flex flex-wrap gap-2">
        {PLATFORMS.map((p) => (
          <Link
            key={p.id}
            href={`/${p.slug}`}
            aria-current={current === p.id ? "page" : undefined}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-elev pl-1.5 pr-3 text-sm transition-colors hover:border-line-strong aria-[current=page]:border-fg"
          >
            <PlatformBadge platform={p} size={24} />
            {p.short}
          </Link>
        ))}
      </div>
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

/** What the downloader does better (downloader pages). */
export function Features() {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow={`Why ${SITE.name}`} title="What other downloader sites get wrong, fixed" />
      <div className="mt-10 grid gap-4 md:grid-cols-6">
        <Bento className="md:col-span-4" icon={Ban} title="No pop-ups and no fake buttons">
          Most downloader sites hide the real button between ads and redirect you to spam. Here there is one input and your file.
          That&apos;s it.
          <Facts items={["0 pop-unders", "0 redirects", "0 fake download buttons", "No sign-up"]} />
        </Bento>
        <Bento className="md:col-span-2" icon={BadgeCheck} title="No watermark, HD">
          We pick the original, highest-quality file that plays on every phone.
        </Bento>
        <Bento className="md:col-span-2" icon={Gauge} title="Instant, native downloads">
          Files go straight to your browser&apos;s download bar or IDM. No waiting on our page, resume supported.
        </Bento>
        <Bento className="md:col-span-2" icon={Layers} title="Carousels & threads">
          Posts with several videos? Download one, or all of them in one tap.
        </Bento>
        <Bento className="md:col-span-2" icon={AudioLines} title="MP3 & cover image">
          Save the sound as 192 kbps MP3 or grab the cover image in full size.
        </Bento>
        <Bento className="md:col-span-3" icon={Share2} title={`Share from the app, straight to ${SITE.name}`}>
          Install {SITE.name} on your phone (a tiny web app, no app store needed). Then in TikTok or Instagram tap Share → {SITE.name}. The download
          starts on its own.
        </Bento>
        <Bento className="md:col-span-3" icon={ShieldCheck} title="Private by design">
          Downloads stream straight to you. Files we convert (like MP3) are deleted within 30 minutes. Your recent links stay in your browser only. We don&apos;t keep galleries and we
          don&apos;t track what you download.
        </Bento>
      </div>
    </section>
  );
}

/** What all the tools share (home page). */
export function StudioFeatures() {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow={`Why ${SITE.name}`} title="What paid creator apps charge for, free" />
      <div className="mt-10 grid gap-4 md:grid-cols-6">
        <Bento className="md:col-span-4" icon={Ban} title="No watermark, no sign-up, no pop-ups">
          Every tool is free to use without an account, and nothing you make gets our logo stamped on it. No fake download buttons, no
          redirects, no &quot;upgrade to export&quot;.
          <Facts items={["0 watermarks", "0 pop-ups", "No account", "HD exports"]} />
        </Bento>
        <Bento className="md:col-span-2" icon={Captions} title="Captions heard twice">
          Two AI models listen, an AI judge settles where they differ and flags anything still unsure. You fix a line, not the whole
          video.
        </Bento>
        <Bento className="md:col-span-2" icon={Languages} title="Urdu & Hindi, first-class">
          Nastaliq, Roman Urdu, Hindi, Hinglish and Arabic right-to-left, plus 40+ languages. Titles in your own language.
        </Bento>
        <Bento className="md:col-span-2" icon={WorkflowIcon} title="Tools that hand off">
          Download, clip, reframe and caption in one flow. The video and its words move along with you.
        </Bento>
        <Bento className="md:col-span-2" icon={Gauge} title="Fast on any device">
          The heavy AI work runs on our servers. Your phone or old laptop only uploads and downloads.
        </Bento>
        <Bento className="md:col-span-3" icon={Smartphone} title="Works like an app on your phone">
          Install {SITE.name} from the browser (no app store). Then in TikTok or Instagram tap Share → {SITE.name} and it opens here.
        </Bento>
        <Bento className="md:col-span-3" icon={ShieldCheck} title="Private by design">
          Downloads stream straight to you; converted files are deleted within 30 minutes. Videos you upload are processed privately, never used to train AI, and
          deleted automatically within 24 hours.
        </Bento>
      </div>
    </section>
  );
}

function Facts({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg">
      {items.map((t) => (
        <li key={t} className="inline-flex items-center gap-1.5">
          <Check className="size-4 text-ok" /> {t}
        </li>
      ))}
    </ul>
  );
}

function Bento({
  icon: Icon,
  title,
  children,
  className = "",
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-line bg-elev p-6 ${className}`}>
      <Icon className="size-[18px] text-subtle" />
      <h3 className="mt-4 text-base font-medium">{title}</h3>
      <div className="mt-1.5 text-pretty text-[15px] leading-relaxed text-muted">{children}</div>
    </div>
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
    <section className="mx-auto max-w-4xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow="Compared" title={title} />
      <div className="mt-10 overflow-hidden rounded-2xl border border-line bg-elev">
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

/** The secondary tools as compact cards (under the home hero). */
export function ToolChips({ title = `Also free on ${SITE.name}` }: { title?: string }) {
  return (
    <div className="mx-auto mt-12 max-w-3xl">
      <p className="text-sm text-subtle">{title}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {SECONDARY.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            className={`group flex items-center gap-3 rounded-xl border border-line bg-elev p-3 transition-colors ${t.tone.ring}`}
          >
            <ToolTile tool={t} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t.name}</span>
              <span className="block truncate text-xs text-muted">{t.tagline}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-subtle transition-colors group-hover:text-fg" />
          </Link>
        ))}
      </div>
    </div>
  );
}

/** A small picture of what AI Clips makes: three vertical clips with their virality scores. */
function ClipsMock() {
  return (
    <div aria-hidden className="grid grid-cols-3 items-start gap-3">
      <ClipFrame score={94} hook="Nobody tells you this" caption="saving isn't about what's left" hot="saving" range="12:09 → 12:41" light="amber" played={0.62} />
      <ClipFrame score={88} hook="The rule that changed everything" caption="save first, spend later" hot="first" range="31:02 → 31:37" light="rose" played={0.3} />
      <ClipFrame score={81} hook="Never hire your friends" caption="it cost me the company" hot="company" range="47:15 → 47:49" light="slate" played={0.12} />
    </div>
  );
}

/** The main tool, big: what it does, why, and a picture of the result. */
function FeaturedCard({ tool }: { tool: CatalogTool }) {
  return (
    <Link
      href={tool.href}
      className="group grid gap-8 overflow-hidden rounded-[20px] border border-line bg-elev p-6 shadow-card transition-colors hover:border-line-strong sm:p-8 lg:grid-cols-[1.1fr_1fr] lg:items-center"
    >
      <div>
        <ToolTile tool={tool} size="lg" />
        <h3 className="mt-5 text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{tool.name}</h3>
        <p className="mt-1 text-lg text-muted">{tool.tagline}</p>
        <p className="mt-3 max-w-xl text-pretty text-[15px] leading-relaxed text-muted">{tool.body}</p>
        <ul className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
          {tool.points.map((pt) => (
            <li key={pt} className="flex items-center gap-2">
              <Check className="size-4 shrink-0 text-subtle" /> {pt}
            </li>
          ))}
        </ul>
        <span className="mt-7 inline-flex h-10 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg transition-colors group-hover:bg-accent-hover">
          {tool.cta} <ArrowRight className="size-4" />
        </span>
      </div>
      <ClipsMock />
    </Link>
  );
}

function ToolCard({ tool }: { tool: CatalogTool }) {
  return (
    <Link
      href={tool.href}
      className={`group flex flex-col rounded-2xl border border-line bg-elev p-6 transition-colors ${tool.tone.ring}`}
    >
      <ToolTile tool={tool} />
      <h3 className="mt-5 text-lg font-medium">{tool.name}</h3>
      <p className="text-sm text-muted">{tool.tagline}</p>
      <p className="mt-3 text-pretty text-[15px] leading-relaxed text-muted">{tool.body}</p>
      <ul className="mt-4 grid gap-1.5 text-sm">
        {tool.points.map((pt) => (
          <li key={pt} className="flex items-center gap-2">
            <Check className="size-3.5 shrink-0 text-subtle" /> {pt}
          </li>
        ))}
      </ul>
      <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-medium transition-colors group-hover:text-accent-ink">
        {tool.cta} <ArrowRight className="size-4" />
      </span>
    </Link>
  );
}

/** The tools: the main one (AI Clips) big on top, the others below. `exclude` leaves the current tool out. */
export function ToolsShowcase({
  exclude,
  eyebrow = "The tools",
  title = "One studio, from long video to ready-to-post Shorts",
}: {
  exclude?: ToolId;
  eyebrow?: string;
  title?: string;
}) {
  const featured = FEATURED.id !== exclude ? FEATURED : null;
  const others = SECONDARY.filter((t) => t.id !== exclude);
  return (
    <section id="tools" className="mx-auto max-w-6xl scroll-mt-24 px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow={eyebrow} title={title} />
      {featured && (
        <div className="mt-10">
          <FeaturedCard tool={featured} />
        </div>
      )}
      {featured && others.length > 0 && <p className="mt-10 text-sm text-subtle">More free tools</p>}
      <div className={`grid gap-4 sm:grid-cols-2 ${others.length === 3 ? "lg:grid-cols-3" : others.length >= 4 ? "lg:grid-cols-4" : ""} ${featured ? "mt-3" : "mt-10"}`}>
        {others.map((t) => (
          <ToolCard key={t.id} tool={t} />
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {UPCOMING.map((u) => (
          <div key={u.name} className="flex min-w-0 items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm">
            <span className="font-mono text-[11px] text-subtle">Soon</span>
            <span className="shrink-0 font-medium">
              {SITE.name} {u.name}
            </span>
            <span className="truncate text-muted">{u.body}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The creator workflow: each tool hands its video to the next, no re-uploading. */
export function Workflow() {
  const steps: Record<ToolId, string> = {
    download: "Paste a link. Save it in HD, or send it straight on.",
    clips: "AI picks the moments worth posting and scores them.",
    reframe: "Every clip goes 9:16 with the speaker in frame.",
    captions: "Accurate, animated captions in your language.",
    compress: "Small enough for WhatsApp, Discord or email, still sharp.",
  };
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow="How it fits together" title="From link to Shorts without re-uploading" />
      <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {WORKFLOW.map((id, i) => {
          const t = toolById(id);
          const Icon = TOOL_ICONS[id];
          return (
            <li key={id} className="relative">
              <Link
                href={t.href}
                className={`group flex h-full flex-col rounded-2xl border bg-elev p-5 transition-colors ${t.tone.ring} ${t.featured ? "border-line-strong" : "border-line"}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs tabular-nums text-subtle">{String(i + 1).padStart(2, "0")}</span>
                  <Icon className={`size-[18px] ${t.featured ? "text-accent-ink" : "text-subtle"}`} />
                </div>
                <h3 className="mt-6 font-medium">{t.name}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{steps[id]}</p>
              </Link>
              {i < WORKFLOW.length - 1 && (
                <ChevronRight
                  aria-hidden
                  className="absolute -right-2.5 top-1/2 z-10 hidden size-5 -translate-y-1/2 rounded-full border border-line bg-bg p-0.5 text-subtle lg:block"
                />
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-5 max-w-2xl text-pretty text-sm leading-relaxed text-muted">
        Every result has a button for the next step: a downloaded video opens in AI Clips or Reframe, a clip opens in the caption editor
        with its words already there, and any finished video can be compressed for WhatsApp, Discord or email in one tap.
      </p>
    </section>
  );
}

/* --------------------------------------------------------------------- tips */

export function Tips({ tips }: { tips: { title: string; body: string }[] }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <div className="grid gap-4 md:grid-cols-3">
        {tips.map((t) => (
          <div key={t.title} className="rounded-2xl border border-line bg-elev p-6">
            <h3 className="font-medium">{t.title}</h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{t.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------- faq */

export function FaqSection({ faqs, title = "Questions, answered" }: { faqs: Faq[]; title?: string }) {
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow="FAQ" title={title} />
      <div className="mt-10 divide-y divide-line border-y border-line">
        {faqs.map((f) => (
          <details key={f.q} className="group">
            <summary className="flex cursor-pointer items-center justify-between gap-4 py-5 font-medium transition-colors hover:text-accent-ink">
              {f.q}
              <ChevronDown className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-180" />
            </summary>
            <p className="-mt-1 max-w-2xl pb-5 text-[15px] leading-relaxed text-muted">{f.a}</p>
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
  /** kept for the page data; the headline is set in one colour */
  highlight: string;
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
