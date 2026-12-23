/** Video Splitter: pure helpers (no React, no fetch) so they can be unit-tested with node --test.
 *
 * The editor's model is a list of cut times and one entry per part between them:
 *   cuts  = [10, 25]            (seconds, sorted, strictly inside the video)
 *   parts = [{..}, {..}, {..}]  (always cuts.length + 1: name, keep)
 * Every edit returns a new value, so undo/redo is a stack of them. */

/** `rank`: the part's place in the output (files, or a join) once the parts have been reordered; until then the
 * output is in time order. Both halves of a split part share its rank, so they stay together. */
export type PartMeta = { name: string; keep: boolean; rank?: number };
export type Cuts = { cuts: number[]; parts: PartMeta[] };
export type Segment = { index: number; start: number; end: number; name: string; keep: boolean };
export type Pause = [number, number];

/** What the server found in the video. Scenes are null until scene detection has run. */
export type Hints = { pauses: Pause[]; scenes: number[] | null; keyframes: number[] };

export const MIN_PART = 0.3;
const EPS = 1e-6;

export const EMPTY: Cuts = { cuts: [], parts: [{ name: "", keep: true }] };

/* ------------------------------------------------------------ the model */

export function segments(c: Cuts, duration: number): Segment[] {
  const edges = [0, ...c.cuts, duration];
  return c.parts.map((p, i) => ({ index: i, start: edges[i], end: edges[i + 1], name: p.name, keep: p.keep }));
}

/** The part a time falls in. */
export function partAt(c: Cuts, t: number): number {
  let i = 0;
  while (i < c.cuts.length && t >= c.cuts[i]) i++;
  return i;
}

/** Split the part under `t` in two. Null when `t` is too close to an edge or another cut. Both halves keep the
 * part's keep/remove state; the first keeps its name. */
export function addCut(c: Cuts, t: number, duration: number, minPart = MIN_PART): Cuts | null {
  if (!(t > minPart - EPS && t < duration - minPart + EPS)) return null;
  if (c.cuts.some((x) => Math.abs(x - t) < minPart - EPS)) return null;
  const i = partAt(c, t);
  const cuts = [...c.cuts.slice(0, i), t, ...c.cuts.slice(i)];
  const p = c.parts[i];
  const half: PartMeta = p.rank === undefined ? { name: "", keep: p.keep } : { name: "", keep: p.keep, rank: p.rank };
  const parts = [...c.parts.slice(0, i), p, half, ...c.parts.slice(i + 1)];
  return { cuts, parts };
}

/** Remove cut i: its two parts become one (kept if either was, named after the first that has a name). */
export function removeCut(c: Cuts, i: number): Cuts {
  if (i < 0 || i >= c.cuts.length) return c;
  const a = c.parts[i];
  const b = c.parts[i + 1];
  const merged: PartMeta = { name: a.name || b.name, keep: a.keep || b.keep };
  if (a.rank !== undefined) merged.rank = a.rank;
  return { cuts: c.cuts.filter((_, k) => k !== i), parts: [...c.parts.slice(0, i), merged, ...c.parts.slice(i + 2)] };
}

/** Where cut i may go: between its neighbours, leaving each part at least minPart long. */
export function cutRange(c: Cuts, i: number, duration: number, minPart = MIN_PART): [number, number] {
  const lo = (i > 0 ? c.cuts[i - 1] : 0) + minPart;
  const hi = (i < c.cuts.length - 1 ? c.cuts[i + 1] : duration) - minPart;
  return [lo, Math.max(lo, hi)];
}

export function moveCut(c: Cuts, i: number, t: number, duration: number, minPart = MIN_PART): Cuts {
  if (i < 0 || i >= c.cuts.length) return c;
  const [lo, hi] = cutRange(c, i, duration, minPart);
  const v = Math.min(hi, Math.max(lo, t));
  if (v === c.cuts[i]) return c;
  const cuts = [...c.cuts];
  cuts[i] = v;
  return { ...c, cuts };
}

export function setPart(c: Cuts, i: number, patch: Partial<PartMeta>): Cuts {
  if (i < 0 || i >= c.parts.length) return c;
  return { ...c, parts: c.parts.map((p, k) => (k === i ? { ...p, ...patch } : p)) };
}

/** Q / W: cut at `t` and delete the piece of that part before (or after) it, in one step. When `t` sits on a cut
 * already, the whole part on that side is deleted. Returns the edit and the deleted part, or null if there's
 * nothing on that side (`t` at the very start / end). */
