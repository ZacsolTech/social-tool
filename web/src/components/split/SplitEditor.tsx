"use client";

/** The splitter's editing window, built like a video editor: the player, one toolbar (play, Split, Delete, undo,
 * zoom), the timeline of clips, then Auto split, the parts list and the output options. Click a clip to select it,
 * S splits at the playhead, Delete deletes the selected clip (again to restore it), Q / W delete everything before /
 * after the playhead in that clip. Playback skips deleted clips, so you watch what you'll get. All edits go through
 * `onChange` (one undo step each). */

import clsx from "clsx";
import { Pause, Play, Redo2, RotateCcw, Scissors, Trash2, Undo2, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Analysis, Filmstrip } from "@/lib/split";
import {
  type Cuts,
  type Hints,
  type Segment,
  type SplitMode,
  type SplitOutput,
  addCut,
  deleteSide,
  formatLength,
  formatTime,
  keyframeSpacing,
  moveCut,
  partAt,
  removeCut,
  segments,
  setPart,
} from "@/lib/splitCore";
import { type AutoChoice, AutoSplit, OutputOptions, PartsList } from "./Panels";
import { Timeline } from "./Timeline";

export type EditorProps = {
  duration: number;
  fps: number;
  videoUrl: string | null;
  portrait: boolean;
  cuts: Cuts;
  canUndo: boolean;
  canRedo: boolean;
  onChange: (next: Cuts) => void;
  onPreview: (next: Cuts | null) => void;
  onUndo: () => void;
  onRedo: () => void;
  analysis: Analysis | null;
  filmstrip: Filmstrip | null;
  scenes: { state: string; progress: number; max_sec: number } | null;
  preparing: boolean;
  fastOk: boolean;
  fastKnown: boolean;
  mode: SplitMode;
  setMode: (m: SplitMode) => void;
  output: SplitOutput;
  setOutput: (o: SplitOutput) => void;
  smart: boolean;
  setSmart: (v: boolean) => void;
  auto: AutoChoice;
  setAuto: (a: AutoChoice) => void;
  autoOpen: boolean;
  setAutoOpen: (v: boolean) => void;
  onAuto: (cuts: number[]) => void;
  minPart: number;
  sourceBytes: number | null;
  locked: boolean;
  /** The Split button and what's around it. */
  children: React.ReactNode;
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
    v.addEventListener("ended", stop);
    v.addEventListener("seeked", sync);
    v.addEventListener("loadedmetadata", sync);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener("play", play);
      v.removeEventListener("pause", stop);
      v.removeEventListener("ended", stop);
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
  const [selected, setSelected] = useState<number | null>(null);
  const scrubbing = useRef(false);

  const segs = useMemo(() => segments(cuts, duration), [cuts, duration]);

  // While playing: stop at the end of "play this part"; jump over a deleted clip when playback runs into it (but
  // play it if you start inside it, so you can check what you deleted).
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
      if (i !== lastPart.current && lastPart.current != null && !scrubbing.current && segs[i] && !segs[i].keep) {
        const next = segs.find((x) => x.keep && x.index > i);
        if (next) {
          v.currentTime = next.start;
          lastPart.current = next.index;
        } else {
          v.pause();
          lastPart.current = i;
        }
        return;
      }
      lastPart.current = i;
    },
    [segs, cuts],
  );
  const { time, setTime, playing } = useClock(video, p.videoUrl, onFrame);
  const current = partAt(cuts, time);
  // The clip Delete acts on: the one you clicked (or that a split just made), else the one under the playhead.
  const active = selected != null && selected < segs.length ? selected : current;
  const seg = segs[active];

  const seek = useCallback(
    (t: number) => {
      const v = Math.max(0, Math.min(duration, t));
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
      if (v.currentTime >= duration - 0.05) v.currentTime = 0;
      lastPart.current = partAt(cuts, v.currentTime);
      v.play().catch(() => undefined);
    } else v.pause();
  }, [duration, videoError, cuts]);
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
      const r = deleteSide(cuts, cutPoint(), side, duration, p.minPart);
      if (!r) return;
      p.onChange(r.cuts);
      setSelected(null);
    },
    [cuts, cutPoint, duration, p],
  );
  const jumpCut = useCallback(
    (dir: -1 | 1) => {
      const edges = [0, ...cuts.cuts, duration];
      const t = dir < 0 ? [...edges].reverse().find((e) => e < time - 0.05) : edges.find((e) => e > time + 0.05);
      if (t !== undefined) {
        video.current?.pause();
        seek(t);
        setSelected(null);
      }
    },
    [cuts, duration, time, seek],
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
          return seek(0);
        case "End":
          e.preventDefault();
          return seek(duration);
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

  const hints: Hints = useMemo(
    () => ({ pauses: p.analysis?.pauses ?? [], scenes: p.analysis?.scenes ?? null, keyframes: p.analysis?.keyframes ?? [] }),
    [p.analysis],
  );

  // When the editor opens below the fold (under the page's intro), bring the player and the timeline into view.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = root.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.4) root.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const controls = (
    <>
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
        {formatTime(time, 2)} <span className="hidden text-subtle sm:inline">/ {formatTime(duration, 2)}</span>
      </span>
      <ToolButton onClick={splitHere} title="Split at the playhead (S)" tone="accent">
        <Scissors className="size-4" /> Split <Kbd>S</Kbd>
      </ToolButton>
      <ToolButton onClick={() => toggleDelete(active)} title={seg?.keep === false ? "Restore the selected clip (Delete)" : "Delete the selected clip (Delete)"}>
        {seg?.keep === false ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />}
        {seg?.keep === false ? "Restore" : "Delete"} <Kbd>Del</Kbd>
      </ToolButton>
      <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" />
      <IconButton label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
        <Undo2 className="size-4" />
      </IconButton>
      <IconButton label="Redo (Ctrl+Y)" onClick={p.onRedo} disabled={!p.canRedo}>
        <Redo2 className="size-4" />
      </IconButton>
      <IconButton label={muted ? "Sound on (M)" : "Mute (M)"} onClick={() => setMuted((m) => !m)} className="hidden sm:grid">
        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </IconButton>
    </>
  );

  return (
    <div ref={root} className={clsx("scroll-mt-20 space-y-4", p.locked && "pointer-events-none select-none opacity-60")} aria-disabled={p.locked || undefined}>
      {/* player */}
      <div className="overflow-hidden rounded-2xl bg-black">
        <div className={clsx("relative mx-auto", p.portrait ? "max-w-[min(100%,24rem)]" : "max-w-full")}>
          {p.videoUrl && !videoError ? (
            <video
              ref={video}
              key={p.videoUrl}
              src={p.videoUrl}
              playsInline
              preload="auto"
              onClick={togglePlay}
              onError={() => setVideoError(true)}
              className="mx-auto block max-h-[44vh] w-full cursor-pointer bg-black object-contain"
              style={{ aspectRatio: p.portrait ? "9/16" : "16/9" }}
              data-testid="player"
            />
          ) : (
            <div className="grid aspect-video max-h-[44vh] w-full place-items-center p-6 text-center text-sm text-white/70">
              {videoError
                ? "Your browser can't play this video's format, but you can still split it: the pictures on the timeline show where you are."
                : "Loading the video…"}
            </div>
          )}
          {seg && !seg.keep && (
            <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-xs font-medium text-white">
              <Trash2 className="size-3.5" /> Deleted clip
            </span>
          )}
        </div>
      </div>

      <div>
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

        {/* what Delete acts on, and the keys */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted" data-testid="status">
          {seg && (
            <span className="truncate">
              <span className="font-medium text-fg">
                Clip {active + 1}
                {seg.name ? ` · ${seg.name}` : ""}
              </span>{" "}
              {formatTime(seg.start, 1)} – {formatTime(seg.end, 1)} · {formatLength(seg.end - seg.start)}
              {!seg.keep && <span className="font-medium text-danger"> · deleted</span>}
            </span>
          )}
          <span className="hidden items-center gap-3 lg:flex">
            <Key k="Space">play</Key>
            <Key k="S">split</Key>
            <Key k="Del">delete</Key>
            <Key k="Q / W">delete before / after playhead</Key>
            <Key k="← →">frame</Key>
            <Key k="Ctrl Z">undo</Key>
          </span>
        </div>
      </div>

      <PartsList
        cuts={cuts}
        duration={duration}
        current={active}
        filmstrip={p.filmstrip}
        sourceBytes={p.mode === "fast" ? p.sourceBytes : null}
        locked={p.locked}
        onSeek={(s) => {
          stopAt.current = null;
          setSelected(s.index);
          seek(s.start);
        }}
        onPlay={playPart}
        onRename={(i, name) => p.onChange(setPart(cuts, i, { name }))}
        onToggleKeep={toggleDelete}
      />

      <AutoSplit
        open={p.autoOpen}
        onToggle={p.setAutoOpen}
        choice={p.auto}
        setChoice={p.setAuto}
        smart={p.smart}
        setSmart={p.setSmart}
        duration={duration}
        hints={hints}
        fast={fast}
        minPart={p.minPart}
        scenes={p.scenes}
        hasCuts={cuts.cuts.length > 0}
        analysed={!!p.analysis}
        onApply={(c) => {
          p.onAuto(c);
          setSelected(null);
        }}
      />

      <OutputOptions
        output={p.output}
        setOutput={p.setOutput}
        mode={p.mode}
        setMode={p.setMode}
        fastOk={p.fastOk}
        fastKnown={p.fastKnown}
        keySpacing={p.analysis ? keyframeSpacing(p.analysis.keyframes, duration) : null}
        cuts={cuts}
        duration={duration}
        locked={p.locked}
      />

      {p.children}
    </div>
  );
}

/* ------------------------------------------------------------------ bits */

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="hidden rounded bg-black/10 px-1 font-mono text-[10px] leading-4 opacity-80 sm:inline dark:bg-white/15">{children}</kbd>;
}

function Key({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <kbd className="rounded border border-line-strong bg-elev px-1 font-mono text-[10px] leading-4 text-fg">{k}</kbd>
      {children}
    </span>
  );
}

function ToolButton({ onClick, title, tone, children }: { onClick: () => void; title: string; tone?: "accent"; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={clsx(
        "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors sm:px-3",
        tone === "accent" ? "bg-accent text-accent-fg hover:bg-accent-hover" : "border border-line-strong hover:border-fg",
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
