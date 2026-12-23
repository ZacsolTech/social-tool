"use client";

/** The splitter's editing window, built like a video editor: the player, one toolbar (play, Split, Delete, undo,
 * zoom), the timeline of clips, then Auto split, the parts list and the output options. Click a clip to select it,
 * S splits at the playhead, Delete deletes the selected clip (again to restore it), Q / W delete everything before /
 * after the playhead in that clip. Playback skips deleted clips, so you watch what you'll get. All edits go through
 * `onChange` (one undo step each). */

import clsx from "clsx";
import { ArrowLeft, Download, LoaderCircle, Pause, Play, Redo2, RotateCcw, Scissors, Trash2, Undo2, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Analysis, Filmstrip } from "@/lib/split";
import {
  type Cuts,
  type Segment,
  type SplitMode,
  type SplitOutput,
  addCut,
  deleteSide,
  formatTime,
  moveCut,
  movePart,
  nextInSequence,
  partAt,
  removeCut,
  segments,
  seqTimeOf,
  sequence,
  setPart,
  sourceAt,
} from "@/lib/splitCore";
import { OutputOptions, PartsList } from "./Panels";
import { Timeline } from "./Timeline";

export type EditorProps = {
  duration: number;
  fps: number;
  videoUrl: string | null;
  cuts: Cuts;
  canUndo: boolean;
  canRedo: boolean;
  onChange: (next: Cuts) => void;
  onPreview: (next: Cuts | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  analysis: Analysis | null;
  filmstrip: Filmstrip | null;
  preparing: boolean;
  fastOk: boolean;
  fastKnown: boolean;
  mode: SplitMode;
  output: SplitOutput;
  setOutput: (o: SplitOutput) => void;
  minPart: number;
  locked: boolean;
  /** Top bar: the video's name, its size / length (or upload progress), the export button, messages. */
  title: string;
  subtitle: string;
  progress: number | null;
  action: { label: string; disabled: boolean; busy: boolean; reason: string | null; onClick: () => void };
  messages: React.ReactNode;
  onClose: () => void;
};

/* ------------------------------------------------------------------ player clock */

function useClock(video: React.RefObject<HTMLVideoElement | null>, url: string | null, onFrame: (t: number) => void) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frame = useRef(onFrame);
  frame.current = onFrame;
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      setTime(v.currentTime);
      frame.current(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    const play = () => {
      setPlaying(true);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      setPlaying(false);
      cancelAnimationFrame(raf);
      setTime(v.currentTime);
    };
    const sync = () => {
      if (v.paused) setTime(v.currentTime);
    };
    v.addEventListener("play", play);
    v.addEventListener("pause", stop);
    // The video's own end may not be the edit's end (a part from the end can be moved earlier): let onFrame decide.
    const ended = () => {
      stop();
      const t = v.currentTime;
      frame.current(t);
      if (v.currentTime !== t) v.play().catch(() => undefined);
    };
    v.addEventListener("ended", ended);
    v.addEventListener("seeked", sync);
    v.addEventListener("loadedmetadata", sync);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener("play", play);
      v.removeEventListener("pause", stop);
      v.removeEventListener("ended", ended);
      v.removeEventListener("seeked", sync);
      v.removeEventListener("loadedmetadata", sync);
    };
  }, [video, url]);
  return { time, setTime, playing };
}

function isTyping(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
}

/* ------------------------------------------------------------------ editor */

