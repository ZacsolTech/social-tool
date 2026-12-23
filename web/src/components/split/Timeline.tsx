"use client";

/** The splitter's timeline, laid out like a video editor's: a ruler you scrub on, the video as clips (pictures with
 * the sound under them) with a gap at every cut, the selected clip outlined, deleted clips greyed out. Drag a cut's
 * edge to move it (it snaps to pauses and the playhead, or to keyframes in Fast mode), double-click to cut, zoom
 * with the slider, + / - or Ctrl+wheel. Clips sit in the order the parts come out (reorder them in the parts list), so
 * the timeline reads like the finished video; a cut handle shows only between clips that are still side by side. */

import clsx from "clsx";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Filmstrip } from "@/lib/split";
import { type Cuts, type Pause, type SeqClip, formatTime, nearestKeyframe, pauseMid, seqTimeOf, sequence, snapTime, sourceAt, thumbIndex, tickStep } from "@/lib/splitCore";
import { PART_COLORS } from "./colors";

const RULER_H = 24;
const TOP = RULER_H + 6;
const STRIP_H = 60;
const WAVE_H = 26;
const BOTTOM = 8;
const GAP = 1.5;
const SNAP_PX = 10;
const MAX_PX_PER_SEC = 240;
const MAX_INNER_PX = 60_000;

export type TimelineProps = {
  duration: number;
  cuts: Cuts;
  time: number;
  playing: boolean;
  /** The clip Delete acts on (outlined). */
  selected: number;
  filmstrip: Filmstrip | null;
  peaks: number[] | null;
  pauses: Pause[];
  /** Fast mode: cuts can only sit on these. */
  keyframes: number[] | null;
  preparing: boolean;
  /** Buttons shown left of the zoom control. */
  controls: React.ReactNode;
  onSeek: (t: number) => void;
  onScrub: (active: boolean) => void;
  onMoveCut: (i: number, t: number, commit: boolean) => void;
  onRemoveCut: (i: number) => void;
  onAddCut: (t: number) => void;
  onSelect: (part: number) => void;
};

type Snap = "pause" | "playhead" | "keyframe" | null;
type Drag = { kind: "cut"; index: number; snapped: Snap; t: number } | { kind: "scrub" };

