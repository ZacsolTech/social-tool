"use client";

import clsx from "clsx";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  FileVideo,
  Info,
  Link2,
  LoaderCircle,
  RefreshCw,
  Settings2,
  Share2,
  Shrink,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, formatDuration, isExpired } from "@/lib/api";
import {
  ACTIVE,
  COMPRESS_HANDOFF_KEY,
  COMPRESS_JOB_KEY,
  type CompressConfig,
  type CompressHandoff,
  type CompressJob,
  type CompressSource,
  type PlanInfo,
  type PlanResult,
  cancelCompress,
  createCompressJob,
  getCompressConfig,
  getCompressJob,
  previewPlan,
  rerunCompress,
} from "@/lib/compress";
import {
  type CompressSettings,
  DEFAULT_SETTINGS,
  FPS_OPTIONS,
  type Preset,
  QUALITY_OPTIONS,
  RESOLUTIONS,
  SIZE_CHIPS,
  alreadyUnder,
  describePlan,
  formatSize,
  parseSizeMB,
  presetBadge,
  percentOfOriginal,
  presetLabel,
  resolutionLabel,
  savedPercent,
  settingsKey,
} from "@/lib/compressCore";
import type { CompressPreset } from "@/lib/compressTools";
import { type LinkHandoff, type MediaInfo, formatClock, formatEta, parseTime, readSession, uploadFile, writeSession } from "@/lib/reframe";
import { SourcePicker } from "../SourcePicker";

/* ------------------------------------------------------------------ types */

type Meta = { duration: number; width: number; height: number };
type FileSource = { kind: "file"; file: File; url: string; progress: number; uploadId: string | null; info: MediaInfo | null; error: string | null; meta: Meta | null };
type LinkSource = { kind: "link"; link: LinkHandoff };
type ToolSource = { kind: "tool"; handoff: Exclude<CompressHandoff, { kind: "link" }>; meta: Meta | null; size: number | null };
type SourceState = FileSource | LinkSource | ToolSource | null;

const TOOL_NAMES = { reframe: "Smart Reframe", captions: "AI Captions", clip: "AI Clips", split: "Video Splitter" } as const;

function initialSettings(preset?: CompressPreset): CompressSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...(preset?.preset ? { preset: preset.preset } : {}),
    ...(preset?.mode ? { mode: preset.mode } : {}),
    ...(preset?.target_mb ? { target_mb: preset.target_mb } : {}),
    ...(preset?.quality ? { quality: preset.quality } : {}),
  };
}

/** Width, height and length of a video URL, read by the browser (shown and estimated before the upload ends). */
function readMeta(url: string): Promise<Meta | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const done = (m: Meta | null) => {
      v.removeAttribute("src");
      v.load();
      resolve(m);
    };
    v.onloadedmetadata = () =>
      done(Number.isFinite(v.duration) && v.videoWidth ? { duration: v.duration, width: v.videoWidth, height: v.videoHeight } : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    v.src = url;
  });
}

