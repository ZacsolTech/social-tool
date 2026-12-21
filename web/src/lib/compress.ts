/** Client for the Video Compressor API (backend/app/compress/api.py). Uploads reuse the shared chunked uploader. */

import { ApiError } from "./api";
import type { CompressSettings, Plan, Preset } from "./compressCore";
import { settingsBody } from "./compressCore";
import { COMPRESS_SLUG } from "./compressTools";
import { type MediaInfo, writeSession } from "./reframe";

export type CompressConfig = {
  presets: Preset[];
  resolutions: number[];
  max_upload_mb: number;
  chunk_mb: number;
  max_duration_sec: number;
  max_target_mb: number;
  allow_links: boolean;
  ttl_hours: number;
};

export type CompressState = "queued" | "importing" | "compressing" | "done" | "error" | "cancelled";
export const ACTIVE: CompressState[] = ["queued", "importing", "compressing"];

export type CompressJob = {
  id: string;
  state: CompressState;
  stage: string;
  progress: number;
  eta: number | null;
  queue_position: number | null;
  error: string | null;
  min_mb?: number;
  settings: CompressSettings;
  trim: [number, number | null];
  title: string;
  source: { type: SourceType; url: string; size: number | null };
  info: MediaInfo | null;
  plan: Plan | null;
  note: "already_small" | "not_smaller" | null;
  version: number;
  output: { size: number; name: string; width: number; height: number; duration: number; copied: boolean; url: string } | null;
};

export type SourceType = "upload" | "link" | "reframe" | "captions" | "clip" | "split";
export type CompressSource =
  | { type: "upload"; id: string }
  | { type: "link"; token: string; index: number }
  | { type: "reframe"; id: string; aspect: string }
  | { type: "captions"; id: string }
  | { type: "clip"; id: string; clip: string }
  | { type: "split"; id: string; part: number };

/** What the plan endpoint needs to know about a video. */
export type PlanInfo = { duration: number; width: number; height: number; fps?: number; has_audio?: boolean; size?: number | null };
export type PlanResult = { ok: true; plan: Plan; min_mb: number } | { ok: false; error: string; min_mb: number | null };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init }).catch(() => {
    throw new ApiError("Can't reach the server. Check your connection and try again.");
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const d = body?.detail;
    throw new ApiError(
      typeof d === "string" ? d : res.status === 429 ? "Too many requests. Please wait a minute." : "Something went wrong. Please try again.",
    );
  }
  return body as T;
}

const post = (body: unknown, signal?: AbortSignal): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

let configPromise: Promise<CompressConfig> | null = null;
export function getCompressConfig(): Promise<CompressConfig> {
  configPromise ??= call<CompressConfig>("/api/compress/config").catch((e) => {
    configPromise = null;
    throw e;
  });
  return configPromise;
}

export function previewPlan(info: PlanInfo, settings: CompressSettings, trim: { start: number; end: number | null }, signal?: AbortSignal): Promise<PlanResult> {
  return call<PlanResult>(
    "/api/compress/plan",
    post({ info: { fps: 30, has_audio: true, ...info, size: info.size ?? null }, settings: settingsBody(settings), trim_start: trim.start, trim_end: trim.end }, signal),
  );
}

export function createCompressJob(source: CompressSource, settings: CompressSettings, trim: { start: number; end: number | null }, title?: string) {
  return call<CompressJob>("/api/compress/jobs", post({ source, settings: settingsBody(settings), trim_start: trim.start, trim_end: trim.end, title }));
}

export const getCompressJob = (id: string) => call<CompressJob>(`/api/compress/jobs/${id}`);

export const rerunCompress = (id: string, settings: CompressSettings) =>
  call<CompressJob>(`/api/compress/jobs/${id}/run`, post({ settings: settingsBody(settings) }));

export const cancelCompress = (id: string, remove = false) =>
  call<CompressJob | { ok: true }>(`/api/compress/jobs/${id}${remove ? "?remove=true" : ""}`, { method: "DELETE" });

/* --------------------------------------------------------------- handoffs */

/** Another tool hands its result over ("Compress for WhatsApp"): through sessionStorage, read once. */
export type CompressHandoff =
  | { kind: "link"; token: string; index: number; title: string; thumbnail: string | null; duration: number | null; width: number | null; height: number | null }
  | { kind: "reframe"; job: string; aspect: string; title: string; url: string }
  | { kind: "captions"; job: string; title: string; url: string }
  | { kind: "clip"; job: string; clip: string; title: string; url: string }
  | { kind: "split"; job: string; part: number; title: string; url: string };

export const COMPRESS_HANDOFF_KEY = "klyprima:compress-source";
export const COMPRESS_JOB_KEY = "klyprima:compress-job";
export const COMPRESS_PRESET_KEY = "klyprima:compress-preset";

/** Open the compressor with this video (other tools' "Compress" buttons). */
export function compressHref(handoff: CompressHandoff): string {
  writeSession(COMPRESS_HANDOFF_KEY, handoff);
  return `/${COMPRESS_SLUG}?from=${handoff.kind}`;
}
