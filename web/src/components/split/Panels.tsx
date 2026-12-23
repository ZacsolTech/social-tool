"use client";

/** The splitter editor's panels: Auto split, the list of parts, and the output options. */

import clsx from "clsx";
import { Check, ChevronDown, Info, Play, RotateCcw, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatSize } from "@/lib/compressCore";
import type { Filmstrip } from "@/lib/split";
import {
  type Cuts,
  type Hints,
  type Segment,
  type SplitMode,
  type SplitOutput,
  estimateBytes,
  formatLength,
  formatTime,
  keptDuration,
  segments,
  splitAtScenes,
  splitEqual,
  splitEvery,
  thumbIndex,
} from "@/lib/splitCore";
import { PART_COLORS } from "./colors";

/* ------------------------------------------------------------------ auto split */

export type AutoKind = "every" | "parts" | "scenes";
export type AutoChoice = { kind: AutoKind; seconds: number; count: number };

const SECONDS = [15, 30, 60, 90];
const COUNTS = [2, 3, 4, 5, 10];

export function autoCuts(a: AutoChoice, duration: number, hints: Hints, smart: boolean, fast: boolean, minPart: number): number[] {
  const o = { smart, fast, minPart };
  if (a.kind === "every") return splitEvery(duration, a.seconds, hints, o);
  if (a.kind === "parts") return splitEqual(duration, a.count, hints, o);
  return splitAtScenes(duration, hints, o);
}

