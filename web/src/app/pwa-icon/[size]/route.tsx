import { ImageResponse } from "next/og";

const SIZES = ["192", "512", "maskable-512", "apple-180"] as const;

export function generateStaticParams() {
  return SIZES.map((size) => ({ size }));
}

/** PNG app icons for the PWA manifest / iOS home screen, generated at build time. */
export async function GET(_req: Request, ctx: RouteContext<"/pwa-icon/[size]">) {
  const { size } = await ctx.params;
  if (!SIZES.includes(size as (typeof SIZES)[number])) return new Response("Not found", { status: 404 });
  const px = size === "apple-180" ? 180 : size === "192" ? 192 : 512;
  const maskable = size.startsWith("maskable") || size.startsWith("apple");
  const inner = maskable ? px * 0.72 : px;
  return new ImageResponse(
    (
      <div style={{ width: px, height: px, display: "flex", alignItems: "center", justifyContent: "center", background: maskable ? "#171213" : "transparent" }}>
        <svg width={inner} height={inner} viewBox="0 0 64 64" fill="none">
          <defs>
            <clipPath id="pwa-oct">
              <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" />
            </clipPath>
          </defs>
          <g clipPath="url(#pwa-oct)">
            <polygon points="0,0 64,0 0,64" fill="#A62639" />
            <polygon points="64,0 64,64 0,64" fill="#1B1415" />
          </g>
          <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" stroke="#D9AE62" strokeWidth="1.2" opacity="0.6" />
          <path d="M22.5 12H41.5L52 22.5V41.5L41.5 52H22.5L12 41.5V22.5L22.5 12Z" stroke="#D9AE62" strokeWidth="1.4" opacity="0.78" />
          <rect x="20" y="18" width="6.5" height="28" rx="3.25" fill="#FFF9F5" />
          <path d="M29 32L40.5 20.5C41.8 19.2 44 20.1 44 22V26.5L34.5 36L29 32Z" fill="#FFF9F5" />
          <path d="M29 32L34.5 28L44 37.5V42C44 43.9 41.8 44.8 40.5 43.5L29 32Z" fill="#D9AE62" />
        </svg>
      </div>
    ),
    { width: px, height: px },
  );
}