export function deleteSide(c: Cuts, t: number, side: "before" | "after", duration: number, minPart = MIN_PART): { cuts: Cuts; part: number } | null {
  const probe = side === "before" ? t - minPart / 2 : t + minPart / 2;
  if (probe <= 0 || probe >= duration) return null;
  const cut = addCut(c, t, duration, minPart) ?? c;
  const part = partAt(cut, probe);
  return { cuts: setPart(cut, part, { keep: false }), part };
}

/** A fresh model from cut times (auto split): sorted, deduplicated, too-close ones dropped, every part kept. */
export function fromCuts(times: number[], duration: number, minPart = MIN_PART): Cuts {
  const cuts: number[] = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    if (t < minPart - EPS || t > duration - minPart + EPS) continue;
    if (cuts.length && t - cuts[cuts.length - 1] < minPart - EPS) continue;
    cuts.push(round3(t));
  }
  return { cuts, parts: Array.from({ length: cuts.length + 1 }, () => ({ name: "", keep: true })) };
}

/** Keep only [start, end]: the two outer parts are marked deleted (trim). */
export function setPartEdge(c: Cuts, i: number, edge: "start" | "end", t: number, duration: number, minPart = MIN_PART): Cuts {
  const segs = segments(c, duration);
  const s = segs[i];
  if (!s) return c;
  if (edge === "start") {
    if (i > 0) return moveCut(c, i - 1, t, duration, minPart);
    if (t - s.start < minPart || s.end - t < minPart) return c;
    const next = addCut(c, t, duration, minPart);
    return next ? setPart(next, 0, { keep: false, name: "" }) : c;
  }
  if (i < c.cuts.length) return moveCut(c, i, t, duration, minPart);
  if (s.end - t < minPart || t - s.start < minPart) return c;
  const next = addCut(c, t, duration, minPart);
  return next ? setPart(next, next.parts.length - 1, { keep: false, name: "" }) : c;
}

export function keptSegments(c: Cuts, duration: number): Segment[] {
  return segments(c, duration).filter((s) => s.keep);
}

export function keptDuration(c: Cuts, duration: number): number {
  return keptSegments(c, duration).reduce((a, s) => a + s.end - s.start, 0);
}

/** Every part in output order: by rank (after a reorder), then by time. */
export function ordered(c: Cuts, duration: number): Segment[] {
  const segs = segments(c, duration);
  return [...segs].sort((a, b) => (c.parts[a.index].rank ?? a.index) - (c.parts[b.index].rank ?? b.index) || a.start - b.start);
}

/** The edit as one sequence, the way the timeline shows it and playback runs: every part (deleted ones too) in
 * output order, each with `at`, where it starts on the sequence. Without a reorder this is plain video time. */
export type SeqClip = Segment & { at: number };

export function sequence(c: Cuts, duration: number): SeqClip[] {
  let at = 0;
  return ordered(c, duration).map((s) => {
    const clip = { ...s, at };
    at += s.end - s.start;
    return clip;
  });
}

/** Video time -> where it is on the sequence. */
export function seqTimeOf(seq: SeqClip[], c: Cuts, t: number): number {
  const i = partAt(c, t);
  const s = seq.find((x) => x.index === i);
  return s ? s.at + (t - s.start) : t;
}

/** A point on the sequence -> the part there and the video time it shows. */
export function sourceAt(seq: SeqClip[], x: number): { index: number; t: number } {
  let s = seq[seq.length - 1];
  for (const clip of seq) {
    if (x < clip.at + (clip.end - clip.start)) {
      s = clip;
      break;
    }
  }
  return { index: s.index, t: Math.max(s.start, Math.min(s.end, s.start + (x - s.at))) };
}

/** The next part to play after part `index` in the sequence, skipping deleted ones; null at the end. */
export function nextInSequence(seq: SeqClip[], index: number): SeqClip | null {
  const pos = seq.findIndex((s) => s.index === index);
  return seq.slice(pos + 1).find((s) => s.keep) ?? null;
}

/** Move part `index` to position `to` of the output order. Every part gets a rank, so the order sticks. */
export function movePart(c: Cuts, duration: number, index: number, to: number): Cuts {
  const order = ordered(c, duration).map((s) => s.index);
  const from = order.indexOf(index);
  if (from < 0) return c;
  const dest = Math.max(0, Math.min(order.length - 1, to));
  if (dest === from) return c;
  order.splice(from, 1);
  order.splice(dest, 0, index);
  const rank = new Map(order.map((i, pos) => [i, pos]));
  return { ...c, parts: c.parts.map((p, i) => ({ ...p, rank: rank.get(i)! })) };
}

