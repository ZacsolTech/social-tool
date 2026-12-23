/** Client for the Video Splitter API (backend/app/split/api.py). Uploads reuse the shared chunked uploader. */

import { ApiError } from "./api";
import { type MediaInfo, writeSession } from "./reframe";
import type { Pause, SplitMode, SplitOutput } from "./splitCore";
import { SPLIT_SLUG } from "./splitTools";

export type SplitConfig = {
  max_upload_mb: number;
  chunk_mb: number;
  max_duration_sec: number;
  precise_max_sec: number;
  max_parts: number;
  min_part_sec: number;
  scenes_max_sec: number;
  allow_links: boolean;
  ttl_hours: number;
};

export type SplitState = "queued" | "importing" | "preparing" | "ready" | "splitting" | "done" | "error" | "cancelled";
export const ACTIVE: SplitState[] = ["queued", "importing", "preparing", "splitting"];

export type Filmstrip = { url: string; count: number; cols: number; rows: number; tile_w: number; tile_h: number; interval: number };

export type SplitPart = {
  index: number;
  name: string;
  start: number;
  end: number;
  duration: number;
  state: "queued" | "working" | "done" | "error";
  error: string | null;
  file_name: string;
  size: number | null;
  width: number | null;
  height: number | null;
  url: string | null;
  thumb: string | null;
};

export type SplitJob = {
  id: string;
  state: SplitState;
  task: "prepare" | "split";
  stage: string;
  progress: number;
  eta: number | null;
  queue_position: number | null;
  error: string | null;
  note: string | null;
  title: string;
  prepared: boolean;
  fast_ok: boolean;
  info: MediaInfo | null;
  source: { type: "upload" | "link"; url: string };
  filmstrip: Filmstrip | null;
  analysis_rev: number;
  scenes: { state: "none" | "queued" | "running" | "done" | "skipped" | "error"; progress: number; max_sec: number };
  segments: { start: number; end: number; name: string }[];
  mode: SplitMode;
  output: SplitOutput;
  version: number;
  parts: SplitPart[];
  zip: { url: string; count: number; size: number } | null;
};

export type Analysis = { rev: number; keyframes: number[]; peaks: number[]; pauses: Pause[]; scenes: number[] | null; has_audio: boolean };

export type SplitSource = { type: "upload"; id: string } | { type: "link"; token: string; index: number };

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

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

let configPromise: Promise<SplitConfig> | null = null;
export function getSplitConfig(): Promise<SplitConfig> {
  configPromise ??= call<SplitConfig>("/api/split/config").catch((e) => {
    configPromise = null;
    throw e;
  });
  return configPromise;
}

export const createSplitJob = (source: SplitSource, title?: string) => call<SplitJob>("/api/split/jobs", post({ source, title }));
export const getSplitJob = (id: string) => call<SplitJob>(`/api/split/jobs/${id}`);
export const getAnalysis = (id: string) => call<Analysis>(`/api/split/jobs/${id}/analysis`);
export const runSplit = (id: string, segments: { start: number; end: number; name: string }[], mode: SplitMode, output: SplitOutput) =>
  call<SplitJob>(`/api/split/jobs/${id}/split`, post({ segments, mode, output }));
export const cancelSplit = (id: string, remove = false) =>
  call<SplitJob | { ok: true }>(`/api/split/jobs/${id}${remove ? "?remove=true" : ""}`, { method: "DELETE" });

/* --------------------------------------------------------------- handoffs + session */

/** The downloader hands a link over ("Split it into parts"), through sessionStorage, read once. */
export type SplitHandoff = { kind: "link"; token: string; index: number; title: string; thumbnail: string | null; duration: number | null; width: number | null; height: number | null };

export const SPLIT_HANDOFF_KEY = "klyprima:split-source";
export const SPLIT_JOB_KEY = "klyprima:split-job";
/** The editor's unsaved cuts, per project, so a reload doesn't lose them. */
export const draftKey = (jobId: string) => `klyprima:split-draft:${jobId}`;

/** Open a link in the splitter; `slug` picks a landing page whose preset cuts it automatically. */
export function splitHref(handoff: SplitHandoff, slug: string = SPLIT_SLUG): string {
  writeSession(SPLIT_HANDOFF_KEY, handoff);
  return `/${slug}?from=link`;
}
