import { ArrowRight, BadgeCheck, Languages, ShieldCheck, Timer, UserX } from "lucide-react";
import { SITE } from "@/lib/site";
import { ClipFrame, type ClipFrameProps } from "./ClipFrame";
import { SectionHeading } from "./sections";

/* ------------------------------------------------------------- trust row */

/** Plain facts under the main tool. Every item is true of the service (no invented numbers). */
export function TrustRow() {
  const items = [
    { icon: BadgeCheck, text: "No watermark" },
    { icon: UserX, text: "No sign-up" },
    { icon: Languages, text: "40+ languages" },
    { icon: Timer, text: "Videos up to 90 min" },
    { icon: ShieldCheck, text: "Deleted within 24 h" },
  ];
  return (
    <ul className="mx-auto mt-5 flex max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
      {items.map((it) => (
        <li key={it.text} className="inline-flex items-center gap-2">
          <it.icon className="size-4 text-subtle" /> {it.text}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------- use cases */

const USE_CASES = [
  "Podcasts",
  "Interviews",
  "Livestreams",
  "Lectures",
  "Webinars",
  "Islamic talks",
  "Vlogs",
  "Gaming",
  "Sports talk",
  "Online courses",
  "News shows",
  "Motivational talks",
  "Product demos",
  "Urdu & Hindi shows",
];

/** What people clip, as one quiet line. */
export function UseCaseMarquee() {
  return (
    <section aria-label="What creators clip" className="mx-auto max-w-6xl px-4 pt-16 sm:px-6">
      <div className="flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-baseline sm:gap-8">
        <p className="shrink-0 text-sm text-subtle">Made for every kind of long video</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted">
          {USE_CASES.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- the demo */

const DEMO_LINES = [
  { t: "12:04", text: "So the question everyone asks me is how to start saving.", pick: false },
  { t: "12:09", text: "Nobody tells you this, but saving isn't about what's left.", pick: true },
  { t: "12:14", text: "You save twenty percent the day you get paid. First.", pick: true },
  { t: "12:19", text: "That one change made me debt free in three years.", pick: true },
  { t: "12:25", text: "Anyway, let's take a quick break and come back.", pick: false },
];

const DEMO_CLIPS: (ClipFrameProps & { title: string; scores: number[] })[] = [
  { score: 94, title: "Nobody tells you this about saving", hook: "Nobody tells you this", caption: "saving isn't about what's left", hot: "saving", range: "12:09 → 12:41", light: "amber", played: 0.62, scores: [96, 91, 92, 90] },
  { score: 88, title: "Debt free in 3 years", hook: "Debt free in 3 years", caption: "that one change made me", hot: "change", range: "12:19 → 12:52", light: "rose", played: 0.35, scores: [90, 87, 88, 84] },
  { score: 81, title: "Save first, spend later", hook: "Save first", caption: "the day you get paid", hot: "paid", range: "12:14 → 12:38", light: "slate", played: 0.18, scores: [82, 84, 80, 76] },
];

/** How AI Clips works, as a still: the timed transcript, the lines it picked, and the clips it cut from them. */
export function ClipsDemo() {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <SectionHeading eyebrow="See it work" title="It reads your video like an editor, then cuts the moments that travel" />
      <div className="mt-10 grid gap-6 rounded-[20px] border border-line bg-elev p-4 shadow-card sm:p-6 lg:grid-cols-[1fr_1.1fr] lg:items-start lg:gap-8">
        <div className="rounded-xl border border-line bg-bg p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium">Transcript, every word timed</p>
            <span className="font-mono text-[11px] tabular-nums text-subtle">12:04 → 12:25</span>
          </div>
          <ol className="mt-4 space-y-1">
            {DEMO_LINES.map((l) => (
              <li
                key={l.t}
                className={`flex gap-3 rounded-lg border-l-2 py-2 pl-3 pr-2 text-[15px] leading-snug ${l.pick ? "border-accent bg-accent-soft/50 text-fg" : "border-transparent text-muted"}`}
              >
                <span className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-subtle">{l.t}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs leading-relaxed text-subtle">
            Each candidate is scored on hook, flow, value and shareability, then cut on full sentences, never mid-word.
          </p>
        </div>
        <div className="grid grid-cols-3 items-start gap-3 sm:gap-4">
          {DEMO_CLIPS.map((c) => (
            <div key={c.score} className="min-w-0">
              <ClipFrame {...c} />
              <p className="mt-1 line-clamp-2 text-xs font-medium leading-snug sm:text-sm">{c.title}</p>
              <dl className="mt-2 grid grid-cols-4 gap-1 text-[11px] text-subtle">
                {["Hook", "Flow", "Value", "Share"].map((k, j) => (
                  <div key={k}>
                    <dt className="truncate">{k}</dt>
                    <dd className="font-mono tabular-nums text-fg">{c.scores[j]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-xs text-subtle">Example of the result. Your clips, titles and scores come from your own video.</p>
    </section>
  );
}

/* ------------------------------------------------------------- closing call to action */

export function ClosingCta({ href, label, title, body }: { href: string; label: string; title: string; body: string }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
      <div className="grid gap-8 rounded-[20px] border border-line bg-elev px-6 py-10 shadow-card sm:px-10 sm:py-12 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <h2 className="max-w-2xl text-balance text-3xl font-medium tracking-[-0.02em] sm:text-4xl">{title}</h2>
          <p className="mt-3 max-w-xl text-pretty text-muted sm:text-lg">{body}</p>
        </div>
        <div className="flex flex-col items-start gap-3 md:items-end">
          <a
            href={href}
            className="inline-flex h-12 items-center gap-2 rounded-lg bg-accent px-5 text-base font-medium text-accent-fg transition-colors hover:bg-accent-hover active:scale-[0.98]"
          >
            {label} <ArrowRight className="size-4" />
          </a>
          <p className="text-xs text-subtle">Free · No watermark · No sign-up · {SITE.name}</p>
        </div>
      </div>
    </section>
  );
}
