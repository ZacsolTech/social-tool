"use client";

/** The Video Splitter: pick a video, cut it on the timeline, get the parts.
 *
 * An upload opens in the editor at once (the browser plays the file while it uploads), so cutting starts
 * before the server has the video. The server then prepares the project (waveform, pauses, keyframes,
 * filmstrip, scene changes) and fills them in as they arrive. A link is fetched by the server first. */

import { CircleAlert, FileVideo, Link2, LoaderCircle, Scissors, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, formatDuration, isExpired } from "@/lib/api";
import { formatSize } from "@/lib/compressCore";
import { type LinkHandoff, readSession, uploadFile, writeSession } from "@/lib/reframe";
import {
  ACTIVE,
  type Analysis,
  SPLIT_HANDOFF_KEY,
  SPLIT_JOB_KEY,
  type SplitConfig,
  type SplitHandoff,
  type SplitJob,
  cancelSplit,
  createSplitJob,
  draftKey,
  getAnalysis,
  getSplitConfig,
  getSplitJob,
  runSplit,
} from "@/lib/split";
import {
  type Cuts,
  type Hints,
  type History,
  MIN_PART,
  type SplitMode,
  type SplitOutput,
  actionLabel,
  blockReason,
  fitTo,
  fromCuts,
  fromSegments,
  history,
  onKeyframes,
  push,
  redo,
  sameCuts,
  snapAllToKeyframes,
  toRequest,
  undo,
} from "@/lib/splitCore";
import type { SplitPreset } from "@/lib/splitTools";
import { SourcePicker } from "../SourcePicker";
import { type AutoChoice, autoCuts } from "./Panels";
import { SplitEditor } from "./SplitEditor";
import { SplitResults } from "./SplitResults";

type Meta = { duration: number; width: number; height: number };
type FileSource = { kind: "file"; file: File; url: string; progress: number; uploadId: string | null; error: string | null; meta: Meta | null };
type LinkSource = { kind: "link"; link: LinkHandoff };
type SourceState = FileSource | LinkSource | null;
type Draft = { cuts: Cuts; mode: SplitMode; output: SplitOutput };

function readMeta(url: string): Promise<Meta | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    let settled = false;
    const done = (m: Meta | null) => {
      if (settled) return;
      settled = true;
      v.removeAttribute("src");
      v.load();
      resolve(m);
    };
    v.onloadedmetadata = () =>
      done(Number.isFinite(v.duration) && v.duration > 0 && v.videoWidth ? { duration: v.duration, width: v.videoWidth, height: v.videoHeight } : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 15_000);
    v.src = url;
  });
}

const initialAuto = (preset?: SplitPreset): AutoChoice => ({
  kind: preset?.auto?.kind ?? "every",
  seconds: preset?.auto?.kind === "every" ? preset.auto.seconds : 60,
  count: preset?.auto?.kind === "parts" ? preset.auto.count : 3,
});

