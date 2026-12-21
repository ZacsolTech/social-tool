"use client";

import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FEATURED, TOOLS, toolOfSlug } from "@/lib/catalog";

/** Phone menu: a button that opens every tool with its pages. */
export function MobileMenu() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((v) => !v)}
        className="grid size-9 place-items-center rounded-lg border border-line text-muted transition-colors hover:text-fg md:hidden"
      >
        {open ? <X className="size-4" /> : <Menu className="size-4" />}
      </button>
      {open &&
        createPortal(
          <div
            id="mobile-menu"
            className="animate-in fixed inset-x-0 bottom-0 top-14 z-30 overflow-y-auto border-t border-line bg-elev px-4 pb-10 pt-2 sm:top-16 md:hidden"
          >
            <nav aria-label="Tools" className="divide-y divide-line border-b border-line">
              {TOOLS.map((t) => (
                <details key={t.id} open={t.featured} className="group">
                  <summary className="flex cursor-pointer items-center gap-3 py-4">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{t.name}</span>
                      <span className="block text-sm text-muted">{t.tagline}</span>
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="pb-4">
                    <Link
                      href={t.href}
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink"
                    >
                      {t.cta} <ArrowRight className="size-4" />
                    </Link>
                    <ul className="mt-2 grid grid-cols-2 gap-x-4 text-sm">
                      {t.pages.map((p) => (
                        <li key={p.href}>
                          <Link href={p.href} onClick={() => setOpen(false)} className="block truncate py-1.5 text-muted hover:text-fg">
                            {p.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              ))}
            </nav>
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              {[
                ["/blog", "Blog"],
                ["/about", "About"],
                ["/contact", "Contact"],
                ["/privacy", "Privacy"],
                ["/terms", "Terms"],
              ].map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  className="hover:text-fg"
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The tools as clean header links, with an active pill for the current section. */
export function NavLinks() {
  const path = usePathname();
  const current = toolOfSlug(path.replace(/^\//, "")) ?? (path === "/" ? "clips" : null);
  return (
    <>
      {TOOLS.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={current === t.id ? "page" : undefined}
          className="inline-flex h-8 items-center rounded-lg px-3 text-muted transition-colors hover:bg-raised/80 hover:text-fg aria-[current=page]:bg-raised aria-[current=page]:font-medium aria-[current=page]:text-fg"
        >
          {t.short}
        </Link>
      ))}
      <Link
        href="/blog"
        aria-current={path.startsWith("/blog") ? "page" : undefined}
        className="inline-flex h-8 items-center rounded-lg px-3 text-muted transition-colors hover:bg-raised/80 hover:text-fg aria-[current=page]:bg-raised aria-[current=page]:font-medium aria-[current=page]:text-fg"
      >
        Blog
      </Link>
    </>
  );
}

/** The primary header button: the main tool, always one tap away. */
export function MobileFeatured() {
  const t = FEATURED;
  return (
    <Link
      href={t.href}
      className="inline-flex h-8 items-center whitespace-nowrap rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg shadow-xs transition-colors hover:bg-accent-hover"
    >
      Try {t.name}
    </Link>
  );
}
