import Link from "next/link";
import { ToolTile } from "@/components/ToolIcon";
import { TOOLS } from "@/lib/catalog";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-24 text-center sm:py-32">
      <p className="inline-flex rounded-full border border-line bg-elev px-3 py-1 font-mono text-xs font-medium text-subtle">404</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-[-0.025em]">This page doesn&apos;t exist</h1>
      <p className="mt-2 text-muted">Maybe the link was mistyped. Every tool is one click away.</p>
      <div className="mt-10 grid gap-3 text-left sm:grid-cols-2">
        {TOOLS.map((t) => (
          <Link key={t.id} href={t.href} className="flex items-center gap-3.5 rounded-2xl border border-line bg-elev p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong">
            <ToolTile tool={t} />
            <span>
              <span className="block font-semibold tracking-tight text-fg">{t.name}</span>
              <span className="block text-sm text-muted">{t.tagline}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
