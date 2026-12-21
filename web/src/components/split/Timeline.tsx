"use client";

/** The splitter's timeline: ruler, filmstrip, waveform with the pauses shaded, scene markers, the parts as
 * coloured blocks, draggable cuts that snap to pauses / scene changes / the playhead (or to keyframes in Fast
 * mode), click-or-drag to scrub, double-click to cut, Ctrl+wheel or the buttons to zoom. */

import clsx from "clsx";
import { Minus, Plus, Scan } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Filmstrip } from "@/lib/split";
import { type Cuts, type Pause, formatTime, nearestKeyframe, pauseMid, segments, snapTime, thumbIndex, tickStep } from "@/lib/splitCore";
import { PART_COLORS } from "./colors";

const RULER_H = 22;
const STRIP_H = 56;
const WAVE_H = 34;
const SNAP_PX = 10;
const MAX_PX_PER_SEC = 240;
const MAX_INNER_PX = 60_000;

export type TimelineProps = {
  duration: number;
  cuts: Cuts;
  time: number;
  playing: boolean;
  selected: number | null;
  filmstrip: Filmstrip | null;
  peaks: number[] | null;
  pauses: Pause[];
  scenes: number[] | null;
  /** Fast mode: cuts can only sit on these. */
  keyframes: number[] | null;
  preparing: boolean;
  onSeek: (t: number) => void;
  onScrub: (active: boolean) => void;
  onMoveCut: (i: number, t: number, commit: boolean) => void;
  onRemoveCut: (i: number) => void;
  onAddCut: (t: number) => void;
  onSelect: (part: number) => void;
};