export function SplitTool({ preset }: { preset?: SplitPreset }) {
  const [config, setConfig] = useState<SplitConfig | null>(null);
  const [source, setSource] = useState<SourceState>(null);
  const [job, setJob] = useState<SplitJob | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [hist, setHist] = useState<History>(() => history());
  const [preview, setPreview] = useState<Cuts | null>(null);
  const [mode, setModeState] = useState<SplitMode>("precise");
  const [output, setOutput] = useState<SplitOutput>(preset?.output ?? "separate");
  const [smart, setSmart] = useState(true);
  const [auto, setAuto] = useState<AutoChoice>(() => initialAuto(preset));
  const [autoOpen, setAutoOpen] = useState(!!preset?.auto);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** The landing page's automatic split, until the visitor changes it (then it's theirs). */
  const autoApplied = useRef<{ cuts: Cuts; smart: boolean } | null>(null);
  const restored = useRef(false);

  useEffect(() => {
    getSplitConfig().then(setConfig).catch(() => setError("Can't reach the server right now. Please refresh in a moment."));
  }, []);

  /* -------------------------------------------------------------- facts */

  const duration = job?.info?.duration ?? (source?.kind === "file" ? source.meta?.duration : null) ?? null;
  const fps = job?.info?.fps ?? 30;
  const width = job?.info?.width ?? (source?.kind === "file" ? source.meta?.width : source?.kind === "link" ? source.link.width : null) ?? 16;
  const height = job?.info?.height ?? (source?.kind === "file" ? source.meta?.height : source?.kind === "link" ? source.link.height : null) ?? 9;
  const videoUrl = source?.kind === "file" ? source.url : job?.prepared ? job.source.url : null;
  const minPart = config?.min_part_sec ?? MIN_PART;
  const cuts = preview ?? hist.present;
  const hints: Hints = useMemo(
    () => ({ pauses: analysis?.pauses ?? [], scenes: analysis?.scenes ?? null, keyframes: analysis?.keyframes ?? [] }),
    [analysis],
  );

  /* -------------------------------------------------------------- start: handoff or resume */

  const startLink = useCallback(async (link: LinkHandoff) => {
    setError(null);
    setSource({ kind: "link", link });
    try {
      const j = await createSplitJob({ type: "link", token: link.token, index: link.index }, link.title);
      setJob(j);
      writeSession(SPLIT_JOB_KEY, j.id);
    } catch (e) {
      setSource(null);
      setError(e instanceof ApiError ? e.message : "Couldn't use this link. Please try again.");
    }
  }, []);

  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("from");
    const handoff = readSession<SplitHandoff>(SPLIT_HANDOFF_KEY);
    if (handoff && from) {
      writeSession(SPLIT_HANDOFF_KEY, null);
      writeSession(SPLIT_JOB_KEY, null);
      startLink(handoff);
      return;
    }
    const saved = readSession<string>(SPLIT_JOB_KEY);
    if (!saved) return;
    getSplitJob(saved)
      .then((j) => {
        if (j.state === "cancelled" || (j.state === "error" && !j.prepared)) return writeSession(SPLIT_JOB_KEY, null);
        restored.current = true;
        setJob(j);
        const draft = readSession<Draft>(draftKey(j.id));
        const d = j.info?.duration ?? 0;
        if (draft) {
          setHist(history(fitTo(draft.cuts, d)));
          setModeState(draft.mode);
          setOutput(draft.output);
        } else if (j.segments.length) {
          setHist(history(fromSegments(j.segments, d)));
          setModeState(j.mode);
          setOutput(j.output);
        }
        if (j.segments.length || draft?.cuts.cuts.length) setAutoOpen(false);
      })
      .catch((e) => isExpired(e) && writeSession(SPLIT_JOB_KEY, null));
  }, [startLink]);

  /* -------------------------------------------------------------- polling + analysis */

  const working = job ? ACTIVE.includes(job.state) : false;
  const scenesPending = job ? job.scenes.state === "queued" || job.scenes.state === "running" : false;
  useEffect(() => {
    if (!job || (!working && !scenesPending)) return;
    let stop = false;
    const id = setInterval(
      async () => {
        try {
          const j = await getSplitJob(job.id);
          if (!stop) setJob(j);
        } catch (e) {
          if (!stop && isExpired(e)) {
            setJob(null);
            setSource(null);
            setError(e instanceof ApiError ? e.message : "This project has expired.");
            writeSession(SPLIT_JOB_KEY, null);
          }
        }
      },
      working ? 700 : 1500,
    );
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [job?.id, working, scenesPending]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!job?.prepared || analysis?.rev === job.analysis_rev) return;
    let stop = false;
    getAnalysis(job.id)
      .then((a) => !stop && setAnalysis(a))
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [job?.id, job?.prepared, job?.analysis_rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // The server's exact length can differ from the browser's by a frame: keep the cuts inside it.
  useEffect(() => {
    if (job?.info?.duration) setHist((h) => ({ ...h, present: fitTo(h.present, job.info!.duration, minPart) }));
  }, [job?.info?.duration, minPart]);

  // Unsaved cuts survive a reload.
  useEffect(() => {
    if (job?.id) writeSession(draftKey(job.id), { cuts: hist.present, mode, output } satisfies Draft);
  }, [job?.id, hist.present, mode, output]);

  /* -------------------------------------------------------------- the landing page's automatic split */

  useEffect(() => {
    if (!preset?.auto || !duration || restored.current) return;
    const a = autoApplied.current;
    const withSmart = !!analysis;
    if (!a) {
      if (hist.present.cuts.length) return;
      const c = fromCuts(autoCuts(auto, duration, hints, withSmart, false, minPart), duration, minPart);
      autoApplied.current = { cuts: c, smart: withSmart };
      setHist(history(c));
    } else if (!a.smart && withSmart && sameCuts(hist.present, a.cuts)) {
      // We've listened now: move the automatic cuts into the pauses (the visitor hasn't touched them).
      const c = fromCuts(autoCuts(auto, duration, hints, true, false, minPart), duration, minPart);
      autoApplied.current = { cuts: c, smart: true };
      setHist((h) => ({ ...h, present: c }));
    }
  }, [preset?.auto, duration, analysis, hints]); // eslint-disable-line react-hooks/exhaustive-deps

  /* -------------------------------------------------------------- edits */

  const change = useCallback((next: Cuts) => setHist((h) => push(h, next)), []);

  function setMode(m: SplitMode) {
    setModeState(m);
    setNotice(null);
    if (m === "fast" && analysis?.keyframes.length && duration && !onKeyframes(hist.present, analysis.keyframes)) {
      const snapped = snapAllToKeyframes(hist.present, analysis.keyframes, duration, minPart);
      change(snapped);
      setNotice(
        snapped.cuts.length < hist.present.cuts.length
          ? "Cuts moved to the nearest keyframes, and some that landed together were merged. Ctrl+Z undoes it."
          : "Cuts moved to the nearest keyframes, where a lossless cut can start. Ctrl+Z undoes it.",
      );
    }
  }
  // Fast was picked before the keyframes were known: snap once they arrive.
  useEffect(() => {
    if (mode === "fast" && analysis?.keyframes.length && duration && !onKeyframes(hist.present, analysis.keyframes)) setMode("fast");
  }, [analysis?.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (job?.prepared && !job.fast_ok && mode === "fast") setModeState("precise");
  }, [job?.prepared, job?.fast_ok, mode]);

  /* -------------------------------------------------------------- upload */

  const maxMb = config?.max_upload_mb ?? 1024;
  const startUpload = useCallback(
    (file: File) => {
      uploadAbort.current?.abort();
      setError(null);
      setJob(null);
      setAnalysis(null);
      setHist(history());
      autoApplied.current = null;
      restored.current = false;
      writeSession(SPLIT_JOB_KEY, null);
      if (file.size > maxMb * 1024 * 1024) return setError(`This file is ${formatSize(file.size)}. The limit is ${maxMb} MB.`);
      if (file.type && !file.type.startsWith("video/") && !/\.(mkv|mov|mp4|webm|m4v|avi|3gp)$/i.test(file.name))
        return setError("Please choose a video file (MP4, MOV, WebM, MKV).");
      const url = URL.createObjectURL(file);
      const ctrl = new AbortController();
      uploadAbort.current = ctrl;
      setSource({ kind: "file", file, url, progress: 0, uploadId: null, error: null, meta: null });
      const mine = (cur: SourceState): cur is FileSource => cur?.kind === "file" && cur.file === file;
      readMeta(url).then((meta) => setSource((cur) => (mine(cur) ? { ...cur, meta } : cur)));
      uploadFile(file, (p) => setSource((cur) => (mine(cur) ? { ...cur, progress: p } : cur)), ctrl.signal)
        .then(async (res) => {
          if (ctrl.signal.aborted) return;
          setSource((cur) => (mine(cur) ? { ...cur, uploadId: res.id, progress: 1 } : cur));
          const j = await createSplitJob({ type: "upload", id: res.id }, file.name);
          if (ctrl.signal.aborted) return;
          setJob(j);
          writeSession(SPLIT_JOB_KEY, j.id);
        })
        .catch((e) => {
          if ((e as Error)?.name === "AbortError") return;
          setSource((cur) => (mine(cur) ? { ...cur, error: e instanceof ApiError ? e.message : "Upload failed. Please try again." } : cur));
        });
    },
    [maxMb],
  );

  function reset() {
    uploadAbort.current?.abort();
    if (source?.kind === "file") URL.revokeObjectURL(source.url);
    if (job) writeSession(draftKey(job.id), null);
    setSource(null);
    setJob(null);
    setAnalysis(null);
    setHist(history());
    setPreview(null);
    setEditing(false);
    setError(null);
    setNotice(null);
    setAutoOpen(!!preset?.auto);
    autoApplied.current = null;
    restored.current = false;
    writeSession(SPLIT_JOB_KEY, null);
  }

  /* -------------------------------------------------------------- split */

  async function doSplit() {
    if (!job || !duration) return;
    setError(null);
    setSubmitting(true);
    try {
      const j = await runSplit(job.id, toRequest(hist.present, duration), mode, output);
      setJob(j);
      setEditing(false);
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
      const j = await cancelSplit(job.id);
      if ("id" in j) setJob(j);
    } catch {
      /* the next poll shows the real state */
    }
  }

  /* -------------------------------------------------------------- views */

  const showResults = !!job && job.task === "split" && (working || job.state === "done") && !editing;
  const failedToPrepare = !!job && !job.prepared && (job.state === "error" || job.state === "cancelled");
  const fetchingLink = source?.kind === "link" && (!job || !job.prepared) && !failedToPrepare;
  const showEditor = !!duration && !showResults && !failedToPrepare && !fetchingLink;
  const uploading = source?.kind === "file" && !source.uploadId && !source.error;
  const preparing = !!job && !job.prepared && !failedToPrepare;
  const reason = duration
    ? blockReason(hist.present, duration, { output, mode, maxParts: config?.max_parts ?? 100, preciseMaxSec: config?.precise_max_sec ?? 3600 })
    : null;
  const canSplit = !!job?.prepared && !working && !submitting && !reason;

  let buttonLabel = duration ? actionLabel(hist.present, duration, output) : "Split";
  if (source?.kind === "file" && source.error) buttonLabel = "Upload failed";
  else if (uploading) buttonLabel = `Uploading… ${Math.round(source.progress * 100)}%`;
  else if (preparing || (source?.kind === "file" && source.uploadId && !job)) buttonLabel = `Preparing the video… ${Math.round((job?.progress ?? 0) * 100)}%`;

  return (
    <div ref={rootRef} className="mx-auto max-w-5xl scroll-mt-24">
      <div className="space-y-5 rounded-[20px] border border-line bg-elev p-4 shadow-card sm:p-6">
        {!source && !job && (
          <>
            <SourcePicker
              allowLinks={config?.allow_links !== false}
              maxUploadMb={maxMb}
              dropTitle="Drop the video you want to split"
              initialTab={preset?.source}
              onFile={startUpload}
              onLink={startLink}
            />
            {error && <Alert>{error}</Alert>}
          </>
        )}

        {(source || job) && <SourceBar source={source} job={job} onClear={reset} />}

        {fetchingLink && (
          <div className="space-y-3 rounded-2xl border border-line bg-bg p-4" aria-live="polite">
            <p className="flex items-center gap-2 font-medium">
              <LoaderCircle className="size-5 animate-spin text-accent-ink" />
              {!job ? "Opening the link…" : job.state === "queued" && job.queue_position ? `Waiting in line (#${job.queue_position})` : job.stage}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Preparing" aria-valuenow={Math.round((job?.progress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(3, Math.round((job?.progress ?? 0) * 100))}%` }} />
            </div>
            <p className="text-xs text-muted">The video opens in the editor as soon as it&apos;s fetched.</p>
          </div>
        )}

        {failedToPrepare && (
          <div className="space-y-3">
            <Alert>{job?.state === "cancelled" ? "Cancelled." : job?.error}</Alert>
            <button type="button" onClick={reset} className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium">
              Use another video
            </button>
          </div>
        )}

        {source?.kind === "file" && !duration && !source.error && !failedToPrepare && (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted">
            <LoaderCircle className="size-4 animate-spin" /> Opening the video…
          </p>
        )}
        {source?.kind === "file" && source.error && !job && <Alert>{source.error}</Alert>}

        {showResults && job && (
          <SplitResults
            job={job}
            onEdit={() => {
              setEditing(true);
              setAutoOpen(false);
            }}
            onNew={reset}
            onCancel={cancel}
          />
        )}

        {showEditor && (
          <SplitEditor
            duration={duration!}
            fps={fps}
            videoUrl={videoUrl}
            portrait={height > width}
            cuts={cuts}
            canUndo={hist.past.length > 0}
            canRedo={hist.future.length > 0}
            onChange={(c) => {
              setNotice(null);
              change(c);
            }}
            onPreview={setPreview}
            onUndo={() => setHist(undo)}
            onRedo={() => setHist(redo)}
            analysis={analysis}
            filmstrip={job?.filmstrip ?? null}
            scenes={job?.scenes ?? null}
            preparing={!job?.prepared}
            fastOk={job?.fast_ok ?? true}
            fastKnown={!!job?.prepared}
            mode={mode}
            setMode={setMode}
            output={output}
            setOutput={setOutput}
            smart={smart}
            setSmart={setSmart}
            auto={auto}
            setAuto={setAuto}
            autoOpen={autoOpen}
            setAutoOpen={setAutoOpen}
            onAuto={(times) => {
              setNotice(null);
              change(fromCuts(times, duration!, minPart));
              autoApplied.current = null;
            }}
            minPart={minPart}
            sourceBytes={job?.info?.size ?? (source?.kind === "file" ? source.file.size : null)}
            locked={submitting}
          >
            <div className="space-y-2 border-t border-line pt-5">
              {notice && <p className="rounded-xl bg-accent-soft/60 px-3 py-2 text-xs text-fg">{notice}</p>}
              {error && <Alert>{error}</Alert>}
              {job?.state === "error" && job.prepared && <Alert>{job.error}</Alert>}
              {job?.state === "ready" && job.stage === "Split cancelled" && <p className="text-center text-xs text-muted">Split cancelled. Change anything and split again.</p>}
              <button
                type="button"
                onClick={doSplit}
                disabled={!canSplit}
                data-testid="split-button"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3.5 text-base font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                {submitting || uploading || preparing ? <LoaderCircle className="size-5 animate-spin" /> : <Scissors className="size-5" />}
                {buttonLabel}
              </button>
              {reason && !uploading && !preparing && <p className="text-center text-xs text-muted">{reason}</p>}
              {(uploading || preparing) && <p className="text-center text-xs text-muted">You can cut while it {uploading ? "uploads" : "gets ready"}.</p>}
              <p className="text-center text-xs text-subtle">
                Only split videos you own or have permission to use. Files are deleted automatically within {config?.ttl_hours ?? 24} hours.
              </p>
            </div>
          </SplitEditor>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bits */

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger">
      <CircleAlert className="mt-0.5 size-4 shrink-0" /> {children}
    </p>
  );
}

function SourceBar({ source, job, onClear }: { source: SourceState; job: SplitJob | null; onClear: () => void }) {
  const title = source?.kind === "file" ? source.file.name : source?.kind === "link" ? source.link.title : (job?.title ?? "Video");
  const info = job?.info;
  const meta = source?.kind === "file" ? source.meta : null;
  const w = info?.width ?? meta?.width;
  const h = info?.height ?? meta?.height;
  const d = info?.duration ?? meta?.duration ?? (source?.kind === "link" ? source.link.duration : null);
  const size = info?.size ?? (source?.kind === "file" ? source.file.size : null);
  const uploading = source?.kind === "file" && !source.uploadId && !source.error;
  const bits = [w && h ? `${w}×${h}` : null, d ? formatDuration(d) : null, source?.kind === "link" || job?.source.type === "link" ? "From link" : null].filter(Boolean);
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
          {size ? <span className="shrink-0 rounded-md bg-line px-2 py-0.5 text-xs font-medium">{formatSize(size)}</span> : null}
        </p>
        <p className="truncate text-xs text-muted">{bits.join(" · ")}</p>
        {uploading && (
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Upload" aria-valuenow={Math.round(source.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(source.progress * 100)}%` }} />
          </div>
        )}
      </div>
      <button type="button" onClick={onClear} aria-label="Use another video" title="Use another video" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg">
        <X className="size-4" />
      </button>
    </div>
  );
}
