import { ArrowRight, Check } from "lucide-react";
import { ClipFrame, type ClipFrameProps } from "./ClipFrame";
import { SectionHeading } from "./sections";

/* ------------------------------------------------------------- trust row */

const TRUST_ITEMS = ["No watermark", "No sign-up", "40+ languages", "Up to 90 min", "Auto-deleted in 24h"];

export function TrustRow() {
  return (
    <ul className="mx-auto mt-4 flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-subtle">
      {TRUST_ITEMS.map((item) => (
        <li key={item} className="inline-flex items-center gap-1.5">
          <Check className="size-3.5 text-ok" aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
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

export function ClipsDemo() {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 sm:pt-16">
      <SectionHeading eyebrow="How it looks" title="Transcript in, scored clips out" />
      <div className="mt-6 grid gap-6 rounded-2xl border border-line bg-elev p-4 shadow-card sm:p-6 lg:grid-cols-[1fr_1.12fr] lg:items-start lg:gap-8">
        <div className="rounded-xl border border-line bg-bg p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
            <p className="text-sm font-semibold">Timed transcript</p>
            <span className="rounded-md border border-line bg-elev px-2 py-0.5 font-mono text-[11px] tabular-nums text-subtle">12:04 → 12:25</span>
          </div>
          <ol className="mt-3 space-y-1.5">
            {DEMO_LINES.map((l) => (
              <li
                key={l.t}
                className={`flex gap-3 rounded-lg border-l-2 py-2 pl-3 pr-2.5 text-sm leading-snug ${
                  l.pick ? "border-accent bg-accent-soft/80 font-medium text-fg" : "border-transparent text-muted"
                }`}
              >
                <span className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-subtle">{l.t}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="grid grid-cols-3 items-start gap-3 sm:gap-4">
          {DEMO_CLIPS.map((c) => (
            <div key={c.score} className="min-w-0">
              <ClipFrame {...c} />
              <p className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug sm:text-sm">{c.title}</p>
              <dl className="mt-2 grid grid-cols-4 gap-1 rounded-lg border border-line bg-bg p-1.5 text-center text-[10px] text-subtle sm:text-[11px]">
                {["Hook", "Flow", "Value", "Share"].map((k, j) => (
                  <div key={k}>
                    <dt className="truncate">{k}</dt>
                    <dd className="font-mono font-medium tabular-nums text-fg">{c.scores[j]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- closing call to action */

export function ClosingCta({ href, label, title, body }: { href: string; label: string; title: string; body: string }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 sm:pt-16">
      <div className="grid gap-6 rounded-2xl border border-line bg-elev px-6 py-10 shadow-card sm:px-10 sm:py-12 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <h2 className="max-w-2xl text-balance text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">{title}</h2>
          <p className="mt-2.5 max-w-xl text-pretty text-muted sm:text-base">{body}</p>
        </div>
        <div className="flex flex-col items-start gap-3 md:items-end">
          <a
            href={href}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-fg shadow-xs transition-colors hover:bg-accent-hover active:scale-[0.98]"
          >
            {label} <ArrowRight className="size-4" />
          </a>
        </div>
      </div>
    </section>
  );
}
