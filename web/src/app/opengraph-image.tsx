import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

export const alt = `${SITE.name} AI Clips: turn long videos into Shorts, free`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const TOOLS = ["AI Clips", "Captions", "Reframe", "Downloader", "Compressor", "Splitter"];

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: "#171213", color: "#f7f2ed" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 38, fontWeight: 600, letterSpacing: -1 }}>
          <svg width="58" height="58" viewBox="0 0 64 64" fill="none">
            <defs>
              <clipPath id="og-oct">
                <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" />
              </clipPath>
            </defs>
            <g clipPath="url(#og-oct)">
              <polygon points="0,0 64,0 0,64" fill="#A62639" />
              <polygon points="64,0 64,64 0,64" fill="#1B1415" />
            </g>
            <path d="M20 6H44L58 20V44L44 58H20L6 44V20L20 6Z" stroke="#D9AE62" strokeWidth="1.2" opacity="0.6" />
            <path d="M22.5 12H41.5L52 22.5V41.5L41.5 52H22.5L12 41.5V22.5L22.5 12Z" stroke="#D9AE62" strokeWidth="1.4" opacity="0.78" />
            <rect x="20" y="18" width="6.5" height="28" rx="3.25" fill="#FFF9F5" />
            <path d="M29 32L40.5 20.5C41.8 19.2 44 20.1 44 22V26.5L34.5 36L29 32Z" fill="#FFF9F5" />
            <path d="M29 32L34.5 28L44 37.5V42C44 43.9 41.8 44.8 40.5 43.5L29 32Z" fill="#D9AE62" />
          </svg>
          <span style={{ display: "flex" }}>
            {SITE.name.toLowerCase()}
            <span style={{ color: "#e0b86e" }}>.</span>
          </span>
        </div>
        <div style={{ display: "flex", fontSize: 92, fontWeight: 600, letterSpacing: -3, lineHeight: 1.02 }}>Long videos in, Shorts out</div>
        <div style={{ display: "flex", gap: 32, fontSize: 28, color: "#c2b4b5" }}>
          {TOOLS.map((t) => (
            <div key={t} style={{ display: "flex" }}>
              {t}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