/** The API request: kept parts only, in output order. */
export function toRequest(c: Cuts, duration: number): { start: number; end: number; name: string }[] {
  return ordered(c, duration)
    .filter((s) => s.keep)
    .map((s) => ({ start: round3(s.start), end: round3(s.end), name: s.name.trim() }));
}

/** Clamp a saved model to a (possibly slightly different) duration, dropping cuts that no longer fit. */
export function fitTo(c: Cuts, duration: number, minPart = MIN_PART): Cuts {
  let out = c;
  for (let i = out.cuts.length - 1; i >= 0; i--) {
    if (out.cuts[i] > duration - minPart) out = removeCut(out, i);
  }
  return out;
}

/** Rebuild the editor's model from the parts sent last time (the server keeps them): every start and end
 * becomes a cut; parts inside a sent segment are kept and carry its name, the gaps between them are removed. */
export function fromSegments(segs: { start: number; end: number; name: string }[], duration: number, minPart = MIN_PART): Cuts {
  if (!segs.length) return EMPTY;
  const c = fromCuts(segs.flatMap((s) => [s.start, s.end]), duration, minPart);
  // Sent in another order than time: give every part a rank so the editor shows (and keeps) that order.
  const reordered = segs.some((s, i) => i > 0 && s.start < segs[i - 1].start);
  let last = -0.5;
  return {
    cuts: c.cuts,
    parts: segments(c, duration).map((p) => {
      const mid = (p.start + p.end) / 2;
      const at = segs.findIndex((s) => mid > s.start && mid < s.end);
      const seg = segs[at];
      const meta: PartMeta = { name: seg && Math.abs(seg.start - p.start) < 0.01 ? seg.name : "", keep: !!seg };
      if (reordered) {
        meta.rank = seg ? at : last + 0.5;
        if (seg) last = at;
      }
      return meta;
    }),
  };
}

/* ------------------------------------------------------------ history */

export type History = { past: Cuts[]; present: Cuts; future: Cuts[] };
const HISTORY_MAX = 100;

export const history = (present: Cuts = EMPTY): History => ({ past: [], present, future: [] });

export function push(h: History, next: Cuts): History {
  if (next === h.present || sameCuts(next, h.present)) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: next, future: [] };
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

export function sameCuts(a: Cuts, b: Cuts): boolean {
  return (
    a.cuts.length === b.cuts.length &&
    a.cuts.every((x, i) => Math.abs(x - b.cuts[i]) < 1e-4) &&
    a.parts.every((p, i) => p.name === b.parts[i].name && p.keep === b.parts[i].keep && p.rank === b.parts[i].rank)
  );
}

/* ------------------------------------------------------------ snapping */

export const pauseMid = (p: Pause): number => (p[0] + p[1]) / 2;

/** The nearest candidate within `tolerance` seconds, or null. */
export function snapTime(t: number, candidates: number[], tolerance: number): number | null {
  let best: number | null = null;
  let dist = tolerance;
  for (const c of candidates) {
    const d = Math.abs(c - t);
    if (d <= dist) {
      dist = d;
      best = c;
    }
  }
  return best;
}

/** Lossless (Fast) cuts must be on a keyframe: the nearest one inside the video. */
export function nearestKeyframe(t: number, keyframes: number[], duration: number, minPart = MIN_PART): number {
  let best = t;
  let dist = Infinity;
  for (const k of keyframes) {
    if (k < minPart || k > duration - minPart) continue;
    const d = Math.abs(k - t);
    if (d < dist) {
      dist = d;
      best = k;
    }
  }
  return best;
}

/** Move every cut onto its nearest keyframe (switching to Fast). Cuts that land together are merged. */
export function snapAllToKeyframes(c: Cuts, keyframes: number[], duration: number, minPart = MIN_PART): Cuts {
  if (!keyframes.length) return c;
  let out = c;
  for (let i = 0; i < out.cuts.length; i++) {
    const k = nearestKeyframe(out.cuts[i], keyframes, duration, minPart);
    const cuts = [...out.cuts];
    cuts[i] = k;
    out = { ...out, cuts };
  }
  // Merge cuts that now coincide or sit closer than minPart (keep the first of each pair).
  for (let i = out.cuts.length - 1; i > 0; i--) {
    if (out.cuts[i] - out.cuts[i - 1] < minPart - EPS) out = removeCut(out, i);
  }
  return out;
}

