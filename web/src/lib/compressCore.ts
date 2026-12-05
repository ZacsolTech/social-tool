/** Video Compressor: pure helpers (no React, no fetch) so they can be unit-tested with node --test. */

export type CompressMode = "size" | "quality";
export type CompressQuality = "high" | "balanced" | "small";
export type Codec = "h264" | "h265";

export type CompressSettings = {
  preset: string; // a preset id, or "custom"
  mode: CompressMode; // custom only
  target_mb: number; // custom size mode
  quality: CompressQuality;
  resolution: number | null; // short-side cap, null = keep
  fps: number | null; // cap, null = keep
  mute: boolean;
  codec: Codec;
};

export type Preset = {
  id: string;
  label: string;
  hint: string;
  group: "send" | "post";
  mode: CompressMode;
  target_mb?: number;
  crf?: number;
  max_short?: number;
  max_fps?: number;
};

export type Plan = {
  mode: CompressMode;
  width: number;
  height: number;
  fps: number;
  fps_changed: boolean;
  scaled: boolean;
  video_kbps: number | null;
  crf: number | null;
  maxrate_kbps: number | null;
  audio_kbps: number;
  audio_channels: number;
  target_bytes: number | null;
  estimate_bytes: number;
  x264_preset: string;
  passes: number;
  codec: Codec;
};

export const DEFAULT_SETTINGS: CompressSettings = {
  preset: "whatsapp",
  mode: "size",
  target_mb: 25,
  quality: "balanced",
  resolution: null,
  fps: null,
  mute: false,
  codec: "h264",
};

/** Quick picks for the custom size, the limits people actually hit. */
export const SIZE_CHIPS = [8, 10, 16, 25, 50, 100];

export const RESOLUTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "Original" },
  { value: 2160, label: "4K" },
  { value: 1440, label: "1440p" },
  { value: 1080, label: "1080p" },
  { value: 720, label: "720p" },
  { value: 480, label: "480p" },
  { value: 360, label: "360p" },
];

export const FPS_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: "Original" },
  { value: 60, label: "60" },
  { value: 30, label: "30" },
  { value: 24, label: "24" },
];

export const QUALITY_OPTIONS: { id: CompressQuality; label: string; hint: string }[] = [
  { id: "high", label: "Best quality", hint: "Bigger file, nearly identical" },
  { id: "balanced", label: "Balanced", hint: "Looks the same on a phone" },
  { id: "small", label: "Smallest", hint: "Smallest file, slight softness" },
];

/** "1.2 MB", "850 KB", "2.4 GB": decimal units, the way phones and apps show file sizes and limits. */
export function formatSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1_000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1_000)} KB`;
  if (bytes < 1_000_000_000) {
    const mb = bytes / 1_000_000;
    return `${mb >= 100 ? Math.round(mb) : mb >= 10 ? mb.toFixed(1).replace(/\.0$/, "") : mb.toFixed(1)} MB`;
  }
  return `${(bytes / 1_000_000_000).toFixed(2).replace(/0$/, "")} GB`;
}

/** How much smaller, in whole percent (0 when it didn't shrink). */
export function savedPercent(before: number | null | undefined, after: number | null | undefined): number {
  if (!before || after == null || after >= before) return 0;
  return Math.min(99, Math.round((1 - after / before) * 100));
}

/** The new size as a share of the original: "2.6%", "0.4%", "48%", "115%". Null when the original size is unknown. */
export function percentOfOriginal(before: number | null | undefined, after: number | null | undefined): string | null {
  if (!before || after == null) return null;
  const p = (after / before) * 100;
  if (p < 0.1) return "<0.1%";
  return `${p < 10 ? Math.round(p * 10) / 10 : Math.round(p)}%`;
}

/** "10×" smaller, for big wins; null when under 2×. */
export function ratioLabel(before: number | null | undefined, after: number | null | undefined): string | null {
  if (!before || !after) return null;
  const r = before / after;
  return r >= 2 ? `${r >= 10 ? Math.round(r) : r.toFixed(1).replace(/\.0$/, "")}× smaller` : null;
}

/** "720p" from a width × height (the shorter side, so portrait 720×1280 is 720p too). */
export function resolutionLabel(w: number, h: number): string {
  const s = Math.min(w, h);
  if (s >= 2100) return "4K";
  if (s >= 1400) return "1440p";
  return `${s}p`;
}

/** What a preset card promises, in two words. */
export function presetBadge(p: Preset): string {
  if (p.mode === "size" && p.target_mb) return `≤ ${p.target_mb} MB`;
  if (p.max_short) return p.max_short >= 2100 ? "Up to 4K" : `${p.max_short}p`;
  return "High quality";
}

/** One line describing what will happen, for under the estimate. */
export function describePlan(p: Plan): string {
  const parts = [`${resolutionLabel(p.width, p.height)} (${p.width}×${p.height})`, `${Math.round(p.fps * 100) / 100} fps`];
  parts.push(p.codec === "h265" ? "H.265" : "H.264");
  if (p.mode === "size") parts.push("2-pass");
  parts.push(p.audio_kbps ? `${p.audio_kbps} kbps ${p.audio_channels === 1 ? "mono" : "stereo"} sound` : "no sound");
  return parts.join(" · ");
}

/** Settings as sent to the API: custom-only fields only when they matter (stable for caching the estimate). */
export function settingsBody(s: CompressSettings): CompressSettings {
  return { ...s, target_mb: Math.round(s.target_mb * 100) / 100 };
}

export function settingsKey(s: CompressSettings): string {
  return JSON.stringify(settingsBody(s));
}

/** A typed size ("16", "16mb", "1.5 GB", "800kb") in MB, or null if it isn't one. */
export function parseSizeMB(input: string): number | null {
  const m = input.trim().toLowerCase().replace(",", ".").match(/^(\d+(?:\.\d+)?)\s*(kb|k|mb|m|gb|g)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2] ?? "mb";
  const mb = unit.startsWith("k") ? n / 1000 : unit.startsWith("g") ? n * 1000 : n;
  return Math.round(mb * 100) / 100;
}

/** The output name a preset gives, so the page can show it before compressing. */
export function presetLabel(s: CompressSettings, presets: Preset[]): string {
  if (s.preset !== "custom") return presets.find((p) => p.id === s.preset)?.label ?? s.preset;
  return s.mode === "size" ? `Under ${s.target_mb} MB` : `Custom (${QUALITY_OPTIONS.find((q) => q.id === s.quality)?.label ?? s.quality})`;
}

/** Will this preset produce something worth it? Warn before compressing a video that's already under a size limit. */
export function alreadyUnder(sourceBytes: number | null | undefined, s: CompressSettings, presets: Preset[]): boolean {
  if (!sourceBytes) return false;
  const p = presets.find((x) => x.id === s.preset);
  const target = s.preset === "custom" ? (s.mode === "size" ? s.target_mb : null) : p?.mode === "size" ? (p.target_mb ?? null) : null;
  return target != null && sourceBytes <= target * 1_000_000;
}
