"use client";

/** The splitter editor's panels: the list of parts and the output options (plus the landing pages' automatic cuts). */

import clsx from "clsx";
import { Check, GripVertical, Play, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  type Cuts,
  type Hints,
  type Segment,
  type SplitOutput,
  formatLength,
  formatTime,
  keptDuration,
  ordered,
  splitAtScenes,
  splitEqual,
  splitEvery,
} from "@/lib/splitCore";
import { PART_COLORS } from "./colors";

/* ------------------------------------------------------------------ the landing pages' automatic cuts */

export type AutoKind = "every" | "parts" | "scenes";
export type AutoChoice = { kind: AutoKind; seconds: number; count: number };

export function autoCuts(a: AutoChoice, duration: number, hints: Hints, smart: boolean, fast: boolean, minPart: number): number[] {
  const o = { smart, fast, minPart };
  if (a.kind === "every") return splitEvery(duration, a.seconds, hints, o);
  if (a.kind === "parts") return splitEqual(duration, a.count, hints, o);
  return splitAtScenes(duration, hints, o);
}

/* ------------------------------------------------------------------ parts */

type RowDrag = { index: number; from: number; over: number; dy: number; startY: number; rowH: number };

/** The parts in output order (the order of the files, or of the join). Drag a row by its handle to reorder it
 * (mouse or touch), or focus the handle and press ↑ / ↓. */
