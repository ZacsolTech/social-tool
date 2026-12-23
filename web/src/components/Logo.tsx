import Link from "next/link";
import { SITE } from "@/lib/site";

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
      <defs>
        <clipPath id="kly-oct-clip">
          <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" />
        </clipPath>
      </defs>
      <g clipPath="url(#kly-oct-clip)">
        <polygon points="0,0 64,0 0,64" fill="var(--accent-hover)" />
        <polygon points="64,0 64,64 0,64" fill="#1b1415" />
      </g>
      <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" stroke="var(--gold)" strokeWidth="1.2" opacity="0.6" />
      <path d="M22.5 12H41.5L52 22.5V41.5L41.5 52H22.5L12 41.5V22.5L22.5 12Z" stroke="var(--gold)" strokeWidth="1.4" opacity="0.78" />
      <rect x="20" y="18" width="6.5" height="28" rx="3.25" fill="#fff9f5" />
      <path d="M29 32L40.5 20.5C41.8 19.2 44 20.1 44 22V26.5L34.5 36L29 32Z" fill="#fff9f5" />
      <path d="M29 32L34.5 28L44 37.5V42C44 43.9 41.8 44.8 40.5 43.5L29 32Z" fill="var(--gold)" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-fg" aria-label={`${SITE.name} home`}>
      <LogoMark />
      <span className="text-[17px] tracking-[-0.03em]">
        {SITE.name.toLowerCase()}
        <span className="text-gold">.</span>
      </span>
    </Link>
  );
}