export const onKeyframes = (c: Cuts, keyframes: number[]): boolean =>
  c.cuts.every((t) => keyframes.some((k) => Math.abs(k - t) < 1e-3));

/** Average seconds between keyframes ("a lossless cut can land every ~2 s"). */
export function keyframeSpacing(keyframes: number[], duration: number): number | null {
  if (keyframes.length < 2) return keyframes.length ? duration : null;
  return duration / keyframes.length;
}

/* ------------------------------------------------------------ auto split */

type Candidate = { t: number; weight: number };

function candidates(h: Hints, lo: number, hi: number): Candidate[] {
  const out: Candidate[] = [];
  for (const p of h.pauses) {
    // The point of the silence closest to the window (a little inside it), not only its middle: a 3-part split
    // whose target sits just before a pause should still land in it.
    const margin = Math.min(0.12, (p[1] - p[0]) / 2);
    const inLo = Math.max(lo, p[0] + margin);
    const inHi = Math.min(hi, p[1] - margin);
    if (inLo > inHi) continue;
    const m = pauseMid(p);
    const t = m >= inLo && m <= inHi ? m : Math.abs(inLo - m) < Math.abs(inHi - m) ? inLo : inHi;
    out.push({ t: round3(t), weight: Math.min(1, (p[1] - p[0]) / 0.8) });
  }
  for (const s of h.scenes ?? []) if (s >= lo && s <= hi) out.push({ t: s, weight: 0.9 });
  return out;
}

/** The best cut near `target` inside [lo, hi]: a long pause or a scene change, close to the target. */
function bestNear(h: Hints, target: number, lo: number, hi: number, tol: number): number | null {
  let best: number | null = null;
  let score = -Infinity;
  for (const c of candidates(h, lo, hi)) {
    const s = c.weight - (Math.abs(target - c.t) / Math.max(tol, EPS)) * 0.6;
    if (s > score) {
      score = s;
      best = c.t;
    }
  }
  return best;
}

export type AutoOptions = { smart: boolean; fast: boolean; minPart?: number };

/** Parts of at most `seconds` (a platform's limit), as few as possible. Smart: each cut moves a little earlier to
 * a pause or scene change, so no part ends mid-word, and no part ever gets longer than the limit. */
export function splitEvery(duration: number, seconds: number, h: Hints, o: AutoOptions): number[] {
  const minPart = o.minPart ?? MIN_PART;
  if (!(seconds > 0) || duration <= seconds + 0.05) return [];
  const tol = Math.min(seconds * 0.25, 8);
  const cuts: number[] = [];
  let pos = 0;
  for (let guard = 0; duration - pos > seconds + 0.05 && guard < 10_000; guard++) {
    const target = pos + seconds;
    let cut = target;
    if (o.fast && h.keyframes.length) {
      const before = h.keyframes.filter((k) => k > pos + minPart && k <= target + 1e-3);
      const ok = o.smart ? before.filter((k) => k >= target - tol) : before;
      const smartPick = o.smart ? bestNear(h, target, target - tol, target, tol) : null;
      // Lossless: the keyframe closest to the smart pick (or to the limit), never past the limit.
      const pool = ok.length ? ok : before;
      if (pool.length) {
        const aim = smartPick ?? target;
        cut = pool.reduce((a, k) => (Math.abs(k - aim) < Math.abs(a - aim) ? k : a), pool[pool.length - 1]);
      } else {
        // Keyframes further apart than the limit: the first one after (the part will run over). None left:
        // nothing more can be cut losslessly.
        const next = h.keyframes.find((k) => k > pos + minPart);
        if (next === undefined) break;
        cut = next;
      }
    } else if (o.smart) {
      cut = bestNear(h, target, Math.max(pos + minPart, target - tol), target, tol) ?? target;
    }
    if (cut <= pos + minPart || cut >= duration - minPart) break;
    cuts.push(round3(cut));
    pos = cut;
  }
  return cuts;
}

