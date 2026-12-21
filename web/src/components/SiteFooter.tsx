import Link from "next/link";
import { TOOLS } from "@/lib/catalog";
import { SITE } from "@/lib/site";
import { Logo } from "./Logo";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-elev">
      <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
        <div className="flex flex-col gap-4 border-b border-line pb-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="text-sm text-muted">· Free video tools for creators</span>
          </div>
          <p className="max-w-md text-xs text-subtle">
            Not affiliated with YouTube, TikTok, Instagram, Meta, X, Reddit, or Pinterest. Only download or edit content you own or have permission to use.
          </p>
        </div>
      </div>
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-10 sm:grid-cols-4 sm:px-6 lg:grid-cols-7">
        {TOOLS.map((t) => (
          <div key={t.id}>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">
              <Link href={t.href} className="transition-colors hover:text-fg">
                {t.name}
              </Link>
            </h2>
            <ul className="mt-3.5 space-y-2.5 text-sm text-muted">
              {t.pages.map((p) => (
                <li key={p.href}>
                  <Link href={p.href} className="transition-colors hover:text-fg">
                    {p.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">Company</h2>
          <ul className="mt-3.5 space-y-2.5 text-sm text-muted">
            {[
              ["/about", "About"],
              ["/blog", "Blog"],
              ["/contact", "Contact"],
              ["/privacy", "Privacy policy"],
              ["/terms", "Terms of service"],
              ["/dmca", "Copyright & DMCA"],
            ].map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="transition-colors hover:text-fg">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-line bg-bg/50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 text-xs text-subtle sm:px-6">
          <p>© {SITE.year} {SITE.name}</p>
          <p>Files auto-deleted within 24h</p>
        </div>
      </div>
    </footer>
  );
}