export function PartsList({
  cuts,
  duration,
  current,
  locked,
  onSeek,
  onPlay,
  onRename,
  onToggleKeep,
  onMove,
}: {
  cuts: Cuts;
  duration: number;
  current: number;
  locked: boolean;
  onSeek: (s: Segment) => void;
  onPlay: (s: Segment) => void;
  onRename: (i: number, name: string) => void;
  onToggleKeep: (i: number) => void;
  onMove: (index: number, to: number) => void;
}) {
  const list = ordered(cuts, duration);
  const deleted = list.filter((s) => !s.keep).length;
  const [drag, setDrag] = useState<RowDrag | null>(null);

  function down(e: React.PointerEvent, s: Segment, pos: number) {
    if (e.button !== 0 || locked) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const row = (e.currentTarget as HTMLElement).closest("li")!;
    setDrag({ index: s.index, from: pos, over: pos, dy: 0, startY: e.clientY, rowH: row.offsetHeight + 4 });
  }
  function move(e: React.PointerEvent) {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    const over = Math.max(0, Math.min(list.length - 1, drag.from + Math.round(dy / drag.rowH)));
    setDrag({ ...drag, dy, over });
  }
  function up() {
    if (drag && drag.over !== drag.from) onMove(drag.index, drag.over);
    setDrag(null);
  }
  /** How far a row slides out of the way of the one being dragged. */
  const shift = (pos: number) => {
    if (!drag || pos === drag.from) return 0;
    if (drag.from < drag.over && pos > drag.from && pos <= drag.over) return -drag.rowH;
    if (drag.from > drag.over && pos < drag.from && pos >= drag.over) return drag.rowH;
    return 0;
  };

  return (
    <div>
      <h3 className="mb-2 flex items-baseline justify-between gap-2">
        <span className={SECTION}>
          Parts <span className="font-normal normal-case tracking-normal">· {list.length - deleted} kept{deleted ? `, ${deleted} deleted` : ""}</span>
        </span>
        <span className="text-xs tabular-nums text-muted" title="Length of the kept parts">
          {formatLength(keptDuration(cuts, duration))}
        </span>
      </h3>
      {list.length > 1 && <p className="mb-2 -mt-1 text-[11px] text-subtle">Drag a part to change the order.</p>}
      <ol className="space-y-1" data-testid="parts">
        {list.map((s, pos) => {
          const c = PART_COLORS[s.index % PART_COLORS.length];
          const dragging = drag?.index === s.index;
          return (
            <li
              key={`${s.index}-${s.start}`}
              data-testid="part-row"
              data-index={s.index}
              aria-current={current === s.index ? "true" : undefined}
              onClick={() => !drag && onSeek(s)}
              style={{ transform: `translateY(${dragging ? drag!.dy : shift(pos)}px)` }}
              className={clsx(
                "relative flex cursor-pointer items-center gap-1.5 rounded-lg border px-1 py-1 pr-1.5",
                dragging ? "z-10 border-accent bg-elev shadow-lg" : "transition-transform duration-150",
                !dragging && (current === s.index ? "border-fg/40 bg-elev" : "border-line bg-bg hover:border-line-strong"),
                !s.keep && !dragging && "opacity-60",
              )}
            >
              {list.length > 1 && (
                <button
                  type="button"
                  aria-label={`Move part ${s.index + 1}`}
                  title="Drag to reorder (or ↑ ↓)"
                  disabled={locked}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => down(e, s, pos)}
                  onPointerMove={move}
                  onPointerUp={up}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                    e.preventDefault();
                    e.stopPropagation();
                    onMove(s.index, pos + (e.key === "ArrowUp" ? -1 : 1));
                  }}
                  data-testid="part-handle"
                  className="grid h-7 w-5 shrink-0 cursor-grab touch-none place-items-center rounded text-subtle hover:text-fg active:cursor-grabbing"
                >
                  <GripVertical className="size-4" />
                </button>
              )}
              <span className={clsx("grid size-6 shrink-0 place-items-center rounded text-[11px] font-semibold text-white", s.keep ? c.chip : "bg-subtle")}>{s.index + 1}</span>
              <input
                aria-label={`Name of part ${s.index + 1}`}
                value={s.name}
                placeholder={`Part ${s.index + 1}`}
                maxLength={80}
                disabled={locked}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onRename(s.index, e.target.value)}
                className={clsx("min-w-0 flex-1 truncate rounded bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-fg/70 focus:bg-raised", !s.keep && "line-through")}
              />
              <span className="shrink-0 font-mono text-[11px] text-muted">
                <span className="hidden sm:inline">
                  {formatTime(s.start)} – {formatTime(s.end)} ·{" "}
                </span>
                <span className="font-sans">{formatLength(s.end - s.start)}</span>
              </span>
              <button
                type="button"
                aria-label={`Play part ${s.index + 1}`}
                title="Play this part"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(s);
                }}
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-line hover:text-fg"
              >
                <Play className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={locked}
                aria-pressed={!s.keep}
                aria-label={s.keep ? "Delete" : "Restore"}
                title={s.keep ? "Delete this part" : "Restore this part"}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleKeep(s.index);
                }}
                className={clsx(
                  "grid size-7 shrink-0 place-items-center rounded-md transition-colors disabled:opacity-50",
                  s.keep ? "text-muted hover:bg-danger/10 hover:text-danger" : "text-ok hover:bg-ok/10",
                )}
              >
                {s.keep ? <Trash2 className="size-3.5" /> : <RotateCcw className="size-3.5" />}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ output */

export function OutputOptions({ output, setOutput, locked }: { output: SplitOutput; setOutput: (o: SplitOutput) => void; locked: boolean }) {
  return (
    <div className="sm:max-w-md">
      <Choice
        label="You get"
        value={output}
        onChange={(v) => setOutput(v as SplitOutput)}
        disabled={locked}
        options={[
          { id: "separate", title: "Separate videos", hint: "One file per part" },
          { id: "join", title: "One video", hint: "Kept parts joined" },
        ]}
      />
    </div>
  );
}

/** The side panel's section labels. */
const SECTION = "text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle";

function Choice({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; title: string; hint: string; disabled?: boolean }[];
  disabled?: boolean;
}) {
  return (
    <div>
      <p className={clsx(SECTION, "mb-2")}>{label}</p>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            disabled={disabled || o.disabled}
            onClick={() => onChange(o.id)}
            className={clsx(
              "flex flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              value === o.id ? "border-accent bg-accent-soft/60 ring-1 ring-accent" : "border-line-strong/70 bg-elev hover:border-fg/30",
            )}
          >
            <span className="flex w-full items-center justify-between gap-1 text-sm font-medium">
              {o.title}
              {value === o.id && <Check className="size-4 shrink-0 text-accent-ink" />}
            </span>
            <span className="text-[11px] leading-tight text-muted">{o.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