async function headSize(url: string): Promise<number | null> {
  try {
    const r = await fetch(url, { method: "HEAD" });
    const n = Number(r.headers.get("content-length"));
    return r.ok && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ tool */

export function CompressTool({ preset }: { preset?: CompressPreset }) {
  const [config, setConfig] = useState<CompressConfig | null>(null);
  const [settings, setSettings] = useState<CompressSettings>(() => initialSettings(preset));
  const [trim, setTrim] = useState<{ start: number; end: number | null }>({ start: 0, end: null });
  const [source, setSource] = useState<SourceState>(null);
  const [job, setJob] = useState<CompressJob | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const set = useCallback((patch: Partial<CompressSettings>) => setSettings((s) => ({ ...s, ...patch })), []);

  useEffect(() => {
    getCompressConfig().then(setConfig).catch(() => setError("Can't reach the server right now. Please refresh in a moment."));
  }, []);

  // Pick up a video handed over by another tool, or resume a compression after a reload.
  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("from");
    const handoff = readSession<CompressHandoff>(COMPRESS_HANDOFF_KEY);
    if (handoff && from) {
      writeSession(COMPRESS_HANDOFF_KEY, null);
      writeSession(COMPRESS_JOB_KEY, null);
      setJob(null);
      setEditing(false);
      setError(null);
      if (handoff.kind === "link") {
        setSource({ kind: "link", link: handoff });
      } else {
        setSource({ kind: "tool", handoff, meta: null, size: null });
        Promise.all([readMeta(handoff.url), headSize(handoff.url)]).then(([meta, size]) =>
          setSource((cur) => (cur?.kind === "tool" && cur.handoff === handoff ? { ...cur, meta, size } : cur)),
        );
      }
      return;
    }
    const saved = readSession<string>(COMPRESS_JOB_KEY);
    if (saved) {
      getCompressJob(saved)
        .then((j) => {
          setJob(j);
          setSettings(j.settings);
          setTrim({ start: j.trim[0], end: j.trim[1] });
        })
        .catch((e) => isExpired(e) && writeSession(COMPRESS_JOB_KEY, null));
    }
  }, []);

  // Poll while the job works.
  const active = job ? ACTIVE.includes(job.state) : false;
  useEffect(() => {
    if (!job || !active) return;
    let stop = false;
    const id = setInterval(async () => {
      try {
        const j = await getCompressJob(job.id);
        if (!stop) setJob(j);
      } catch (e) {
        if (!stop && e instanceof ApiError && /expired/i.test(e.message)) {
          setJob(null);
          setError(e.message);
          writeSession(COMPRESS_JOB_KEY, null);
        }
      }
    }, 800);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [job?.id, active]); // eslint-disable-line react-hooks/exhaustive-deps

  /* -------------------------------------------------------------- source */

  const maxMb = config?.max_upload_mb ?? 1024;

  const startUpload = useCallback(
    (file: File) => {
      uploadAbort.current?.abort();
      setError(null);
      setJob(null);
      setEditing(false);
      writeSession(COMPRESS_JOB_KEY, null);
      if (file.size > maxMb * 1024 * 1024) {
        setError(`This file is ${formatSize(file.size)}. The limit is ${maxMb} MB.`);
        return;
      }
      if (file.type && !file.type.startsWith("video/") && !/\.(mkv|mov|mp4|webm|m4v|avi|3gp)$/i.test(file.name)) {
        setError("Please choose a video file (MP4, MOV, WebM, MKV).");
        return;
      }
      const url = URL.createObjectURL(file);
      const ctrl = new AbortController();
      uploadAbort.current = ctrl;
      setSource({ kind: "file", file, url, progress: 0, uploadId: null, info: null, error: null, meta: null });
      setTrim({ start: 0, end: null });
      const mine = (cur: SourceState): cur is FileSource => cur?.kind === "file" && cur.file === file;
      readMeta(url).then((meta) => setSource((cur) => (mine(cur) ? { ...cur, meta } : cur)));
      uploadFile(file, (p) => setSource((cur) => (mine(cur) ? { ...cur, progress: p } : cur)), ctrl.signal)
        .then((res) => setSource((cur) => (mine(cur) ? { ...cur, uploadId: res.id, info: res.info, progress: 1 } : cur)))
        .catch((e) => {
          if ((e as Error)?.name === "AbortError") return;
          setSource((cur) => (mine(cur) ? { ...cur, error: e instanceof ApiError ? e.message : "Upload failed. Please try again." } : cur));
        });
    },
    [maxMb],
  );

  function clearSource() {
    uploadAbort.current?.abort();
    if (source?.kind === "file") URL.revokeObjectURL(source.url);
    setSource(null);
    setJob(null);
    setEditing(false);
    setError(null);
    setTrim({ start: 0, end: null });
    writeSession(COMPRESS_JOB_KEY, null);
  }

  /* --------------------------------------------------- facts + estimate */

  // What we know about the video: the server's probe once uploaded, the browser's read before that.
  const facts: PlanInfo | null = useMemo(() => {
    if (job && !source && job.info) return { ...job.info, size: job.info.size };
    if (source?.kind === "file") {
      if (source.info) return { ...source.info, size: source.info.size };
      if (source.meta) return { ...source.meta, size: source.file.size };
    }
    if (source?.kind === "link" && source.link.duration && source.link.width && source.link.height)
      return { duration: source.link.duration, width: source.link.width, height: source.link.height };
    if (source?.kind === "tool" && source.meta) return { ...source.meta, size: source.size };
    if (job?.info) return { ...job.info, size: job.info.size };
    return null;
  }, [source, job]);

  const showSettings = (!job || editing) && (!!source || editing);
  const [estimate, setEstimate] = useState<PlanResult | null>(null);
  const [estimating, setEstimating] = useState(false);
  const key = settingsKey(settings) + JSON.stringify(trim) + JSON.stringify(facts);
  useEffect(() => {
    if (!facts || !showSettings) {
      setEstimate(null);
      return;
    }
    const ctrl = new AbortController();
    setEstimating(true);
    const t = setTimeout(() => {
      previewPlan(facts, settings, trim, ctrl.signal)
        .then(setEstimate)
        .catch(() => undefined)
        .finally(() => setEstimating(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, showSettings]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ------------------------------------------------------------ compress */

  const uploading = source?.kind === "file" && !source.uploadId && !source.error;
  const ready = editing ? !!job : source?.kind === "link" || source?.kind === "tool" || (source?.kind === "file" && !!source.uploadId);
  const blocked = estimate?.ok === false;

  async function compress(override?: CompressSettings) {
    const s = override ?? settings;
    setError(null);
    setSubmitting(true);
    try {
      let j: CompressJob;
      if ((editing || override) && job) {
        j = await rerunCompress(job.id, s);
      } else {
        let src: CompressSource;
        let title: string | undefined;
        if (source?.kind === "file" && source.uploadId) {
          src = { type: "upload", id: source.uploadId };
          title = source.file.name;
        } else if (source?.kind === "link") {
          src = { type: "link", token: source.link.token, index: source.link.index };
          title = source.link.title;
        } else if (source?.kind === "tool") {
          const h = source.handoff;
          src =
            h.kind === "reframe"
              ? { type: "reframe", id: h.job, aspect: h.aspect }
              : h.kind === "captions"
                ? { type: "captions", id: h.job }
                : h.kind === "split"
                  ? { type: "split", id: h.job, part: h.part }
                  : { type: "clip", id: h.job, clip: h.clip };
          title = h.title;
        } else return;
        j = await createCompressJob(src, s, trim, title);
      }
      setJob(j);
      setEditing(false);
      writeSession(COMPRESS_JOB_KEY, j.id);
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel() {
    if (!job) return;
    try {
      const j = await cancelCompress(job.id);
      if ("id" in j) setJob(j);
    } catch {
      /* the next poll shows the real state */
    }
  }

  const presets = config?.presets ?? [];
  const buttonLabel = useMemo(() => {
    if (settings.preset === "custom") return settings.mode === "size" ? `Compress to under ${settings.target_mb} MB` : "Compress video";
    return `Compress for ${presets.find((p) => p.id === settings.preset)?.label ?? "it"}`;
  }, [settings, presets]);

  const sourceUrl = source?.kind === "file" ? source.url : source?.kind === "tool" ? source.handoff.url : (job?.source.url ?? null);
  const sourceSize = facts?.size ?? job?.source.size ?? null;

  return (
    <div ref={rootRef} className="mx-auto max-w-4xl scroll-mt-24">
      <div className="space-y-5 rounded-[20px] border border-line bg-elev p-4 shadow-card sm:p-6">
        {!source && !job && (
          <SourcePicker
            allowLinks={config?.allow_links !== false}
            maxUploadMb={maxMb}
            dropTitle="Drop the video you want smaller"
            initialTab={preset?.source}
            onFile={startUpload}
            onLink={(l) => {
              setError(null);
              setSource({ kind: "link", link: l });
            }}
          />
        )}

        {(source || job) && <SourceCard source={source} job={job} facts={facts} onClear={clearSource} />}

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger">
            <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}

        {showSettings && (
          <>
            <PresetPicker presets={presets} settings={settings} set={set} />
            <QualityAndSize settings={settings} set={set} preset={presets.find((p) => p.id === settings.preset)} maxTarget={config?.max_target_mb ?? 2000} />
            <MoreOptions settings={settings} set={set} trim={trim} setTrim={setTrim} duration={facts?.duration ?? null} lockedTrim={editing} />
            <EstimateCard
              estimate={estimate}
              loading={estimating}
              sourceSize={sourceSize}
              under={alreadyUnder(sourceSize, settings, presets)}
              hasFacts={!!facts}
              waitingText={source?.kind === "link" ? "The exact size shows once the video is fetched. Pick a preset and press Compress." : undefined}
              onUseMin={(mb) => set({ preset: "custom", mode: "size", target_mb: mb })}
            />
            <div className="space-y-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => compress()}
                  disabled={!ready || submitting || blocked}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3.5 text-base font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:translate-y-0 disabled:opacity-60"
                >
                  {submitting || (uploading && !editing) ? <LoaderCircle className="size-5 animate-spin" /> : <Shrink className="size-5" />}
                  {uploading && !editing
                    ? `Uploading… ${Math.round((source as FileSource).progress * 100)}%`
                    : source?.kind === "file" && source.error && !editing
                      ? "Upload failed"
                      : editing
                        ? `${buttonLabel} again`
                        : buttonLabel}
                </button>
                {editing && (
                  <button type="button" onClick={() => setEditing(false)} className="rounded-lg px-4 py-3 text-sm font-medium text-muted transition-colors hover:text-fg">
                    Cancel
                  </button>
                )}
              </div>
              {uploading && !editing && <p className="text-center text-xs text-muted">You can choose settings while it uploads.</p>}
              <p className="text-center text-xs text-subtle">
                Only compress videos you own or have permission to use. Files are deleted automatically within {config?.ttl_hours ?? 24} hours.
              </p>
            </div>
          </>
        )}

        {job && !editing && ACTIVE.includes(job.state) && <ProgressCard job={job} onCancel={cancel} />}

        {job && !editing && (job.state === "error" || job.state === "cancelled") && (
          <div className="space-y-3">
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger">
              <CircleAlert className="mt-0.5 size-4 shrink-0" /> {job.state === "cancelled" ? "Compression cancelled." : job.error}
            </p>
            <div className="flex flex-wrap gap-2">
              {job.min_mb ? (
                <button
                  type="button"
                  onClick={() => {
                    const s: CompressSettings = { ...job.settings, preset: "custom", mode: "size", target_mb: job.min_mb! };
                    setSettings(s);
                    compress(s);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg"
                >
                  <Shrink className="size-4" /> Use {job.min_mb} MB instead
                </button>
              ) : null}
              <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-fg px-4 py-2 text-sm font-medium text-bg">
                <RefreshCw className="size-4" /> Change settings
              </button>
              <button type="button" onClick={clearSource} className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium">
                Use another video
              </button>
            </div>
          </div>
        )}

        {job?.state === "done" && job.output && !editing && (
          <Results job={job} sourceUrl={sourceUrl} presets={presets} onEdit={() => setEditing(true)} onNew={clearSource} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ source */

function SourceCard({ source, job, facts, onClear }: { source: SourceState; job: CompressJob | null; facts: PlanInfo | null; onClear: () => void }) {
  const title =
    source?.kind === "file"
      ? source.file.name
      : source?.kind === "link"
        ? source.link.title
        : source?.kind === "tool"
          ? source.handoff.title
          : (job?.title ?? "Video");
  const uploading = source?.kind === "file" && !source.uploadId && !source.error;
  const from = source?.kind === "tool" ? `From ${TOOL_NAMES[source.handoff.kind]}` : source?.kind === "link" ? "From link" : null;
  const bits = [
    facts && `${facts.width}×${facts.height}`,
    facts?.duration && formatDuration(facts.duration),
    source?.kind === "file" && source.info?.hdr ? "HDR" : null,
    from,
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-bg p-3">
      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent-soft text-accent-ink">
        {source?.kind === "link" && source.link.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={source.link.thumbnail} alt="" className="size-full object-cover" />
        ) : source?.kind === "link" ? (
          <Link2 className="size-5" />
        ) : (
          <FileVideo className="size-5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-medium">{title}</span>
          {facts?.size ? (
            <span className="shrink-0 rounded-md bg-line px-2 py-0.5 text-xs font-medium text-fg" data-testid="source-size" title="Original size">
              {formatSize(facts.size)}
            </span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted">{bits.join(" · ")}</p>
        {uploading && (
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={Math.round(source.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Upload">
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(source.progress * 100)}%` }} />
          </div>
        )}
        {source?.kind === "file" && source.error && <p className="mt-1 text-xs text-danger">{source.error}</p>}
      </div>
      <button type="button" onClick={onClear} aria-label="Use another video" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg">
        <X className="size-4" />
      </button>
    </div>
  );
}

/* ----------------------------------------------------------------- presets */

function PresetPicker({ presets, settings, set }: { presets: Preset[]; settings: CompressSettings; set: (p: Partial<CompressSettings>) => void }) {
  const groups: { id: "send" | "post"; label: string }[] = [
    { id: "send", label: "Send it" },
    { id: "post", label: "Post it" },
  ];
  if (!presets.length)
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-busy="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-[4.25rem] animate-pulse rounded-2xl bg-line/60" />
        ))}
      </div>
    );
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium">Where is it going?</legend>
      {groups.map((g) => (
        <div key={g.id}>
          <p className="mb-1.5 text-xs font-medium text-subtle">{g.label}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {presets
              .filter((p) => p.group === g.id)
              .map((p) => (
                <PresetButton key={p.id} active={settings.preset === p.id} label={p.label} badge={presetBadge(p)} hint={p.hint} onClick={() => set({ preset: p.id })} />
              ))}
            {g.id === "send" && (
              <PresetButton active={settings.preset === "custom"} label="Custom" badge="Any size" hint="Type a size in MB, or pick a quality" onClick={() => set({ preset: "custom" })} />
            )}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

function PresetButton({ active, label, badge, hint, onClick }: { active: boolean; label: string; badge: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={hint}
      onClick={onClick}
      className={clsx(
        "flex min-h-[4.25rem] flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left transition-colors",
        active ? "border-accent bg-accent-soft/60 ring-1 ring-accent" : "border-line bg-bg hover:border-line-strong",
      )}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className="truncate text-sm font-medium">{label}</span>
        {active && <Check className="size-4 shrink-0 text-accent-ink" />}
      </span>
      <span className="text-xs text-muted">{badge}</span>
    </button>
  );
}

/* ---------------------------------------------------- size / quality */

function QualityAndSize({
  settings,
  set,
  preset,
  maxTarget,
}: {
  settings: CompressSettings;
  set: (p: Partial<CompressSettings>) => void;
  preset: Preset | undefined;
  maxTarget: number;
}) {
  const custom = settings.preset === "custom";
  const [text, setText] = useState(String(settings.target_mb));
  useEffect(() => setText(String(settings.target_mb)), [settings.target_mb]);
  const sizeMode = custom ? settings.mode === "size" : preset?.mode === "size";

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-bg p-3 sm:p-4">
      {custom ? (
        <div role="radiogroup" aria-label="Compress by" className="flex gap-1 rounded-xl bg-line/60 p-1">
          {(
            [
              ["size", "Fit a size (MB)"],
              ["quality", "Pick a quality"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.mode === id}
              onClick={() => set({ mode: id })}
              className={clsx("flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors", settings.mode === id ? "bg-elev shadow-card" : "text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <p className="flex items-start gap-2 text-sm text-muted">
          <Info className="mt-0.5 size-4 shrink-0 text-accent-ink" />
          <span>
            <span className="font-medium text-fg">{preset?.label}:</span> {preset?.hint}.
          </span>
        </p>
      )}

      {custom && sizeMode && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <span className="font-medium">Under</span>
            <span className="flex items-center rounded-xl border border-line-strong bg-elev focus-within:border-accent">
              <input
                inputMode="decimal"
                aria-label="Size limit in MB"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  const mb = parseSizeMB(e.target.value);
                  if (mb && mb >= 0.5 && mb <= maxTarget) set({ target_mb: mb });
                }}
                onBlur={() => setText(String(settings.target_mb))}
                className="w-20 bg-transparent px-3 py-2 text-right font-mono text-base outline-none"
              />
              <span className="pr-3 text-sm text-muted">MB</span>
            </span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {SIZE_CHIPS.map((mb) => (
              <button
                key={mb}
                type="button"
                aria-pressed={settings.target_mb === mb}
                onClick={() => set({ target_mb: mb })}
                className={clsx(
                  "rounded-lg border px-3 py-1 text-xs font-medium transition-colors",
                  settings.target_mb === mb ? "border-accent bg-accent text-accent-fg" : "border-line hover:border-line-strong",
                )}
              >
                {mb} MB
              </button>
            ))}
          </div>
        </div>
      )}

      {!sizeMode && (
        <div role="radiogroup" aria-label="Quality" className="grid gap-2 sm:grid-cols-3">
          {QUALITY_OPTIONS.map((q) => (
            <button
              key={q.id}
              type="button"
              role="radio"
              aria-checked={settings.quality === q.id}
              onClick={() => set({ quality: q.id })}
              className={clsx(
                "rounded-xl border px-3 py-2 text-left transition-colors",
                settings.quality === q.id ? "border-accent bg-accent-soft/60" : "border-line hover:border-line-strong",
              )}
            >
              <span className="block text-sm font-medium">{q.label}</span>
              <span className="block text-xs text-muted">{q.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ more options */

function MoreOptions({
  settings,
  set,
  trim,
  setTrim,
  duration,
  lockedTrim,
}: {
  settings: CompressSettings;
  set: (p: Partial<CompressSettings>) => void;
  trim: { start: number; end: number | null };
  setTrim: (t: { start: number; end: number | null }) => void;
  duration: number | null;
  lockedTrim: boolean;
}) {
  const changed = settings.resolution != null || settings.fps != null || settings.mute || settings.codec !== "h264" || trim.start > 0 || trim.end != null;
  return (
    <details className="group rounded-2xl border border-line" open={changed || undefined}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium">
        <span className="flex items-center gap-2">
          <Settings2 className="size-4 text-muted" /> More options
          {changed && <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-ink">changed</span>}
        </span>
        <ChevronDown className="size-4 text-subtle transition-[color,background-color,border-color,transform] group-open:rotate-180" />
      </summary>
      <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-2">
        <Select
          label="Resolution (max)"
          value={settings.resolution}
          options={RESOLUTIONS}
          onChange={(v) => set({ resolution: v })}
          help="Smaller resolution = smaller file. Never made bigger than the original."
        />
        <Select label="Frame rate (max)" value={settings.fps} options={FPS_OPTIONS} onChange={(v) => set({ fps: v })} help="30 fps is plenty for talking and phone videos." />
        <div>
          <p className="text-sm font-medium">Format</p>
          <div role="radiogroup" aria-label="Format" className="mt-1.5 flex gap-1 rounded-xl bg-line/60 p-1">
            {(
              [
                ["h264", "H.264", "Plays everywhere"],
                ["h265", "H.265", "~35% smaller"],
              ] as const
            ).map(([id, label, hint]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={settings.codec === id}
                onClick={() => set({ codec: id })}
                className={clsx("flex-1 rounded-lg px-2 py-1.5 text-center transition-colors", settings.codec === id ? "bg-elev shadow-card" : "text-muted hover:text-fg")}
              >
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-[11px]">{hint}</span>
              </button>
            ))}
          </div>
          {settings.codec === "h265" && <p className="mt-1.5 text-xs text-muted">Phones play it. Some browsers, older PCs and Discord&apos;s player don&apos;t.</p>}
        </div>
        <label className="flex cursor-pointer items-start gap-3 self-start rounded-xl border border-line p-3">
          <input type="checkbox" checked={settings.mute} onChange={(e) => set({ mute: e.target.checked })} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>
            <span className="block text-sm font-medium">Remove sound</span>
            <span className="block text-xs text-muted">Silent video, a little smaller.</span>
          </span>
        </label>
        <TrimInputs trim={trim} setTrim={setTrim} duration={duration} locked={lockedTrim} />
      </div>
    </details>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
  help,
}: {
  label: string;
  value: number | null;
  options: { value: number | null; label: string }[];
  onChange: (v: number | null) => void;
  help: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="mt-1.5 w-full rounded-xl border border-line-strong bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
      >
        {options.map((o) => (
          <option key={o.label} value={o.value ?? ""}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs text-muted">{help}</span>
    </label>
  );
}

function TrimInputs({
  trim,
  setTrim,
  duration,
  locked,
}: {
  trim: { start: number; end: number | null };
  setTrim: (t: { start: number; end: number | null }) => void;
  duration: number | null;
  locked: boolean;
}) {
  const [start, setStart] = useState(trim.start ? formatClock(trim.start) : "");
  const [end, setEnd] = useState(trim.end ? formatClock(trim.end) : "");
  const [err, setErr] = useState<string | null>(null);
  function apply(s: string, e: string) {
    const a = s.trim() ? parseTime(s) : 0;
    const b = e.trim() ? parseTime(e) : null;
    if (a === null || (e.trim() && b === null)) return setErr("Use minutes:seconds, like 1:30.");
    if (b !== null && b <= a) return setErr("The end must be after the start.");
    if (duration && a >= duration) return setErr(`The video is ${formatClock(duration)} long.`);
    setErr(null);
    setTrim({ start: a, end: b !== null && duration && b >= duration ? null : b });
  }
  return (
    <div className="sm:col-span-2">
      <p className="text-sm font-medium">Trim (optional)</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
        <input
          aria-label="Start time"
          placeholder="0:00"
          value={start}
          disabled={locked}
          onChange={(e) => setStart(e.target.value)}
          onBlur={() => apply(start, end)}
          className="w-24 rounded-xl border border-line-strong bg-bg px-3 py-2 font-mono outline-none focus:border-accent disabled:opacity-60"
        />
        <span className="text-muted">to</span>
        <input
          aria-label="End time"
          placeholder={duration ? formatClock(duration) : "end"}
          value={end}
          disabled={locked}
          onChange={(e) => setEnd(e.target.value)}
          onBlur={() => apply(start, end)}
          className="w-24 rounded-xl border border-line-strong bg-bg px-3 py-2 font-mono outline-none focus:border-accent disabled:opacity-60"
        />
        {(trim.start > 0 || trim.end != null) && !locked && (
          <button
            type="button"
            onClick={() => {
              setStart("");
              setEnd("");
              setErr(null);
              setTrim({ start: 0, end: null });
            }}
            className="text-xs font-medium text-muted underline underline-offset-2 hover:text-fg"
          >
            Whole video
          </button>
        )}
      </div>
      <p className={clsx("mt-1 text-xs", err ? "text-danger" : "text-muted")}>
        {err ?? (locked ? "Trim can't change here. Start over to pick another part." : "Keep only the part you need: a shorter video fits a size limit with better quality.")}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ estimate */

function EstimateCard({
  estimate,
  loading,
  sourceSize,
  under,
  hasFacts,
  waitingText,
  onUseMin,
}: {
  estimate: PlanResult | null;
  loading: boolean;
  sourceSize: number | null;
  under: boolean;
  hasFacts: boolean;
  waitingText?: string;
  onUseMin: (mb: number) => void;
}) {
  if (!hasFacts && waitingText)
    return (
      <p className="flex items-start gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted">
        <Info className="mt-0.5 size-4 shrink-0" /> {waitingText}
      </p>
    );
  if (!hasFacts)
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted">
        <LoaderCircle className="size-4 animate-spin" /> Reading the video to estimate the result…
      </p>
    );
  if (!estimate) return <div className="h-[4.5rem] animate-pulse rounded-2xl bg-line/50" aria-busy="true" />;
  if (!estimate.ok)
    return (
      <div role="alert" className="space-y-2 rounded-2xl border border-danger/40 bg-danger/5 p-4">
        <p className="flex items-start gap-2 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {estimate.error}
        </p>
        {estimate.min_mb && (
          <button type="button" onClick={() => onUseMin(estimate.min_mb!)} className="inline-flex items-center gap-1.5 rounded-lg bg-fg px-4 py-1.5 text-sm font-medium text-bg">
            Use {estimate.min_mb} MB
          </button>
        )}
      </div>
    );
  const p = estimate.plan;
  const after = p.estimate_bytes;
  const pct = savedPercent(sourceSize, after);
  return (
    <div className={clsx("rounded-2xl border border-line bg-bg p-4 transition-opacity", loading && "opacity-60")} aria-live="polite">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {sourceSize ? (
          <span className="text-sm text-muted">
            Original <span className="font-medium text-fg">{formatSize(sourceSize)}</span>
          </span>
        ) : null}
        {sourceSize ? <ArrowRight className="size-4 self-center text-subtle" /> : null}
        <span className="text-2xl font-medium tracking-tight">
          {p.mode === "size" ? (under ? `≈ ${formatSize(sourceSize)}` : `≈ ${formatSize(after)}`) : `≈ ${formatSize(after)}`}
        </span>
        {p.mode === "size" && p.target_bytes && <span className="text-sm text-muted">guaranteed under {formatSize(p.target_bytes)}</span>}
        {pct > 0 && !under && <span className="rounded-md bg-ok/15 px-2 py-0.5 text-xs font-medium text-ok">{pct}% smaller</span>}
      </div>
      <p className="mt-1 text-xs text-muted">{describePlan(p)}</p>
      {under && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-fg">
          <Check className="mt-0.5 size-3.5 shrink-0 text-ok" /> Already under the limit. If it plays everywhere as it is, you get your original back untouched.
        </p>
      )}
      {p.mode === "quality" && <p className="mt-1 text-[11px] text-subtle">An estimate: the exact size depends on how much detail and motion the video has.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ progress */

function ProgressCard({ job, onCancel }: { job: CompressJob; onCancel: () => void }) {
  const pct = Math.round(job.progress * 100);
  return (
    <div className="space-y-3 rounded-2xl border border-line bg-bg p-4" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium">
          <LoaderCircle className="size-5 animate-spin text-accent-ink" />
          {job.state === "queued" && job.queue_position ? `Waiting in line (#${job.queue_position})` : job.stage}
        </p>
        <span className="font-mono text-sm text-muted">{pct}%</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Compressing">
        <div className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out" style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      {job.plan && (
        <p className="text-xs text-muted">
          {job.source.size ? `Original ${formatSize(job.source.size)} → ` : ""}
          {job.plan.mode === "size" && job.plan.target_bytes ? `under ${formatSize(job.plan.target_bytes)} · ` : ""}
          {describePlan(job.plan)}
        </p>
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{formatEta(job.eta) || "You can keep this tab open and do other things."}</span>
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1 font-medium transition-colors hover:bg-line hover:text-fg">
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ results */

function Results({ job, sourceUrl, presets, onEdit, onNew }: { job: CompressJob; sourceUrl: string | null; presets: Preset[]; onEdit: () => void; onNew: () => void }) {
  const out = job.output!;
  const before = job.source.size;
  const pct = savedPercent(before, out.size);
  const [view, setView] = useState<"after" | "before">("after");
  const [canShare, setCanShare] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareErr, setShareErr] = useState<string | null>(null);

  useEffect(() => {
    try {
      setCanShare(!!navigator.canShare?.({ files: [new File([new Blob()], "v.mp4", { type: "video/mp4" })] }));
    } catch {
      setCanShare(false);
    }
  }, []);

  async function share() {
    setSharing(true);
    setShareErr(null);
    try {
      const blob = await (await fetch(out.url)).blob();
      await navigator.share({ files: [new File([blob], out.name, { type: "video/mp4" })], title: out.name });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setShareErr("Couldn't open sharing. Download the video and share it from your gallery.");
    } finally {
      setSharing(false);
    }
  }

  const label = presetLabel(job.settings, presets);
  const playUrl = view === "after" ? `${out.url}&inline=1` : sourceUrl;
  const tall = out.height > out.width;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-ok/10 p-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Check className="size-4 shrink-0 text-ok" />
          {job.note === "already_small"
            ? "Already small enough: your original, untouched"
            : job.settings.preset !== "custom"
              ? `Done: compressed for ${label}`
              : job.settings.mode === "size"
                ? `Done: compressed to under ${job.settings.target_mb} MB`
                : "Done: compressed"}
        </p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span className="text-3xl font-medium tracking-tight" data-testid="result-size">
            {formatSize(out.size)}
          </span>
          {before ? (
            <span className="text-base text-muted" data-testid="original-size">
              <span className={clsx("font-medium", out.size < before ? "text-ok" : "text-fg")}>{percentOfOriginal(before, out.size)}</span> of original ({formatSize(before)})
            </span>
          ) : null}
          {pct > 0 && <span className="self-center rounded-md bg-ok/20 px-2.5 py-0.5 text-sm font-medium text-ok">{pct}% smaller</span>}
        </div>
        <p className="mt-1 text-xs text-muted">
          {job.info ? `${resolutionLabel(job.info.width, job.info.height)} → ` : ""}
          {resolutionLabel(out.width, out.height)} · {out.width}×{out.height} · {formatDuration(out.duration)} · MP4
          {job.settings.codec === "h265" && !out.copied ? " (H.265)" : ""}
          {before && out.size < before ? ` · ${formatSize(before - out.size)} saved` : ""}
        </p>
        {job.note === "already_small" && (
          <p className="mt-2 text-xs text-muted">It was already under the limit (or re-compressing made it bigger), so we kept the original quality instead of squeezing it again.</p>
        )}
        {job.note === "not_smaller" && (
          <p className="mt-2 text-xs text-muted">This video was already very efficiently compressed, so the new file isn&apos;t smaller. Try Smallest, a lower resolution, or a size in MB.</p>
        )}
      </div>

      <div className="space-y-2">
        {sourceUrl && (
          <div role="tablist" aria-label="Compare" className="flex justify-center gap-1">
            {(
              [
                ["after", "Compressed"],
                ["before", "Original"],
              ] as const
            ).map(([id, l]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={clsx("rounded-lg px-3 py-1 text-xs font-medium transition-colors", view === id ? "bg-fg text-bg" : "text-muted hover:text-fg")}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        <div className={clsx("mx-auto overflow-hidden rounded-2xl bg-black", tall ? "max-w-xs" : "max-w-2xl")}>
          {playUrl && <video key={playUrl} src={playUrl} controls playsInline preload="metadata" className="h-auto max-h-[70vh] w-full object-contain" style={{ aspectRatio: `${out.width}/${out.height}` }} />}
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <a
          href={out.url}
          download={out.name}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3 text-base font-medium text-accent-fg transition-colors hover:bg-accent-hover"
        >
          <Download className="size-5" /> Download {formatSize(out.size)}
        </a>
        {canShare && (
          <button
            type="button"
            onClick={share}
            disabled={sharing}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong px-6 py-3 text-base font-medium transition-[color,background-color,border-color,opacity] hover:border-fg disabled:opacity-60"
          >
            {sharing ? <LoaderCircle className="size-5 animate-spin" /> : <Share2 className="size-5" />} Share to an app
          </button>
        )}
      </div>
      {shareErr && <p className="text-center text-xs text-danger">{shareErr}</p>}
      <p className="truncate text-center text-xs text-subtle">{out.name}</p>

      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium transition-colors hover:border-fg">
          <Settings2 className="size-4" /> Try other settings
        </button>
        <button type="button" onClick={onNew} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium transition-colors hover:border-fg">
          <RefreshCw className="size-4" /> Compress another video
        </button>
      </div>
    </div>
  );
}
