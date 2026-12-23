import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

export const alt = `${SITE.name} AI Clips: turn long videos into Shorts, free`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const TOOLS = ["AI Clips", "Captions", "Reframe", "Downloader", "Compressor", "Splitter"];

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: "#0f1014", color: "#f4f4f5" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 36, fontWeight: 600 }}>
          <svg width="56" height="56" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#e11d48" />
            <path d="M12 9.5v13l11-6.5-11-6.5Z" fill="#ffffff" />
          </svg>
          {SITE.name}
        </div>
        <div style={{ display: "flex", fontSize: 92, fontWeight: 600, letterSpacing: -3, lineHeight: 1.02 }}>Long videos in, Shorts out</div>
        <div style={{ display: "flex", gap: 32, fontSize: 28, color: "#a1a1aa" }}>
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
