import Link from "next/link";
import { TOOLS } from "@/lib/catalog";
import { SITE } from "@/lib/site";
import { Logo } from "./Logo";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6">
        <div className="flex flex-col gap-4 border-b border-line pb-8 md:flex-row md:items-start md:justify-between">
          <div>
            <Logo />
            <p className="mt-3 text-sm text-muted">Free video tools for creators</p>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-subtle">
            {SITE.name} is not affiliated with YouTube, Google, TikTok, Instagram, Meta, X, Reddit, Pinterest or any other platform. Only
            download or edit content you own or have permission to use.
          </p>
        </div>
      </div>
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-10 sm:grid-cols-3 sm:px-6 lg:grid-cols-6">
        {TOOLS.map((t) => (
          <div key={t.id}>
            <h2 className="text-sm font-medium">
              <Link href={t.href} className="transition-colors hover:text-accent-ink">
                {t.name}
              </Link>
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-muted">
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
          <h2 className="text-sm font-medium">Company</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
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
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-subtle sm:px-6">
          © {SITE.year} {SITE.name}
        </p>
      </div>
    </footer>
  );
}