export function AutoSplit({
  open,
  onToggle,
  choice,
  setChoice,
  smart,
  setSmart,
  duration,
  hints,
  fast,
  minPart,
  scenes,
  hasCuts,
  analysed,
  onApply,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  choice: AutoChoice;
  setChoice: (a: AutoChoice) => void;
  smart: boolean;
  setSmart: (v: boolean) => void;
  duration: number;
  hints: Hints;
  fast: boolean;
  minPart: number;
  scenes: { state: string; progress: number; max_sec: number } | null;
  hasCuts: boolean;
  analysed: boolean;
  onApply: (cuts: number[]) => void;
}) {
  const [secText, setSecText] = useState(String(choice.seconds));
  const [countText, setCountText] = useState(String(choice.count));
  useEffect(() => setSecText(String(choice.seconds)), [choice.seconds]);
  useEffect(() => setCountText(String(choice.count)), [choice.count]);

  const preview = useMemo(() => autoCuts(choice, duration, hints, smart, fast, minPart), [choice, duration, hints, smart, fast, minPart]);
  const parts = preview.length + 1;
  const longest = useMemo(() => {
    const e = [0, ...preview, duration];
    return Math.max(...e.slice(1).map((t, i) => t - e[i]));
  }, [preview, duration]);

  const sceneState = scenes?.state ?? "none";
  const sceneNote =
    sceneState === "skipped"
      ? `Scene detection works on videos up to ${Math.round((scenes?.max_sec ?? 1800) / 60)} minutes.`
      : sceneState === "running" || sceneState === "queued"
        ? `Looking for scene changes… ${Math.round((scenes?.progress ?? 0) * 100)}%`
        : sceneState === "error"
          ? "Scene changes couldn't be found in this video."
          : sceneState === "done" && !hints.scenes?.length
            ? "No scene changes found: it looks like one continuous shot."
            : !analysed
              ? "Scene changes are found once the video is prepared."
              : null;
  const canApply = choice.kind !== "scenes" || !!hints.scenes?.length;

  return (
    <details open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)} className="group rounded-2xl border border-line bg-bg">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3">
        <Wand2 className="size-4 text-accent-ink" />
        <span className="text-sm font-medium">Auto split</span>
        <span className="hidden text-xs text-muted sm:inline">every N seconds, equal parts or at scene changes</span>
        <ChevronDown className="ml-auto size-4 text-subtle transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-line px-4 pb-4 pt-3">
        <div role="radiogroup" aria-label="Split by" className="flex gap-1 rounded-xl bg-line/60 p-1">
          {(
            [
              ["every", "Every N seconds"],
              ["parts", "Equal parts"],
              ["scenes", "Scene changes"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={choice.kind === id}
              onClick={() => setChoice({ ...choice, kind: id })}
              className={clsx("flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors sm:text-sm", choice.kind === id ? "bg-elev text-fg shadow-card" : "text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>

        {choice.kind === "every" && (
          <div className="flex flex-wrap items-center gap-2">
            {SECONDS.map((s) => (
              <Chip key={s} active={choice.seconds === s} onClick={() => setChoice({ ...choice, seconds: s })}>
                {s} s
              </Chip>
            ))}
            <label className="flex items-center gap-1.5 text-sm text-muted">
              or
              <input
                aria-label="Seconds per part"
                inputMode="decimal"
                value={secText}
                onChange={(e) => setSecText(e.target.value)}
                onBlur={() => {
                  const n = Number(secText.replace(",", "."));
                  if (n >= 1 && n <= 36_000) setChoice({ ...choice, seconds: Math.round(n * 10) / 10 });
                  else setSecText(String(choice.seconds));
                }}
                className="w-16 rounded-lg border border-line-strong bg-elev px-2 py-1 text-center font-mono text-sm text-fg outline-none focus:border-accent"
              />
              s
            </label>
          </div>
        )}
        {choice.kind === "parts" && (
          <div className="flex flex-wrap items-center gap-2">
            {COUNTS.map((n) => (
              <Chip key={n} active={choice.count === n} onClick={() => setChoice({ ...choice, count: n })}>
                {n}
              </Chip>
            ))}
            <label className="flex items-center gap-1.5 text-sm text-muted">
              or
              <input
                aria-label="Number of parts"
                inputMode="numeric"
                value={countText}
                onChange={(e) => setCountText(e.target.value)}
                onBlur={() => {
                  const n = Math.round(Number(countText));
                  if (n >= 2 && n <= 100) setChoice({ ...choice, count: n });
                  else setCountText(String(choice.count));
                }}
                className="w-16 rounded-lg border border-line-strong bg-elev px-2 py-1 text-center font-mono text-sm text-fg outline-none focus:border-accent"
              />
              parts
            </label>
          </div>
        )}
        {choice.kind === "scenes" && (
          <p className="text-sm text-muted">
            {sceneNote ?? `${hints.scenes?.length ?? 0} scene change${hints.scenes?.length === 1 ? "" : "s"} found: a cut at each one (at least 1 s apart).`}
          </p>
        )}

        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" checked={smart} onChange={(e) => setSmart(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span className="text-sm">
            <span className="inline-flex items-center gap-1 font-medium">
              <Sparkles className="size-3.5 text-accent-ink" /> Smart cut points
            </span>
            <span className="block text-xs text-muted">
              {analysed
                ? hints.pauses.length
                  ? "Each cut moves to the nearest pause or scene change, so nobody is cut off mid-word."
                  : "No pauses found in the sound: cuts stay on the second."
                : "Cuts move into the pauses as soon as we've listened to the video."}
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canApply}
            onClick={() => onApply(preview)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-fg px-4 py-2 text-sm font-medium text-bg transition-opacity disabled:opacity-40"
          >
            <Wand2 className="size-4" /> Split into {parts} part{parts === 1 ? "" : "s"}
          </button>
          {canApply && parts > 1 && <span className="text-xs text-muted">longest {formatLength(longest)}</span>}
          {hasCuts && <span className="text-xs text-subtle">Replaces your cuts (Ctrl+Z undoes it)</span>}
        </div>
      </div>
    </details>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "rounded-lg border px-3 py-1 text-sm font-medium transition-colors",
        active ? "border-accent bg-accent-soft text-accent-ink" : "border-line-strong text-muted hover:border-fg hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ parts */

export function PartsList({
  cuts,
  duration,
  current,
  filmstrip,
  sourceBytes,
  locked,
  onSeek,
  onPlay,
  onRename,
  onToggleKeep,
}: {
  cuts: Cuts;
  duration: number;
  current: number;
  filmstrip: Filmstrip | null;
  sourceBytes: number | null;
  locked: boolean;
  onSeek: (s: Segment) => void;
  onPlay: (s: Segment) => void;
  onRename: (i: number, name: string) => void;
  onToggleKeep: (i: number) => void;
}) {
  const segs = segments(cuts, duration);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">
          Parts <span className="text-muted">({segs.filter((s) => s.keep).length} kept{segs.some((s) => !s.keep) ? `, ${segs.filter((s) => !s.keep).length} deleted` : ""})</span>
        </h3>
        <span className="hidden text-xs text-subtle sm:inline">Each part becomes its own video</span>
      </div>
      <ol className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-1 [scrollbar-width:thin]" data-testid="parts">
        {segs.map((s) => {
          const c = PART_COLORS[s.index % PART_COLORS.length];
          const est = estimateBytes(s.end - s.start, duration, sourceBytes);
          return (
            <li
              key={`${s.index}-${s.start}`}
              data-testid="part-row"
              aria-current={current === s.index ? "true" : undefined}
              onClick={() => onSeek(s)}
              className={clsx(
                "flex cursor-pointer items-center gap-2.5 rounded-xl border p-1.5 pr-2 transition-colors",
                current === s.index ? "border-fg/40 bg-elev" : "border-line bg-bg hover:border-line-strong",
                !s.keep && "opacity-60",
              )}
            >
              <span className={clsx("grid h-9 w-6 shrink-0 place-items-center rounded-md text-xs font-semibold text-white", s.keep ? c.chip : "bg-subtle")}>{s.index + 1}</span>
              <Thumb filmstrip={filmstrip} t={(s.start + s.end) / 2} removed={!s.keep} />
              <div className="min-w-0 flex-1">
                <input
                  aria-label={`Name of part ${s.index + 1}`}
                  value={s.name}
                  placeholder={`Part ${s.index + 1}`}
                  maxLength={80}
                  disabled={locked}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onRename(s.index, e.target.value)}
                  className={clsx("w-full truncate rounded-md bg-transparent px-1 py-0.5 text-sm font-medium outline-none placeholder:text-fg/60 focus:bg-raised", !s.keep && "line-through")}
                />
                <p className="truncate px-1 font-mono text-[11px] text-muted">
                  {formatTime(s.start)} – {formatTime(s.end)} · <span className="font-sans">{formatLength(s.end - s.start)}</span>
                  {est && s.keep ? <span className="font-sans text-subtle"> · ≈ {formatSize(est)}</span> : null}
                </p>
              </div>
              <button
                type="button"
                aria-label={`Play part ${s.index + 1}`}
                title="Play this part"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(s);
                }}
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-line hover:text-fg"
              >
                <Play className="size-4" />
              </button>
              <button
                type="button"
                disabled={locked}
                aria-pressed={!s.keep}
                title={s.keep ? "Delete this part" : "Restore this part"}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleKeep(s.index);
                }}
                className={clsx(
                  "inline-flex shrink-0 items-center gap-1 rounded-lg border p-2 text-xs font-medium transition-colors disabled:opacity-50 sm:px-2 sm:py-1",
                  s.keep ? "border-line-strong text-muted hover:border-danger hover:text-danger" : "border-ok/50 text-ok hover:bg-ok/10",
                )}
              >
                {s.keep ? <Trash2 className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                {/* icon only on phones, so the part's times fit */}
                <span className="sr-only sm:not-sr-only">{s.keep ? "Delete" : "Restore"}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Thumb({ filmstrip, t, removed }: { filmstrip: Filmstrip | null; t: number; removed: boolean }) {
  const H = 36;
  if (!filmstrip) return <span className="hidden h-9 w-16 shrink-0 rounded-md bg-line sm:block" />;
  const w = Math.min(64, (H * filmstrip.tile_w) / filmstrip.tile_h);
  const scale = H / filmstrip.tile_h;
  const idx = thumbIndex(t, filmstrip.interval, filmstrip.count);
  return (
    <span className="relative hidden h-9 w-16 shrink-0 justify-center overflow-hidden rounded-md bg-black sm:flex">
      <span
        className={clsx("h-full", removed && "grayscale")}
        style={{
          width: w,
          backgroundImage: `url(${filmstrip.url})`,
          backgroundSize: `${filmstrip.cols * filmstrip.tile_w * scale}px ${filmstrip.rows * H}px`,
          backgroundPosition: `-${(idx % filmstrip.cols) * filmstrip.tile_w * scale + (filmstrip.tile_w * scale - w) / 2}px -${Math.floor(idx / filmstrip.cols) * H}px`,
        }}
      />
    </span>
  );
}

/* ------------------------------------------------------------------ output */

export function OutputOptions({
  output,
  setOutput,
  mode,
  setMode,
  fastOk,
  fastKnown,
  keySpacing,
  cuts,
  duration,
  locked,
}: {
  output: SplitOutput;
  setOutput: (o: SplitOutput) => void;
  mode: SplitMode;
  setMode: (m: SplitMode) => void;
  fastOk: boolean;
  fastKnown: boolean;
  keySpacing: number | null;
  cuts: Cuts;
  duration: number;
  locked: boolean;
}) {
  const segs = segments(cuts, duration);
  const kept = segs.filter((s) => s.keep);
  const removed = segs.length - kept.length;
  const keptLen = keptDuration(cuts, duration);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Choice
        label="You get"
        value={output}
        onChange={(v) => setOutput(v as SplitOutput)}
        disabled={locked}
        options={[
          { id: "separate", title: "Separate videos", hint: kept.length > 1 ? `${kept.length} files, or all in a ZIP` : "One file per part" },
          { id: "join", title: "One video", hint: "The kept parts, joined" },
        ]}
      />
      <Choice
        label="Cutting"
        value={mode}
        onChange={(v) => setMode(v as SplitMode)}
        disabled={locked}
        options={[
          { id: "precise", title: "Precise", hint: "Exact frame · re-encoded" },
          {
            id: "fast",
            title: "Fast",
            hint: fastKnown && !fastOk ? "Not for this video's format" : "Lossless · cuts on keyframes",
            disabled: fastKnown && !fastOk,
          },
        ]}
      />
      <p className="flex items-start gap-1.5 text-xs text-muted sm:col-span-2">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {mode === "fast"
            ? `Fast copies the original video bit for bit, in seconds. A lossless cut can only land on a keyframe${keySpacing ? ` (about every ${keySpacing < 10 ? keySpacing.toFixed(1) : Math.round(keySpacing)} s in this video)` : ""}, so the cuts sit there.`
            : "Precise cuts on the exact frame and re-encodes each part at a quality that looks the same as the original."}{" "}
          {kept.length} part{kept.length === 1 ? "" : "s"} kept · {formatLength(keptLen)}
          {removed ? ` · ${removed} deleted (${formatLength(duration - keptLen)})` : ""}.
        </span>
      </p>
    </div>
  );
}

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
      <p className="mb-1.5 text-xs font-medium text-subtle">{label}</p>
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
              "flex min-h-[3.5rem] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              value === o.id ? "border-accent bg-accent-soft/60 ring-1 ring-accent" : "border-line bg-bg hover:border-line-strong",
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