type Snap = "pause" | "scene" | "playhead" | "keyframe" | null;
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
  const pct = (t: number) => `${(Math.max(0, Math.min(duration, t)) / duration) * 100}%`;

  // Keep the point under the cursor (or the playhead) still while zooming.
  const zoomTo = useCallback(
    (next: number, anchorX?: number) => {
      const el = scroller.current;
      if (!el || !viewW) return;
      const nz = Math.max(1, Math.min(maxZoom, next));
      const ax = anchorX ?? (p.time / duration) * innerW - el.scrollLeft;
      const t = ((el.scrollLeft + ax) / innerW) * duration;
      pendingScroll.current = (t / duration) * viewW * nz - ax;
      setZoom(nz);
    },
    [maxZoom, viewW, innerW, duration, p.time],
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

  // Follow the playhead while playing.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !p.playing || drag || z <= 1) return;
    const x = (p.time / duration) * innerW;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = Math.max(0, x - el.clientWidth * 0.15);
  }, [p.time, p.playing, drag, z, innerW, duration]);

  const timeAt = (clientX: number) => {
    const r = inner.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };

  const snapTargets = useMemo(() => {
    const out: { t: number; kind: "pause" | "scene" }[] = [];
    for (const s of p.pauses) out.push({ t: pauseMid(s), kind: "pause" });
    for (const s of p.scenes ?? []) out.push({ t: s, kind: "scene" });
    return out;
  }, [p.pauses, p.scenes]);

  function snapCut(t: number, free: boolean): { t: number; snapped: Snap } {
    if (p.keyframes?.length) return { t: nearestKeyframe(t, p.keyframes, duration), snapped: "keyframe" };
    if (free) return { t, snapped: null };
    const tol = SNAP_PX / pxPerSec;
    if (Math.abs(p.time - t) <= tol) return { t: p.time, snapped: "playhead" };
    const hit = snapTime(t, snapTargets.map((s) => s.t), tol);
    if (hit == null) return { t, snapped: null };
    return { t: hit, snapped: snapTargets.find((s) => s.t === hit)!.kind };
  }

  /* ------------------------------------------------------------ pointer: scrub */

  function onTrackDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const t = timeAt(e.clientX);
    p.onSeek(t);
    p.onSelect(partIndexAt(t));
    p.onScrub(true);
    setDrag({ kind: "scrub" });
  }
  function onTrackMove(e: React.PointerEvent) {
    const t = timeAt(e.clientX);
    if (drag?.kind === "scrub") p.onSeek(t);
    else if (e.pointerType === "mouse") setHover(t);
  }
  function onTrackUp() {
    if (drag?.kind === "scrub") p.onScrub(false);
    setDrag(null);
  }
  const partIndexAt = (t: number) => {
    let i = 0;
    while (i < p.cuts.cuts.length && t >= p.cuts.cuts[i]) i++;
    return i;
  };

  /* ------------------------------------------------------------ pointer: cuts */

  function onCutDown(e: React.PointerEvent, i: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ kind: "cut", index: i, snapped: null, t: p.cuts.cuts[i] });
  }
  function onCutMove(e: React.PointerEvent, i: number) {
    if (drag?.kind !== "cut" || drag.index !== i) return;
    e.stopPropagation();
    const s = snapCut(timeAt(e.clientX), e.altKey);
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
  const minor = step / (step >= 60 ? 6 : step >= 10 ? 5 : step >= 1 ? 5 : 2);

  const segs = segments(p.cuts, duration);
  const fs = p.filmstrip;
  const tileW = fs ? (STRIP_H * fs.tile_w) / fs.tile_h : 0;
  const tiles = fs && innerW > 0 ? Math.min(600, Math.ceil(innerW / tileW)) : 0;
  const hasWave = !!p.peaks?.length;
  const totalH = RULER_H + STRIP_H + (hasWave ? WAVE_H : 0);
  const draggingCut = drag?.kind === "cut" ? drag : null;

  return (
    <div className="select-none">
      <div className="mb-2 flex items-center justify-end gap-1">
        <span className="mr-auto hidden text-xs text-subtle sm:block">
          {p.keyframes?.length ? "Fast mode: cuts click onto keyframes" : "Drag a cut to move it · Alt to move freely · double-click to cut"}
        </span>
        <ZoomButton label="Zoom out" onClick={() => zoomTo(z / 1.6)} disabled={z <= 1}>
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
          className="h-1 w-20 accent-[var(--accent)] sm:w-28"
        />
        <ZoomButton label="Zoom in" onClick={() => zoomTo(z * 1.6)} disabled={z >= maxZoom}>
          <Plus className="size-3.5" />
        </ZoomButton>
        <ZoomButton label="Fit the whole video" onClick={() => setZoom(1)} disabled={z <= 1}>
          <Scan className="size-3.5" />
        </ZoomButton>
      </div>

      <div
        ref={scroller}
        className="relative overflow-x-auto overflow-y-hidden rounded-xl border border-line bg-raised [scrollbar-width:thin]"
        style={{ height: totalH + 10 }}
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
          onDoubleClick={(e) => p.onAddCut(timeAt(e.clientX))}
        >
          {/* ruler */}
          <div className="absolute inset-x-0 top-0 border-b border-line" style={{ height: RULER_H }}>
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full" style={{ left: pct(t) }}>
                <div className="h-2 w-px bg-line-strong" />
                <span className="absolute left-1 top-[5px] whitespace-nowrap font-mono text-[10px] leading-none text-subtle">
                  {formatTime(t, 1).replace(/\.0$/, "")}
                </span>
              </div>
            ))}
            {pxPerSec * minor >= 6 &&
              ticks.flatMap((t) =>
                Array.from({ length: Math.round(step / minor) - 1 }, (_, k) => t + (k + 1) * minor)
                  .filter((m) => m < duration)
                  .map((m) => <div key={`m${m}`} className="absolute top-0 h-1 w-px bg-line-strong/70" style={{ left: pct(m) }} />),
              )}
          </div>

          {/* filmstrip */}
          <div className="absolute inset-x-0 overflow-hidden bg-black/80" style={{ top: RULER_H, height: STRIP_H }}>
            {fs
              ? Array.from({ length: tiles }, (_, k) => {
                  const t = ((k + 0.5) * tileW * duration) / innerW;
                  const idx = thumbIndex(t, fs.interval, fs.count);
                  const col = idx % fs.cols;
                  const row = Math.floor(idx / fs.cols);
                  return (
                    <div
                      key={k}
                      className="absolute top-0 h-full"
                      style={{
                        left: k * tileW,
                        width: tileW,
                        backgroundImage: `url(${fs.url})`,
                        backgroundSize: `${fs.cols * tileW}px ${fs.rows * STRIP_H}px`,
                        backgroundPosition: `-${col * tileW}px -${row * STRIP_H}px`,
                      }}
                    />
                  );
                })
              : p.preparing && <div className="shimmer absolute inset-0 opacity-40" />}
            {(p.scenes ?? []).map((s) => (
              <span key={s} title={`Scene change ${formatTime(s)}`} className="absolute top-0 -ml-[5px] size-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-amber-300" style={{ left: pct(s) }} />
            ))}
          </div>

          {/* waveform + pauses */}
          {hasWave && (
            <div className="absolute inset-x-0 border-t border-line bg-elev" style={{ top: RULER_H + STRIP_H, height: WAVE_H }}>
              {p.pauses.length < 3000 &&
                p.pauses.map(([a, b]) => (
                  <div key={a} className="absolute inset-y-0 bg-sky-500/10 dark:bg-sky-400/10" style={{ left: pct(a), width: `${((b - a) / duration) * 100}%` }} />
                ))}
              <Waveform peaks={p.peaks!} />
            </div>
          )}

          {/* parts */}
          {segs.map((s) => {
            const c = PART_COLORS[s.index % PART_COLORS.length];
            return (
              <div
                key={s.index}
                className={clsx(
                  "pointer-events-none absolute border-x border-black/20",
                  s.keep ? c.fill : "split-removed",
                  p.selected === s.index && "z-[1] ring-2 ring-inset ring-fg",
                )}
                style={{ left: pct(s.start), width: `${((s.end - s.start) / duration) * 100}%`, top: RULER_H, bottom: 0 }}
              >
                <div className={clsx("absolute inset-x-0 top-0 h-1", s.keep ? c.bar : "bg-transparent")} />
                <span
                  className={clsx(
                    "absolute left-1 top-1.5 max-w-[calc(100%-0.5rem)] truncate rounded px-1 text-[10px] font-semibold leading-4",
                    s.keep ? `${c.chip} text-white` : "bg-black/70 text-white/80",
                  )}
                >
                  {s.keep ? (s.name || s.index + 1) : "Removed"}
                </span>
              </div>
            );
          })}

          {/* hover ghost */}
          {hover != null && !drag && (
            <div className="pointer-events-none absolute top-0 z-[2] w-px bg-fg/40" style={{ left: pct(hover), height: totalH }}>
              <span className="absolute -top-0.5 left-1 whitespace-nowrap rounded bg-fg px-1 font-mono text-[10px] text-bg">{formatTime(hover, 2)}</span>
            </div>
          )}

          {/* cuts */}
          {p.cuts.cuts.map((t, i) => {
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
                title="Drag to move · double-click or Delete to remove"
                data-testid="cut"
                className="group absolute top-0 z-[3] -ml-3 flex w-6 cursor-ew-resize touch-none justify-center outline-none"
                style={{ left: pct(t), height: totalH }}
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
                <div className={clsx("h-full w-0.5 shadow-[0_0_0_1px_rgba(0,0,0,0.35)] transition-colors", active ? "bg-accent" : "bg-white group-hover:bg-accent group-focus-visible:bg-accent")} />
                <div
                  className={clsx(
                    "absolute top-0 grid h-[18px] w-4 place-items-center rounded-[5px] border shadow-sm transition-colors",
                    active ? "border-accent bg-accent" : "border-line-strong bg-elev group-hover:border-accent group-focus-visible:border-accent group-focus-visible:ring-2 group-focus-visible:ring-accent/40",
                  )}
                >
                  <span className={clsx("h-2 w-0.5 rounded-full", active ? "bg-white" : "bg-subtle")} />
                </div>
                {active && (
                  <span className="absolute -top-0.5 left-3 z-[4] whitespace-nowrap rounded bg-accent px-1.5 py-px font-mono text-[10px] font-medium text-white shadow">
                    {formatTime(draggingCut.t, 2)}
                    {draggingCut.snapped ? ` · ${draggingCut.snapped}` : ""}
                  </span>
                )}
              </div>
            );
          })}

          {/* playhead */}
          <div className="pointer-events-none absolute top-0 z-[2] w-0.5 -translate-x-1/2 bg-accent" style={{ left: pct(p.time), height: totalH }}>
            <span className="absolute -left-[5px] top-0 size-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-accent" />
          </div>
        </div>
      </div>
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

/** A mirrored waveform as one SVG path: stretches to any zoom without redrawing. */
function Waveform({ peaks }: { peaks: number[] }) {
  const d = useMemo(() => {
    const n = peaks.length;
    const top = peaks.map((h, i) => `${i},${(50 - Math.max(1.5, h * 46)).toFixed(1)}`);
    const bottom = peaks.map((h, i) => `${n - 1 - i},${(50 + Math.max(1.5, peaks[n - 1 - i] * 46)).toFixed(1)}`);
    return `M0,50 L${top.join(" L")} L${n - 1},50 L${bottom.join(" L")} Z`;
  }, [peaks]);
  return (
    <svg viewBox={`0 0 ${Math.max(1, peaks.length - 1)} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full text-fg/35" aria-hidden>
      <path d={d} fill="currentColor" />
    </svg>
  );
}
