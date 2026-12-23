import { ArrowRight, Check } from "lucide-react";

export { ClipsDemo } from "./ClipsDemo";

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