/** `n` parts of about the same length. Smart: each cut moves to a nearby pause or scene change. */
export function splitEqual(duration: number, n: number, h: Hints, o: AutoOptions): number[] {
  const minPart = o.minPart ?? MIN_PART;
  const count = Math.max(1, Math.min(Math.floor(n), Math.floor(duration / Math.max(minPart, 0.5))));
  const len = duration / count;
  const tol = Math.min(len * 0.12, 4);
  const cuts: number[] = [];
  for (let i = 1; i < count; i++) {
    const target = len * i;
    let cut = target;
    if (o.smart) cut = bestNear(h, target, target - tol, target + tol, tol) ?? target;
    if (o.fast && h.keyframes.length) cut = nearestKeyframe(cut, h.keyframes, duration, minPart);
    const prev = cuts.length ? cuts[cuts.length - 1] : 0;
    if (cut - prev >= minPart && duration - cut >= minPart) cuts.push(round3(cut));
  }
  return cuts;
}

/** A cut at every scene change, skipping ones closer than `minGap` to the previous cut. */
export function splitAtScenes(duration: number, h: Hints, o: AutoOptions & { minGap?: number }): number[] {
  const minPart = o.minPart ?? MIN_PART;
  const gap = Math.max(minPart, o.minGap ?? 1);
  const cuts: number[] = [];
  for (const s0 of h.scenes ?? []) {
    const s = o.fast && h.keyframes.length ? nearestKeyframe(s0, h.keyframes, duration, minPart) : s0;
    const prev = cuts.length ? cuts[cuts.length - 1] : 0;
    if (s - prev >= gap && duration - s >= gap) cuts.push(round3(s));
  }
  return cuts;
}

/* ------------------------------------------------------------ time */

const round3 = (t: number) => Math.round(t * 1000) / 1000;

/** "1:02.5" (tenths) or "1:02.53" (hundredths); hours when needed. */
export function formatTime(sec: number, digits: 1 | 2 = 1): string {
  const scale = digits === 2 ? 100 : 10;
  const total = Math.round(Math.max(0, sec) * scale) / scale;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total - h * 3600 - m * 60;
  const ss = s.toFixed(digits).padStart(digits + 3, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "45 s", "1 min 30 s", "1 h 05 min": a part's length. */
export function formatLength(sec: number): string {
  const t = Math.max(0, sec);
  if (t < 60) return `${t < 10 ? Math.round(t * 10) / 10 : Math.round(t)} s`;
  const s = Math.round(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** "1:02.5", "62.5", "1:02:03", "62,5" -> seconds. Null if it isn't a time. */
export function parseTime(v: string): number | null {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  if (!/^\d+(?:\.\d+)?(?::\d{1,2}(?:\.\d+)?){0,2}$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Seconds between ruler labels so they're at least `minPx` apart. */
export function tickStep(pxPerSec: number, minPx = 72): number {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
  return steps.find((s) => s * pxPerSec >= minPx) ?? steps[steps.length - 1];
}

/** Which filmstrip thumbnail shows time t. */
export function thumbIndex(t: number, interval: number, count: number): number {
  if (!(interval > 0) || count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(t / interval)));
}

/* ------------------------------------------------------------ output */

export type SplitMode = "precise" | "fast";
export type SplitOutput = "separate" | "join";

/** The main button's words. */
export function actionLabel(c: Cuts, duration: number, output: SplitOutput): string {
  const kept = keptSegments(c, duration);
  if (!kept.length) return "Restore at least one part";
  if (output === "join") return kept.length === 1 ? `Export the video (${formatLength(kept[0].end - kept[0].start)})` : `Join ${kept.length} parts into one video`;
  return kept.length === 1 ? "Export 1 video" : `Split into ${kept.length} videos`;
}

/** A reason the split can't start yet, or null. */
export function blockReason(c: Cuts, duration: number, o: { output: SplitOutput; mode: SplitMode; maxParts: number; preciseMaxSec: number }): string | null {
  const kept = keptSegments(c, duration);
  if (!kept.length) return "Every part is deleted. Restore at least one.";
  if (o.output === "separate" && kept.length > o.maxParts) return `That's ${kept.length} parts. Please make up to ${o.maxParts} at a time.`;
  if (o.mode === "precise" && keptDuration(c, duration) > o.preciseMaxSec + 1)
    return `Precise cuts can make up to ${formatLength(o.preciseMaxSec)} of this video at a time. Keep fewer parts, or split it in two goes.`;
  if (o.output === "separate" && kept.length === 1 && c.cuts.length === 0) return "Add a cut first: press S or use Auto split.";
  return null;
}

/** About how big a part will be (same bitrate as the source). */
export const estimateBytes = (seconds: number, duration: number, sourceBytes: number | null | undefined): number | null =>
  sourceBytes && duration > 0 ? (sourceBytes * seconds) / duration : null;