export function Timeline(p: TimelineProps) {
  const { duration } = p;
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const maxZoom = useMemo(() => {
    if (!viewW || !duration) return 1;
    return Math.max(1, Math.min((MAX_PX_PER_SEC * duration) / viewW, MAX_INNER_PX / viewW));
  }, [viewW, duration]);
  const z = Math.min(zoom, maxZoom);
  const innerW = viewW * z;
  const pxPerSec = innerW / Math.max(0.001, duration);
  const x = (t: number) => (Math.max(0, Math.min(duration, t)) / duration) * innerW;
  // Positions on the timeline are sequence time (the parts in output order); the video's own time maps onto it.
  const seq = useMemo(() => sequence(p.cuts, duration), [p.cuts, duration]);
  const head = seqTimeOf(seq, p.cuts, p.time);

  // Keep the point under the cursor (or the playhead) still while zooming.
  const zoomTo = useCallback(
    (next: number, anchorX?: number) => {
      const el = scroller.current;
      if (!el || !viewW) return;
      const nz = Math.max(1, Math.min(maxZoom, next));
      const ax = anchorX ?? Math.max(0, Math.min(el.clientWidth, (head / duration) * innerW - el.scrollLeft));
      const t = ((el.scrollLeft + ax) / innerW) * duration;
      pendingScroll.current = (t / duration) * viewW * nz - ax;
      setZoom(nz);
    },
    [maxZoom, viewW, innerW, duration, head],
  );
  useLayoutEffect(() => {
    if (pendingScroll.current != null && scroller.current) {
      scroller.current.scrollLeft = Math.max(0, pendingScroll.current);
      pendingScroll.current = null;
    }
  }, [zoom]);

  // Ctrl/Cmd + wheel zooms (a passive listener can't preventDefault, so add it by hand).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomTo(z * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX - rect.left);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [z, zoomTo]);

  // + / - zoom around the playhead.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)))) return;
      if (e.key === "+" || e.key === "=") zoomTo(z * 1.6);
      else if (e.key === "-" || e.key === "_") zoomTo(z / 1.6);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [z, zoomTo]);

  // Keep the playhead in view while playing or stepping.
  useEffect(() => {
    const el = scroller.current;
    if (!el || drag || z <= 1) return;
    const px = x(head);
    if (px < el.scrollLeft || px > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = Math.max(0, px - el.clientWidth * 0.15);
  }, [head, drag, z, innerW]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Sequence time under the pointer. */
  const seqAt = (clientX: number) => {
    const r = inner.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  /** The part and video time under the pointer. */
  const at = (clientX: number) => sourceAt(seq, seqAt(clientX));

  const pauseMids = useMemo(() => p.pauses.map(pauseMid), [p.pauses]);
  function snapCut(t: number, free: boolean): { t: number; snapped: Snap } {
    if (p.keyframes?.length) return { t: nearestKeyframe(t, p.keyframes, duration), snapped: "keyframe" };
    if (free) return { t, snapped: null };
    const tol = SNAP_PX / pxPerSec;
    if (Math.abs(p.time - t) <= tol) return { t: p.time, snapped: "playhead" };
    const hit = snapTime(t, pauseMids, tol);
    return hit == null ? { t, snapped: null } : { t: hit, snapped: "pause" };
  }

  /* ------------------------------------------------------------ pointer: scrub (ruler) / select + scrub (clips) */

  function onTrackDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { index, t } = at(e.clientX);
    const onRuler = e.clientY - inner.current!.getBoundingClientRect().top < RULER_H;
    if (!onRuler) p.onSelect(index);
    p.onSeek(t);
    p.onScrub(true);
    setDrag({ kind: "scrub" });
  }
  function onTrackMove(e: React.PointerEvent) {
    if (drag?.kind === "scrub") p.onSeek(at(e.clientX).t);
    else if (e.pointerType === "mouse") setHover(seqAt(e.clientX));
  }
  function onTrackUp() {
    if (drag?.kind === "scrub") p.onScrub(false);
    setDrag(null);
  }

  /* ------------------------------------------------------------ pointer: cut edges */

  function onCutDown(e: React.PointerEvent, i: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setHover(null);
    setDrag({ kind: "cut", index: i, snapped: null, t: p.cuts.cuts[i] });
  }
  function onCutMove(e: React.PointerEvent, i: number) {
    if (drag?.kind !== "cut" || drag.index !== i) return;
    e.stopPropagation();
    // The cut is the end of part i: pointer -> video time through that clip's place on the timeline.
    const a = seq.find((c) => c.index === i);
    if (!a) return;
    const s = snapCut(a.start + (seqAt(e.clientX) - a.at), e.altKey);
    setDrag({ ...drag, t: s.t, snapped: s.snapped });
    p.onMoveCut(i, s.t, false);
  }
  function onCutUp(e: React.PointerEvent, i: number) {
    if (drag?.kind !== "cut" || drag.index !== i) return;
    e.stopPropagation();
    p.onMoveCut(i, drag.t, true);
    setDrag(null);
  }
  function onCutKey(e: React.KeyboardEvent, i: number) {
    const step = e.shiftKey ? 1 : 0.1;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const dir = e.key === "ArrowLeft" ? -1 : 1;
      let t = p.cuts.cuts[i] + dir * step;
      if (p.keyframes?.length) {
        const ks = p.keyframes.filter((k) => (dir < 0 ? k < p.cuts.cuts[i] - 1e-3 : k > p.cuts.cuts[i] + 1e-3));
        t = ks.length ? (dir < 0 ? ks[ks.length - 1] : ks[0]) : p.cuts.cuts[i];
      }
      p.onMoveCut(i, t, true);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      p.onRemoveCut(i);
    }
  }

  /* ------------------------------------------------------------ drawing */

  const step = tickStep(pxPerSec);
  const ticks = useMemo(() => {
    const out: number[] = [];
    if (!(step > 0) || !duration) return out;
    for (let t = 0; t <= duration + 1e-6 && out.length < 2000; t += step) out.push(Math.round(t * 1000) / 1000);
    return out;
  }, [step, duration]);
  const minor = step / (step >= 1 ? 5 : 2);

  // A cut handle sits between part i and part i+1 only while they are still next to each other.
  const handles = p.cuts.cuts.flatMap((t, i) => {
    const pos = seq.findIndex((c) => c.index === i);
    const b = seq[pos + 1];
    return b && b.index === i + 1 ? [{ i, t, left: x(b.at) }] : [];
  });
  const loud = !!p.peaks?.length && Math.max(...p.peaks) > 0.05;
  const totalH = TOP + STRIP_H + (loud ? WAVE_H : 0) + BOTTOM;
  const draggingCut = drag?.kind === "cut" ? drag : null;

  return (
    <div className="select-none">
      {/* toolbar */}
      <div className="mb-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:gap-x-3">
        {p.controls}
        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          <ZoomButton label="Zoom out (-)" onClick={() => zoomTo(z / 1.6)} disabled={z <= 1}>
            <Minus className="size-3.5" />
          </ZoomButton>
          <input
            type="range"
            aria-label="Zoom"
            min={0}
            max={100}
            value={maxZoom > 1 ? Math.round((Math.log(z) / Math.log(maxZoom)) * 100) : 0}
            onChange={(e) => zoomTo(Math.exp((Number(e.target.value) / 100) * Math.log(maxZoom)))}
            disabled={maxZoom <= 1}
            className="hidden h-1 w-24 accent-[var(--accent)] sm:block"
          />
          <ZoomButton label="Zoom in (+)" onClick={() => zoomTo(z * 1.6)} disabled={z >= maxZoom}>
            <Plus className="size-3.5" />
          </ZoomButton>
        </div>
      </div>

      <div
        ref={scroller}
        className={clsx("relative rounded-xl border border-line bg-raised [scrollbar-width:thin]", z > 1 ? "overflow-x-auto" : "overflow-hidden")}
      >
        <div
          ref={inner}
          data-testid="timeline"
          role="slider"
          tabIndex={-1}
          aria-label="Timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 10) / 10}
          aria-valuenow={Math.round(p.time * 10) / 10}
          aria-valuetext={formatTime(p.time)}
          className="relative cursor-pointer touch-none"
          style={{ width: innerW || "100%", height: totalH }}
          onPointerDown={onTrackDown}
          onPointerMove={onTrackMove}
          onPointerUp={onTrackUp}
          onPointerCancel={onTrackUp}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={(e) => p.onAddCut(at(e.clientX).t)}
        >
          {/* ruler */}
          <div className="absolute inset-x-0 top-0 cursor-ew-resize border-b border-line" style={{ height: RULER_H }}>
            {ticks.map((t) => (
              <div key={t} className="absolute bottom-0 h-full" style={{ left: x(t) }}>
                <div className="absolute bottom-0 h-2 w-px bg-line-strong" />
                <span className="absolute left-1 top-1 whitespace-nowrap font-mono text-[10px] leading-none text-subtle">{formatTime(t, 1).replace(/\.0$/, "")}</span>
              </div>
            ))}
            {pxPerSec * minor >= 8 &&
              ticks.flatMap((t) =>
                Array.from({ length: Math.round(step / minor) - 1 }, (_, k) => t + (k + 1) * minor)
                  .filter((m) => m < duration)
                  .map((m) => <div key={`m${m}`} className="absolute bottom-0 h-1 w-px bg-line-strong/70" style={{ left: x(m) }} />),
              )}
          </div>

          {/* clips */}
          {innerW > 0 &&
            seq.map((s) => (
              <Clip
                key={`${s.index}-${s.start}`}
                seg={s}
                left={x(s.at)}
                right={x(s.at + s.end - s.start)}
                srcLeft={x(s.start)}
                selected={p.selected === s.index}
                filmstrip={p.filmstrip}
                peaks={loud ? p.peaks : null}
                duration={duration}
                innerW={innerW}
                preparing={p.preparing}
              />
            ))}

          {/* hover: where a double-click would cut */}
          {hover != null && !drag && (
            <div className="pointer-events-none absolute top-0 z-[2] w-px bg-fg/50" style={{ left: x(hover), height: totalH }}>
              <span className="absolute left-1 top-1 whitespace-nowrap rounded bg-fg px-1 font-mono text-[10px] leading-4 text-bg">{formatTime(hover, 2)}</span>
            </div>
          )}

          {/* cut edges */}
          {handles.map(({ i, t, left }) => {
            const active = draggingCut?.index === i;
            return (
              <div
                key={i}
                role="slider"
                tabIndex={0}
                aria-label={`Cut ${i + 1}`}
                aria-valuemin={0}
                aria-valuemax={Math.round(duration * 10) / 10}
                aria-valuenow={Math.round(t * 100) / 100}
                aria-valuetext={formatTime(t, 2)}
                title="Drag to move this cut · double-click to remove it"
                data-testid="cut"
                className="group absolute z-[3] -ml-2.5 flex w-5 cursor-ew-resize touch-none justify-center outline-none"
                style={{ left, top: TOP - 3, height: totalH - TOP - BOTTOM + 6 }}
                onPointerDown={(e) => onCutDown(e, i)}
                onPointerMove={(e) => onCutMove(e, i)}
                onPointerUp={(e) => onCutUp(e, i)}
                onPointerCancel={(e) => onCutUp(e, i)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  p.onRemoveCut(i);
                }}
                onKeyDown={(e) => onCutKey(e, i)}
              >
                <div
                  className={clsx(
                    "h-full w-1 rounded-full transition-colors",
                    active ? "bg-accent" : "bg-transparent group-hover:bg-white group-hover:shadow-[0_0_0_1px_rgba(0,0,0,0.4)] group-focus-visible:bg-accent",
                  )}
                />
                {active && (
                  <span className="absolute -top-6 left-1/2 z-[4] -translate-x-1/2 whitespace-nowrap rounded bg-accent px-1.5 py-px font-mono text-[10px] font-medium text-white shadow">
                    {formatTime(draggingCut.t, 2)}
                    {draggingCut.snapped ? ` · ${draggingCut.snapped}` : ""}
                  </span>
                )}
              </div>
            );
          })}

          {/* playhead */}
          <div className="pointer-events-none absolute top-0 z-[5] w-0.5 -translate-x-1/2 bg-accent" style={{ left: x(head), height: totalH }}>
            <span className="absolute -left-[5px] top-0 h-3.5 w-3 rounded-b-[4px] rounded-t-sm bg-accent shadow" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** One clip: its pictures (from the filmstrip sprite) and its sound, with a gap at each end. */
function Clip(props: {
  seg: SeqClip;
  /** Where the clip sits on the timeline. */
  left: number;
  right: number;
  /** Where its pictures sit on the video's own time scale (the clip may have been moved). */
  srcLeft: number;
  selected: boolean;
  filmstrip: Filmstrip | null;
  peaks: number[] | null;
  duration: number;
  innerW: number;
  preparing: boolean;
}) {
  const { seg: s, left, right, srcLeft, selected, filmstrip: fs, peaks, duration, innerW } = props;
  const srcRight = srcLeft + (right - left);
  const w = Math.max(2, right - left - 2 * GAP);
  const c = PART_COLORS[s.index % PART_COLORS.length];
  const tileW = fs ? (STRIP_H * fs.tile_w) / fs.tile_h : 0;

  // Only the tiles under this clip, placed on the timeline's grid so pictures don't jump when a cut moves.
  const tiles = useMemo(() => {
    if (!fs || !tileW) return [];
    const first = Math.floor(srcLeft / tileW);
    const last = Math.min(Math.ceil(srcRight / tileW), first + 400);
    const out: { k: number; col: number; row: number }[] = [];
    for (let k = first; k < last; k++) {
      const idx = thumbIndex(((k + 0.5) * tileW * duration) / innerW, fs.interval, fs.count);
      out.push({ k, col: idx % fs.cols, row: Math.floor(idx / fs.cols) });
    }
    return out;
  }, [fs, tileW, srcLeft, srcRight, duration, innerW]);

  const wave = useMemo(() => {
    if (!peaks?.length) return null;
    const n = peaks.length;
    const a = Math.max(0, Math.floor((s.start / duration) * n));
    const b = Math.min(n, Math.max(a + 2, Math.ceil((s.end / duration) * n)));
    const slice = peaks.slice(a, b);
    const top = slice.map((h, i) => `${i},${(100 - Math.max(3, h * 92)).toFixed(1)}`);
    return { d: `M0,100 L${top.join(" L")} L${slice.length - 1},100 Z`, n: slice.length };
  }, [peaks, s.start, s.end, duration]);

  return (
    <div
      data-testid="clip"
      data-deleted={!s.keep || undefined}
      aria-selected={selected}
      className={clsx(
        "pointer-events-none absolute overflow-hidden rounded-lg bg-neutral-800 transition-shadow",
        selected ? "z-[1] shadow-[0_0_0_2px_var(--accent),0_6px_16px_-6px_var(--accent)]" : "shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]",
      )}
      style={{ left: left + GAP, width: w, top: TOP, height: STRIP_H + (peaks ? WAVE_H : 0) }}
    >
      {/* pictures */}
      <div className={clsx("absolute inset-x-0 top-0", !s.keep && "opacity-35 grayscale")} style={{ height: STRIP_H }}>
        {fs
          ? tiles.map(({ k, col, row }) => (
              <div
                key={k}
                className="absolute top-0 h-full"
                style={{
                  left: k * tileW - srcLeft - GAP,
                  width: tileW,
                  backgroundImage: `url(${fs.url})`,
                  backgroundSize: `${fs.cols * tileW}px ${fs.rows * STRIP_H}px`,
                  backgroundPosition: `-${col * tileW}px -${row * STRIP_H}px`,
                }}
              />
            ))
          : props.preparing && <div className="shimmer absolute inset-0 opacity-30" />}
      </div>
      {/* sound */}
      {wave && (
        <div className={clsx("absolute inset-x-0 bottom-0 border-t border-black/20 bg-teal-950/80", !s.keep && "opacity-40")} style={{ height: WAVE_H }}>
          <svg viewBox={`0 0 ${Math.max(1, wave.n - 1)} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full text-teal-300/80" aria-hidden>
            <path d={wave.d} fill="currentColor" />
          </svg>
        </div>
      )}
      {/* part colour + label */}
      {s.keep && <div className={clsx("absolute inset-x-0 top-0 h-[3px]", c.bar)} />}
      {w > 26 && (
        <span
          className={clsx(
            "absolute left-1 top-1.5 max-w-[calc(100%-0.5rem)] truncate rounded px-1 text-[10px] font-semibold leading-4 text-white",
            selected ? "bg-accent" : "bg-black/65",
          )}
        >
          {s.index + 1}
          {s.name && w > 80 ? ` · ${s.name}` : ""}
        </span>
      )}
      {!s.keep && (
        <div className="split-removed absolute inset-0 grid place-items-center">
          {w > 70 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white">
              <Trash2 className="size-3" /> Deleted
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function ZoomButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-7 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