export function SplitEditor(p: EditorProps) {
  const { duration, cuts } = p;
  const video = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const lastPart = useRef<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [ratio, setRatio] = useState(16 / 9);
  const [selected, setSelected] = useState<number | null>(null);
  const scrubbing = useRef(false);

  const segs = useMemo(() => segments(cuts, duration), [cuts, duration]);
  const seq = useMemo(() => sequence(cuts, duration), [cuts, duration]);
  const atEnd = useRef(false);

  // Playback follows the edit: at the end of a part it goes on with the next kept part in the order you set, so
  // deleted clips are skipped and moved parts play where you put them. A deleted clip still plays if you start
  // inside it, so you can check what you deleted. "Play this part" stops at the part's end.
  const onFrame = useCallback(
    (t: number) => {
      const v = video.current;
      if (!v) return;
      if (stopAt.current != null && t >= stopAt.current - 0.02) {
        stopAt.current = null;
        v.pause();
        return;
      }
      const i = partAt(cuts, t);
      const last = lastPart.current;
      const cur = last == null ? undefined : segs[last];
      if (!cur || scrubbing.current) {
        lastPart.current = i;
        return;
      }
      // Moved somewhere else (not by running off the end of the part): just follow.
      if (i !== cur.index && (t < cur.end - 0.05 || t > cur.end + 0.5)) {
        lastPart.current = i;
        return;
      }
      const next = nextInSequence(seq, cur.index);
      const joined = !!next && Math.abs(next.start - cur.end) < 1e-3;
      if (i === cur.index && (t < cur.end - 0.03 || joined)) return;
      if (joined && i === next!.index) {
        lastPart.current = i;
        return;
      }
      if (next) {
        v.currentTime = next.start;
        lastPart.current = next.index;
        return;
      }
      // The end of the edit.
      v.pause();
      v.currentTime = Math.max(cur.start, cur.end - 0.01);
      atEnd.current = true;
    },
    [segs, seq, cuts],
  );
  const { time, setTime, playing } = useClock(video, p.videoUrl, onFrame);
  const current = partAt(cuts, time);
  // The clip Delete acts on: the one you clicked (or that a split just made), else the one under the playhead.
  const active = selected != null && selected < segs.length ? selected : current;
  const seg = segs[active];

  const seek = useCallback(
    (t: number) => {
      const v = Math.max(0, Math.min(duration, t));
      atEnd.current = false;
      if (video.current && !videoError) video.current.currentTime = v;
      lastPart.current = partAt(cuts, v);
      setTime(v);
    },
    [duration, setTime, videoError, cuts],
  );
  const togglePlay = useCallback(() => {
    const v = video.current;
    if (!v || videoError) return;
    stopAt.current = null;
    if (v.paused) {
      // At the end of the edit, play it again from its first kept part.
      const first = seq.find((s) => s.keep) ?? seq[0];
      if (atEnd.current || (seq[seq.length - 1].index === partAt(cuts, v.currentTime) && v.currentTime >= duration - 0.05)) v.currentTime = first.start;
      atEnd.current = false;
      lastPart.current = partAt(cuts, v.currentTime);
      v.play().catch(() => undefined);
    } else v.pause();
  }, [duration, videoError, cuts, seq]);
  const step = useCallback(
    (sec: number) => {
      video.current?.pause();
      seek(time + sec);
    },
    [seek, time],
  );
  const playPart = (s: Segment) => {
    const v = video.current;
    setSelected(s.index);
    if (!v || videoError) return seek(s.start);
    v.currentTime = s.start;
    lastPart.current = s.index;
    setTime(s.start);
    stopAt.current = s.end;
    v.play().catch(() => undefined);
  };

  /* -------------------------------------------------------------- edits */

  const fast = p.mode === "fast" && p.fastOk && !!p.analysis?.keyframes.length;
  /** The playhead, or the nearest keyframe in Fast mode (lossless cuts can only land there). */
  const cutPoint = useCallback(() => {
    if (!fast) return time;
    const ks = p.analysis!.keyframes;
    return ks.reduce((a, k) => (Math.abs(k - time) < Math.abs(a - time) ? k : a), ks[0] ?? time);
  }, [fast, time, p.analysis]);

  const splitHere = useCallback(() => {
    const t = cutPoint();
    const next = addCut(cuts, t, duration, p.minPart);
    if (!next) return;
    p.onChange(next);
    // Select the piece that ends here: split at the start of a bad bit, play, split at its end, press Delete.
    setSelected(partAt(next, t - 1e-3));
  }, [cutPoint, cuts, duration, p]);
  const toggleDelete = useCallback(
    (i: number) => {
      if (!segs[i]) return;
      p.onChange(setPart(cuts, i, { keep: !segs[i].keep }));
      setSelected(i);
    },
    [segs, cuts, p],
  );
  const deleteAround = useCallback(
    (side: "before" | "after") => {
      const t = cutPoint();
      const here = partAt(cuts, t);
      const probe = side === "before" ? t - p.minPart / 2 : t + p.minPart / 2;
      // At a clip's edge Q / W remove the clip next to it on the timeline (after a reorder that may not be the
      // part next to it in the video).
      if (probe > 0 && probe < duration && partAt(cuts, probe) !== here) {
        const pos = seq.findIndex((s) => s.index === here);
        const other = seq[side === "before" ? pos - 1 : pos + 1];
        if (other?.keep) p.onChange(setPart(cuts, other.index, { keep: false }));
        setSelected(null);
        return;
      }
      const r = deleteSide(cuts, t, side, duration, p.minPart);
      if (!r) return;
      p.onChange(r.cuts);
      setSelected(null);
    },
    [cuts, cutPoint, duration, p, seq],
  );
  const jumpCut = useCallback(
    (dir: -1 | 1) => {
      // Part boundaries in the order the timeline shows them.
      const head = seqTimeOf(seq, cuts, time);
      const edges = [...seq.map((s) => s.at), duration];
      const x = dir < 0 ? [...edges].reverse().find((e) => e < head - 0.05) : edges.find((e) => e > head + 0.05);
      if (x !== undefined) {
        video.current?.pause();
        seek(sourceAt(seq, x).t);
        setSelected(null);
      }
    },
    [cuts, duration, time, seek, seq],
  );

  // Keyboard shortcuts (not while typing in a field).
  useEffect(() => {
    if (p.locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return e.shiftKey ? p.onRedo() : p.onUndo();
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        return p.onRedo();
      }
      if (mod || e.altKey) return;
      const onButton = (e.target as HTMLElement | null)?.closest?.("button, a, summary, [role=slider][tabindex='0']");
      switch (e.key) {
        case " ":
        case "k":
        case "K":
          if (onButton && e.key === " ") return;
          e.preventDefault();
          return togglePlay();
        case "s":
        case "S":
          e.preventDefault();
          return splitHere();
        case "Delete":
        case "Backspace":
          if (onButton?.getAttribute("role") === "slider") return; // a focused cut: the timeline removes the cut
          e.preventDefault();
          return toggleDelete(active);
        case "q":
        case "Q":
          e.preventDefault();
          return deleteAround("before");
        case "w":
        case "W":
          e.preventDefault();
          return deleteAround("after");
        case "ArrowLeft":
          if (onButton?.getAttribute("role") === "slider") return;
          e.preventDefault();
          return step(e.shiftKey ? -1 : -1 / p.fps);
        case "ArrowRight":
          if (onButton?.getAttribute("role") === "slider") return;
          e.preventDefault();
          return step(e.shiftKey ? 1 : 1 / p.fps);
        case "ArrowUp":
          e.preventDefault();
          return jumpCut(-1);
        case "ArrowDown":
          e.preventDefault();
          return jumpCut(1);
        case "Home":
          e.preventDefault();
          return seek(seq[0].start);
        case "End":
          e.preventDefault();
          return seek(seq[seq.length - 1].end);
        case "Escape":
          return setSelected(null);
        case "m":
        case "M":
          return setMuted((m) => !m);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);
  useEffect(() => setVideoError(false), [p.videoUrl]);

  // Full screen: the page behind doesn't scroll.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const controls = (
    <>
      <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? "Pause (Space)" : "Play (Space)"}
        title={playing ? "Pause (Space)" : "Play (Space)"}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-fg text-bg transition-transform active:scale-95"
      >
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <span className="mr-1 font-mono text-sm tabular-nums" data-testid="clock">
        {formatTime(seqTimeOf(seq, cuts, time), 2)} <span className="hidden text-subtle sm:inline">/ {formatTime(duration, 2)}</span>
      </span>
      </div>
      <div className="flex items-center gap-1.5 sm:mx-auto sm:gap-2">
      <ToolButton onClick={splitHere} title="Split at the playhead (S)" tone="accent">
        <Scissors className="size-4" /> Split <Kbd>S</Kbd>
      </ToolButton>
      <ToolButton onClick={() => toggleDelete(active)} title={seg?.keep === false ? "Restore the selected clip (Delete)" : "Delete the selected clip (Delete)"}>
        {seg?.keep === false ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />}
        <span className="sr-only sm:not-sr-only">{seg?.keep === false ? "Restore" : "Delete"}</span> <Kbd>Del</Kbd>
      </ToolButton>
      </div>
      <div className="flex items-center">
      <IconButton label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
        <Undo2 className="size-4" />
      </IconButton>
      <IconButton label="Redo (Ctrl+Y)" onClick={p.onRedo} disabled={!p.canRedo} className="hidden sm:grid">
        <Redo2 className="size-4" />
      </IconButton>
      <IconButton label={muted ? "Sound on (M)" : "Mute (M)"} onClick={() => setMuted((m) => !m)} className="hidden sm:grid">
        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </IconButton>
      </div>
    </>
  );

  return createPortal(
    <div
      className="editor-in fixed inset-0 z-[100] flex flex-col bg-bg text-fg"
      role="dialog"
      aria-modal="true"
      aria-label="Video splitter editor"
      data-testid="editor"
    >
      {/* top bar: back, the video, export */}
      <header className="relative flex h-14 shrink-0 items-center gap-2 border-b border-line bg-elev px-2 sm:gap-3 sm:px-4">
        <button
          type="button"
          onClick={p.onClose}
          aria-label="Close the editor"
          title="Close the editor (your cuts are kept)"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg"
        >
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold tracking-[-0.01em]">{p.title}</p>
          <p className="truncate font-mono text-[11px] text-subtle">{p.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={p.action.onClick}
          disabled={p.action.disabled}
          title={p.action.reason ?? undefined}
          data-testid="split-button"
          className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_6px_18px_-8px_var(--accent)] transition-[background-color,transform] hover:bg-accent-hover active:scale-[0.98] disabled:opacity-60 disabled:shadow-none sm:px-4"
        >
          {p.action.busy ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
          {p.action.label}
        </button>
        {p.progress != null && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-line" role="progressbar" aria-label="Upload" aria-valuenow={Math.round(p.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(p.progress * 100)}%` }} />
          </div>
        )}
      </header>
      {p.messages}

      <div className={clsx("flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:flex-row lg:overflow-hidden", p.locked && "pointer-events-none select-none opacity-60")} aria-disabled={p.locked || undefined}>
        {/* the video, the tools and the timeline */}
        {/* Phones scroll the whole editor (video, timeline, output, parts) as one page; on desktop the video and
            timeline fill the left and the parts list scrolls on its own. */}
        <div className="flex min-w-0 shrink-0 flex-col lg:min-h-0 lg:flex-1 lg:shrink">
          <div className="relative grid h-[34vh] shrink-0 place-items-center bg-raised p-2 [container-type:size] sm:h-[42vh] sm:p-4 lg:h-auto lg:min-h-0 lg:flex-1 lg:p-6">
            <div
              className="relative grid max-h-full place-items-center overflow-hidden rounded-lg bg-black shadow-[0_12px_40px_-12px_rgba(0,0,0,0.45)] ring-1 ring-black/10 sm:rounded-xl dark:ring-white/10"
              style={{ aspectRatio: ratio, width: `min(100cqw, 100cqh * ${ratio})` }}
            >
            {p.videoUrl && !videoError ? (
              <video
                ref={video}
                key={p.videoUrl}
                src={p.videoUrl}
                playsInline
                preload="auto"
                onClick={togglePlay}
                onError={() => setVideoError(true)}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
                }}
                className="absolute inset-0 size-full cursor-pointer object-contain"
                data-testid="player"
              />
            ) : (
              <p className="max-w-md p-6 text-center text-sm text-white/70">
                {videoError
                  ? "Your browser can't play this video's format, but you can still split it: the pictures on the timeline show where you are."
                  : "Loading the video…"}
              </p>
            )}
            {seg && !seg.keep && (
              <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-xs font-medium text-white">
                <Trash2 className="size-3.5" /> Deleted clip
              </span>
            )}
            </div>
          </div>

          <div className="shrink-0 border-t border-line bg-elev px-3 pb-3 pt-2.5 sm:px-4">
            <Timeline
              duration={duration}
              cuts={cuts}
              time={time}
              playing={playing}
              selected={active}
              filmstrip={p.filmstrip}
              peaks={p.analysis?.peaks ?? null}
              pauses={p.analysis?.pauses ?? []}
              keyframes={fast ? p.analysis!.keyframes : null}
              preparing={p.preparing}
              controls={controls}
              onSeek={(t) => {
                stopAt.current = null;
                seek(t);
              }}
              onScrub={(a) => {
                scrubbing.current = a;
              }}
              onMoveCut={(i, t, commit) => {
                const next = moveCut(cuts, i, t, duration, p.minPart);
                if (commit) {
                  p.onPreview(null);
                  p.onChange(next);
                } else p.onPreview(next);
              }}
              onRemoveCut={(i) => {
                p.onChange(removeCut(cuts, i));
                setSelected(null);
              }}
              onAddCut={(t) => {
                const next = addCut(cuts, t, duration, p.minPart);
                if (next) p.onChange(next);
              }}
              onSelect={setSelected}
            />
            {/* keyboard shortcuts */}
            <div className="mt-2 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted lg:flex" data-testid="status">
              <Key k="Space">play</Key>
              <Key k="S">split</Key>
              <Key k="Del">delete</Key>
              <Key k="Q / W">delete before / after playhead</Key>
              <Key k="← →">frame</Key>
              <Key k="Ctrl Z">undo</Key>
            </div>
          </div>
        </div>

        {/* what you get: the output and the parts */}
        <aside className="flex shrink-0 flex-col border-t border-line lg:min-h-0 lg:w-80 lg:border-l lg:border-t-0 xl:w-96">
          <div className="shrink-0 border-b border-line p-3 sm:px-4">
            <OutputOptions output={p.output} setOutput={p.setOutput} locked={p.locked} />
          </div>
          <div className="p-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pb-3">
            <PartsList
              cuts={cuts}
              duration={duration}
              current={active}
              locked={p.locked}
              onSeek={(s) => {
                stopAt.current = null;
                setSelected(s.index);
                seek(s.start);
              }}
              onPlay={playPart}
              onRename={(i, name) => p.onChange(setPart(cuts, i, { name }))}
              onToggleKeep={toggleDelete}
              onMove={(i, to) => p.onChange(movePart(cuts, duration, i, to))}
            />
          </div>
        </aside>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ bits */

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="hidden rounded bg-black/10 px-1 font-mono text-[10px] leading-4 opacity-80 sm:inline dark:bg-white/15">{children}</kbd>;
}

function Key({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <kbd className="rounded border border-line-strong bg-elev px-1 font-mono text-[10px] leading-4 text-fg shadow-[0_1px_0_var(--line-strong)]">{k}</kbd>
      {children}
    </span>
  );
}

function ToolButton({ onClick, title, tone, children }: { onClick: () => void; title: string; tone?: "accent"; children: React.ReactNode }) {
  // Pressable: a small press-down so it feels like a tool, not a link.
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={clsx(
        "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-[background-color,border-color,transform] active:scale-[0.97] sm:px-3",
        tone === "accent"
          ? "bg-accent text-accent-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-accent-hover"
          : "border border-line-strong bg-elev hover:border-fg/40 hover:bg-raised",
      )}
    >
      {children}
    </button>
  );
}

function IconButton({ label, onClick, disabled, className, children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={clsx("grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent", className)}
    >
      {children}
    </button>
  );
}
