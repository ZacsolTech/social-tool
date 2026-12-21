"use client";

/** The splitter's editing window: the player and its transport, the timeline, the part under the playhead,
 * Auto split, the parts list and the output options. All edits go through `onChange` (one undo step each). */

import clsx from "clsx";
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  ChevronFirst,
  ChevronLast,
  Eye,
  EyeOff,
  Keyboard,
  Pause,
  Play,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Analysis, Filmstrip } from "@/lib/split";
import {
  type Cuts,
  type Hints,
  type Segment,
  type SplitMode,
  type SplitOutput,
  addCut,
  formatLength,
  formatTime,
  keyframeSpacing,
  moveCut,
  parseTime,
  partAt,
  removeCut,
  segments,
  setPart,
  setPartEdge,
} from "@/lib/splitCore";
import { PART_COLORS } from "./colors";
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
  const [previewKept, setPreviewKept] = useState(false);
  const [muted, setMuted] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const scrubbing = useRef(false);

  const segs = useMemo(() => segments(cuts, duration), [cuts, duration]);
  const anyRemoved = segs.some((s) => !s.keep);

  // While playing: stop at the end of "play this part", skip removed parts in "preview kept parts".
  const onFrame = useCallback(
    (t: number) => {
      const v = video.current;
      if (!v) return;
      if (stopAt.current != null && t >= stopAt.current - 0.02) {
        stopAt.current = null;
        v.pause();
        return;
      }
      if (previewKept && anyRemoved && !scrubbing.current) {
        const s = segs[partAt(cuts, t)];
        if (s && !s.keep) {
          const next = segs.find((x) => x.keep && x.start >= s.end - 1e-3);
          if (next) v.currentTime = next.start;
          else v.pause();
        }
      }
    },
    [previewKept, anyRemoved, segs, cuts],
  );
  const { time, setTime, playing } = useClock(video, p.videoUrl, onFrame);
  const current = partAt(cuts, time);
  const seg = segs[current];

  const seek = useCallback(
    (t: number) => {
      const v = Math.max(0, Math.min(duration, t));
      if (video.current && !videoError) video.current.currentTime = v;
      setTime(v);
    },
    [duration, setTime, videoError],
  );
  const togglePlay = useCallback(() => {
    const v = video.current;
    if (!v || videoError) return;
    stopAt.current = null;
    if (v.paused) {
      if (v.currentTime >= duration - 0.05) v.currentTime = 0;
      v.play().catch(() => undefined);
    } else v.pause();
  }, [duration, videoError]);
  const step = useCallback(
    (sec: number) => {
      video.current?.pause();
      seek(time + sec);
    },
    [seek, time],
  );
  const playPart = (s: Segment) => {
    const v = video.current;
    if (!v || videoError) return seek(s.start);
    v.currentTime = s.start;
    setTime(s.start);
    stopAt.current = s.end;
    v.play().catch(() => undefined);
  };

  /* -------------------------------------------------------------- edits */

  const fast = p.mode === "fast" && p.fastOk && !!p.analysis?.keyframes.length;
  const splitHere = useCallback(() => {
    let t = time;
    if (fast) {
      const ks = p.analysis!.keyframes;
      t = ks.reduce((a, k) => (Math.abs(k - time) < Math.abs(a - time) ? k : a), ks[0] ?? time);
    }
    const next = addCut(cuts, t, duration, p.minPart);
    if (next) p.onChange(next);
  }, [time, fast, p, cuts, duration]);
  const jumpCut = useCallback(
    (dir: -1 | 1) => {
      const edges = [0, ...cuts.cuts, duration];
      const t = dir < 0 ? [...edges].reverse().find((e) => e < time - 0.05) : edges.find((e) => e > time + 0.05);
      if (t !== undefined) seek(t);
    },
    [cuts, duration, time, seek],
  );
  const setEdge = (edge: "start" | "end", t: number) => {
    const next = setPartEdge(cuts, current, edge, t, duration, p.minPart);
    if (next !== cuts) p.onChange(next);
  };
  const toggleKeep = (i: number) => p.onChange(setPart(cuts, i, { keep: !segs[i].keep }));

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
      const onButton = (e.target as HTMLElement | null)?.closest?.("button, a, summary");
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
        case "ArrowLeft":
          e.preventDefault();
          return step(e.shiftKey ? -1 : -1 / p.fps);
        case "ArrowRight":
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
        case "Delete":
        case "Backspace":
          e.preventDefault();
          return toggleKeep(current);
        case "[":
          e.preventDefault();
          return setEdge("start", time);
        case "]":
          e.preventDefault();
          return setEdge("end", time);
        case "m":
        case "M":
          return setMuted((m) => !m);
        case "?":
          return setShowKeys((v) => !v);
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
  const color = PART_COLORS[current % PART_COLORS.length];

  // When the editor opens below the fold (under the page's intro), bring the player and the timeline into view.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = root.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.4) root.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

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
          {previewKept && anyRemoved && (
            <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/70 px-2 py-1 text-xs font-medium text-white">Previewing kept parts</span>
          )}
        </div>
      </div>

      {/* transport */}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <IconButton label="Previous cut (↑)" onClick={() => jumpCut(-1)}>
          <ChevronFirst className="size-4" />
        </IconButton>
        <IconButton label={`Back 1 frame (←)`} onClick={() => step(-1 / p.fps)}>
          <SkipBack className="size-4" />
        </IconButton>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Pause (Space)" : "Play (Space)"}
          className="grid size-10 place-items-center rounded-full bg-fg text-bg transition-transform active:scale-95"
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
        <IconButton label="Forward 1 frame (→)" onClick={() => step(1 / p.fps)}>
          <SkipForward className="size-4" />
        </IconButton>
        <IconButton label="Next cut (↓)" onClick={() => jumpCut(1)}>
          <ChevronLast className="size-4" />
        </IconButton>
        <span className="ml-1.5 font-mono text-sm tabular-nums" data-testid="clock">
          {formatTime(time, 2)} <span className="text-subtle">/ {formatTime(duration, 2)}</span>
        </span>
        <IconButton label={muted ? "Sound on (M)" : "Mute (M)"} onClick={() => setMuted((m) => !m)}>
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </IconButton>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
            <Undo2 className="size-4" />
          </IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" onClick={p.onRedo} disabled={!p.canRedo}>
            <Redo2 className="size-4" />
          </IconButton>
          <button
            type="button"
            onClick={splitHere}
            className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accent-fg transition-colors hover:bg-accent-hover"
          >
            <Scissors className="size-4" /> Split here <kbd className="hidden rounded bg-white/20 px-1 font-mono text-[11px] sm:inline">S</kbd>
          </button>
        </div>
      </div>

      <Timeline
        duration={duration}
        cuts={cuts}
        time={time}
        playing={playing}
        selected={current}
        filmstrip={p.filmstrip}
        peaks={p.analysis?.peaks ?? null}
        pauses={p.analysis?.pauses ?? []}
        scenes={p.analysis?.scenes ?? null}
        keyframes={fast ? p.analysis!.keyframes : null}
        preparing={p.preparing}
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
        onRemoveCut={(i) => p.onChange(removeCut(cuts, i))}
        onAddCut={(t) => {
          const next = addCut(cuts, t, duration, p.minPart);
          if (next) p.onChange(next);
        }}
        onSelect={() => undefined}
      />

      {/* the part under the playhead */}
      {seg && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-bg px-3 py-2.5" data-testid="current-part">
          <span className={clsx("grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold text-white", seg.keep ? color.chip : "bg-subtle")}>{current + 1}</span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-medium">{seg.name || `Part ${current + 1}`}</span>
            <TimeField label="Start" value={seg.start} onCommit={(t) => setEdge("start", t)} />
            <span className="text-subtle">–</span>
            <TimeField label="End" value={seg.end} onCommit={(t) => setEdge("end", t)} />
            <span className="text-xs text-muted">{formatLength(seg.end - seg.start)}</span>
            {!seg.keep && <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[11px] font-medium text-danger">Removed</span>}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <SmallButton onClick={() => setEdge("start", time)} title="Start this part at the playhead ([)">
              <ArrowLeftToLine className="size-3.5" /> Start here
            </SmallButton>
            <SmallButton onClick={() => setEdge("end", time)} title="End this part at the playhead (])">
              End here <ArrowRightToLine className="size-3.5" />
            </SmallButton>
            <SmallButton onClick={() => playPart(seg)} title="Play this part">
              <Play className="size-3.5" /> Play part
            </SmallButton>
            <SmallButton onClick={() => toggleKeep(current)} title="Remove or keep this part (Delete)" tone={seg.keep ? "danger" : "ok"}>
              {seg.keep ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} {seg.keep ? "Remove" : "Keep"}
            </SmallButton>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        {anyRemoved ? (
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={previewKept} onChange={(e) => setPreviewKept(e.target.checked)} className="size-4 accent-[var(--accent)]" />
            Preview kept parts (skip removed ones while playing)
          </label>
        ) : (
          <span>Tip: press S while it plays to cut on the beat.</span>
        )}
        <button type="button" onClick={() => setShowKeys((v) => !v)} className="inline-flex items-center gap-1 hover:text-fg" aria-expanded={showKeys}>
          <Keyboard className="size-3.5" /> Shortcuts
        </button>
      </div>
      {showKeys && <Shortcuts />}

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
        onApply={p.onAuto}
      />

      <PartsList
        cuts={cuts}
        duration={duration}
        current={current}
        filmstrip={p.filmstrip}
        sourceBytes={p.mode === "fast" ? p.sourceBytes : null}
        locked={p.locked}
        onSeek={(s) => {
          stopAt.current = null;
          seek(s.start);
        }}
        onPlay={playPart}
        onRename={(i, name) => p.onChange(setPart(cuts, i, { name }))}
        onToggleKeep={toggleKeep}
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

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function SmallButton({ onClick, title, tone, children }: { onClick: () => void; title: string; tone?: "danger" | "ok"; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={clsx(
        "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
        tone === "danger" ? "border-line-strong text-muted hover:border-danger hover:text-danger" : tone === "ok" ? "border-ok/50 text-ok hover:bg-ok/10" : "border-line-strong text-muted hover:border-fg hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

/** A time you can type into ("1:02.5"); Enter or leaving the field applies it. */
function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (t: number) => void }) {
  const [text, setText] = useState(formatTime(value, 2));
  const [bad, setBad] = useState(false);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(formatTime(value, 2));
  }, [value]);
  const apply = () => {
    const t = parseTime(text);
    if (t == null) {
      setBad(true);
      return;
    }
    setBad(false);
    if (Math.abs(t - value) > 1e-3) onCommit(t);
    setText(formatTime(value, 2));
  };
  return (
    <input
      aria-label={`${label} time`}
      title={`${label}: type a time like 1:02.5`}
      value={text}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        apply();
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(formatTime(value, 2));
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={clsx(
        "w-[5.5rem] rounded-md border bg-elev px-1.5 py-0.5 text-center font-mono text-xs tabular-nums outline-none focus:border-accent",
        bad ? "border-danger" : "border-line-strong",
      )}
    />
  );
}

function Shortcuts() {
  const rows: [string, string][] = [
    ["Space / K", "Play or pause"],
    ["S", "Split at the playhead"],
    ["← / →", "Back / forward 1 frame (Shift: 1 second)"],
    ["↑ / ↓", "Previous / next cut"],
    ["[ / ]", "Start / end the part here"],
    ["Delete", "Remove or keep the part"],
    ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
    ["Double-click", "Cut there (on a cut: remove it)"],
    ["Ctrl+wheel", "Zoom the timeline"],
    ["M", "Mute"],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-1.5 rounded-2xl border border-line bg-bg p-4 text-xs sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline gap-2">
          <dt className="w-36 shrink-0 font-mono text-fg">{k}</dt>
          <dd className="text-muted">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
