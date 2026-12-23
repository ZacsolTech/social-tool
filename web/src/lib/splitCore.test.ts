import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY,
  type Cuts,
  type Hints,
  actionLabel,
  addCut,
  blockReason,
  cutRange,
  deleteSide,
  movePart,
  nextInSequence,
  seqTimeOf,
  sequence,
  sourceAt,
  ordered,
  fitTo,
  formatLength,
  formatTime,
  fromCuts,
  fromSegments,
  history,
  keptDuration,
  moveCut,
  nearestKeyframe,
  onKeyframes,
  parseTime,
  partAt,
  push,
  redo,
  sameCuts,
  removeCut,
  segments,
  setPart,
  setPartEdge,
  snapAllToKeyframes,
  snapTime,
  splitAtScenes,
  splitEqual,
  splitEvery,
  thumbIndex,
  tickStep,
  toRequest,
  undo,
} from "./splitCore.ts";

const NONE: Hints = { pauses: [], scenes: null, keyframes: [] };
const D = 100;

function build(...times: number[]): Cuts {
  let c: Cuts = EMPTY;
  for (const t of times) c = addCut(c, t, D) ?? c;
  return c;
}

/* ------------------------------------------------------------ model */

test("cuts split the part under them, in time order, whatever order they're added in", () => {
  const c = build(60, 20, 40);
  assert.deepEqual(c.cuts, [20, 40, 60]);
  assert.equal(c.parts.length, 4);
  assert.deepEqual(
    segments(c, D).map((s) => [s.start, s.end]),
    [
      [0, 20],
      [20, 40],
      [40, 60],
      [60, 100],
    ],
  );
  assert.equal(partAt(c, 0), 0);
  assert.equal(partAt(c, 20), 1);
  assert.equal(partAt(c, 99.9), 3);
});

test("cuts too close to an edge or another cut are refused", () => {
  const c = build(50);
  assert.equal(addCut(c, 50.1, D), null);
  assert.equal(addCut(c, 0.1, D), null);
  assert.equal(addCut(c, 99.9, D), null);
  assert.notEqual(addCut(c, 50.5, D), null);
});

test("a new cut keeps the part's name on the first half and its removed state on both", () => {
  let c = setPart(build(50), 1, { name: "Ending", keep: false });
  c = addCut(c, 75, D)!;
  assert.deepEqual(c.parts, [
    { name: "", keep: true },
    { name: "Ending", keep: false },
    { name: "", keep: false },
  ]);
});

test("Q / W delete the piece before or after the playhead in one step", () => {
  const before = deleteSide(EMPTY, 4, "before", 10)!;
  assert.deepEqual(before.cuts.cuts, [4]);
  assert.equal(before.part, 0);
  assert.deepEqual(before.cuts.parts.map((p) => p.keep), [false, true]);
  const after = deleteSide(before.cuts, 7, "after", 10)!;
  assert.deepEqual(after.cuts.cuts, [4, 7]);
  assert.deepEqual(after.cuts.parts.map((p) => p.keep), [false, true, false]);
  // On a cut already: the whole part on that side goes, no new cut.
  const onCut = deleteSide(fromCuts([3, 6], 10), 6, "before", 10)!;
  assert.deepEqual(onCut.cuts.cuts, [3, 6]);
  assert.deepEqual(onCut.cuts.parts.map((p) => p.keep), [true, false, true]);
  assert.equal(deleteSide(EMPTY, 0, "before", 10), null);
  assert.equal(deleteSide(EMPTY, 10, "after", 10), null);
});

test("parts can be reordered; the request, splits and a restored split keep that order", () => {
  const c = fromCuts([5, 10, 15], 20);
  const moved = movePart(c, 20, 3, 0);                               // the last part first
  assert.deepEqual(ordered(moved, 20).map((s) => s.index), [3, 0, 1, 2]);
  assert.deepEqual(toRequest(moved, 20).map((s) => s.start), [15, 0, 5, 10]);
  // Splitting a part keeps both halves where the part was in the order.
  const split = addCut(moved, 2, 20)!;
  assert.deepEqual(ordered(split, 20).map((s) => s.start), [15, 0, 2, 5, 10]);
  // Deleted parts stay in the list but not in the request.
  const del = setPart(moved, 0, { keep: false });
  assert.deepEqual(toRequest(del, 20).map((s) => s.start), [15, 5, 10]);
  // The server's segments come back in that order.
  const back = fromSegments(toRequest(del, 20), 20);
  assert.deepEqual(toRequest(back, 20).map((s) => s.start), [15, 5, 10]);
  assert.equal(movePart(c, 20, 1, 1), c);                             // no move, same value (no undo step)
  assert.ok(!sameCuts(c, moved));
});

test("the timeline and playback follow the chosen order", () => {
  const c = movePart(fromCuts([5, 10, 15], 20), 20, 3, 0);           // 15-20 first, then 0-5, 5-10, 10-15
  const seq = sequence(c, 20);
  assert.deepEqual(seq.map((s) => [s.index, s.at]), [[3, 0], [0, 5], [1, 10], [2, 15]]);
  assert.equal(seqTimeOf(seq, c, 17), 2);                            // 2 s into the first clip
  assert.equal(seqTimeOf(seq, c, 1), 6);
  assert.deepEqual(sourceAt(seq, 2), { index: 3, t: 17 });
  assert.deepEqual(sourceAt(seq, 6), { index: 0, t: 1 });
  assert.deepEqual(sourceAt(seq, 99), { index: 2, t: 15 });          // past the end: the end of the last clip
  assert.equal(nextInSequence(seq, 3)!.index, 0);                    // after 15-20 comes 0-5
  const del = setPart(c, 0, { keep: false });
  assert.equal(nextInSequence(sequence(del, 20), 3)!.index, 1);      // deleted clips are skipped
  assert.equal(nextInSequence(seq, 2), null);
  // No reorder: the sequence is plain video time.
  const plain = sequence(fromCuts([5], 20), 20);
  assert.equal(seqTimeOf(plain, fromCuts([5], 20), 7), 7);
});

test("removing a cut merges its parts (kept if either was)", () => {
  let c = setPart(setPart(build(30, 60), 1, { keep: false }), 2, { name: "B" });
  c = removeCut(c, 1);
  assert.deepEqual(c.cuts, [30]);
  assert.deepEqual(c.parts[1], { name: "B", keep: true });
  assert.equal(removeCut(c, 7), c);
});

test("moving a cut stays between its neighbours", () => {
  const c = build(30, 60);
  assert.deepEqual(moveCut(c, 0, 45, D).cuts, [45, 60]);
  assert.deepEqual(moveCut(c, 0, 80, D).cuts, [59.7, 60]);
  assert.deepEqual(moveCut(c, 1, -5, D).cuts, [30, 30.3]);
  assert.deepEqual(cutRange(c, 1, D), [30.3, 99.7]);
  assert.equal(moveCut(c, 0, 30, D), c);
});

test("setting a part's start or end trims the outside parts away", () => {
  let c = setPartEdge(EMPTY, 0, "start", 12, D);
  assert.deepEqual(c.cuts, [12]);
  assert.deepEqual(c.parts.map((p) => p.keep), [false, true]);
  c = setPartEdge(c, 1, "end", 80, D);
  assert.deepEqual(c.cuts, [12, 80]);
  assert.deepEqual(c.parts.map((p) => p.keep), [false, true, false]);
  assert.deepEqual(toRequest(c, D), [{ start: 12, end: 80, name: "" }]);
  // Inside the video, the edge is just the cut moving.
  assert.deepEqual(setPartEdge(c, 1, "start", 20, D).cuts, [20, 80]);
});

test("the request has the kept parts only, trimmed names, and the kept length adds up", () => {
  const c = setPart(setPart(build(10, 50), 1, { keep: false }), 2, { name: "  Tail " });
  assert.deepEqual(toRequest(c, D), [
    { start: 0, end: 10, name: "" },
    { start: 50, end: 100, name: "Tail" },
  ]);
  assert.equal(keptDuration(c, D), 60);
});

test("the editor rebuilds the last split from the server's segments", () => {
  const c = setPart(setPart(build(10, 50, 70), 1, { keep: false }), 2, { name: "Mid" });
  const back = fromSegments(toRequest(c, D), D);
  assert.deepEqual(back.cuts, c.cuts);
  assert.deepEqual(back.parts, c.parts.map((p) => ({ ...p, name: p.name.trim() })));
  assert.deepEqual(fromSegments([], D), EMPTY);
});

test("auto cuts are sorted, deduplicated and kept away from the edges", () => {
  assert.deepEqual(fromCuts([50, 10, 10.1, 0.1, 99.95, 30], D).cuts, [10, 30, 50]);
  assert.deepEqual(fitTo(build(20, 99), 98).cuts, [20]);
});

/* ------------------------------------------------------------ history */

test("undo and redo walk the edits; unchanged edits aren't recorded", () => {
  let h = history();
  h = push(h, build(50));
  h = push(h, build(50));
  h = push(h, build(50, 75));
  assert.equal(h.past.length, 2);
  h = undo(h);
  assert.deepEqual(h.present.cuts, [50]);
  h = undo(h);
  assert.deepEqual(h.present.cuts, []);
  assert.equal(undo(h), h);
  h = redo(redo(h));
  assert.deepEqual(h.present.cuts, [50, 75]);
  h = push(undo(h), build(10));
  assert.equal(h.future.length, 0);
});

/* ------------------------------------------------------------ snapping */

test("snapping picks the nearest candidate within the tolerance", () => {
  assert.equal(snapTime(10.2, [5, 10, 10.5], 0.4), 10);
  assert.equal(snapTime(10.2, [5, 12], 0.5), null);
});

test("Fast mode moves every cut onto a keyframe and merges cuts that collide", () => {
  const keys = [0, 2, 4, 6, 8, 10];
  assert.equal(nearestKeyframe(4.9, keys, D), 4);
  assert.equal(nearestKeyframe(5.1, keys, D), 6);
  const c = snapAllToKeyframes(build(3.1, 3.4, 7.2), keys, D);
  assert.deepEqual(c.cuts, [4, 8]);
  assert.equal(c.parts.length, 3);
  assert.ok(onKeyframes(c, keys));
  assert.ok(!onKeyframes(build(3.1), keys));
});

/* ------------------------------------------------------------ auto split */

const talk: Hints = {
  pauses: [
    [27.5, 28.3],
    [56.0, 57.2],
    [58.8, 59.0],
    [86.0, 87.0],
  ],
  scenes: [45],
  keyframes: Array.from({ length: 50 }, (_, i) => i * 2),
};

test("every 30 s: plain cuts at the limit", () => {
  assert.deepEqual(splitEvery(D, 30, NONE, { smart: false, fast: false }), [30, 60, 90]);
  assert.deepEqual(splitEvery(25, 30, NONE, { smart: false, fast: false }), []);
});

test("every 30 s, smart: cuts move back to a pause, and no part is ever over the limit", () => {
  const cuts = splitEvery(D, 30, talk, { smart: true, fast: false });
  assert.deepEqual(cuts, [27.9, 56.6, 86.5]);
  const edges = [0, ...cuts, D];
  for (let i = 1; i < edges.length; i++) assert.ok(edges[i] - edges[i - 1] <= 30 + 1e-9);
});

test("every 30 s, Fast: cuts on keyframes, still within the limit", () => {
  const cuts = splitEvery(D, 30, talk, { smart: true, fast: true });
  assert.ok(cuts.every((t) => talk.keyframes.includes(t)));
  const edges = [0, ...cuts, D];
  for (let i = 1; i < edges.length; i++) assert.ok(edges[i] - edges[i - 1] <= 30 + 1e-9, String(edges));
  // Keyframes further apart than the limit: the first one after is used rather than looping forever.
  const sparse = splitEvery(D, 10, { ...NONE, keyframes: [0, 25, 50, 75] }, { smart: false, fast: true });
  assert.deepEqual(sparse, [25, 50, 75]);
});

test("equal parts: the same length, moved to a nearby pause when smart", () => {
  assert.deepEqual(splitEqual(D, 4, NONE, { smart: false, fast: false }), [25, 50, 75]);
  assert.deepEqual(splitEqual(D, 2, talk, { smart: true, fast: false }), [50]); // nothing within 4 s of 50: stays put
  assert.deepEqual(splitEqual(120, 2, { ...NONE, pauses: [[57, 58.6]] }, { smart: true, fast: false }), [57.8]);
  assert.deepEqual(splitEqual(D, 1, NONE, { smart: true, fast: false }), []);
  // The pause starts inside the window but its middle is outside: the cut goes to its in-window edge (in the silence).
  assert.deepEqual(splitEqual(20, 3, { ...NONE, pauses: [[7.05, 8]] }, { smart: true, fast: false }), [7.467, 13.333]);
  assert.equal(splitEqual(2, 50, NONE, { smart: false, fast: false }).length, 3);   // never parts under 0.5 s
});

test("scene changes, skipping ones too close together", () => {
  const h: Hints = { ...NONE, scenes: [0.2, 5, 5.5, 12, 99.8] };
  assert.deepEqual(splitAtScenes(D, h, { smart: false, fast: false }), [5, 12]);
  assert.deepEqual(splitAtScenes(D, { ...NONE, scenes: null }, { smart: false, fast: false }), []);
});

/* ------------------------------------------------------------ time + labels */

test("times format and parse both ways", () => {
  assert.equal(formatTime(62.54), "1:02.5");
  assert.equal(formatTime(62.546, 2), "1:02.55");
  assert.equal(formatTime(3723.4), "1:02:03.4");
  assert.equal(formatTime(59.97), "1:00.0");
  assert.equal(parseTime("1:02.5"), 62.5);
  assert.equal(parseTime("62,5"), 62.5);
  assert.equal(parseTime("1:02:03"), 3723);
  assert.equal(parseTime("1:75"), null);
  assert.equal(parseTime("abc"), null);
  assert.equal(parseTime(""), null);
  assert.equal(formatLength(4.25), "4.3 s");
  assert.equal(formatLength(45), "45 s");
  assert.equal(formatLength(90), "1 min 30 s");
  assert.equal(formatLength(120), "2 min");
  assert.equal(formatLength(3900), "1 h 05 min");
});

test("ruler labels stay readable at any zoom; filmstrip lookup is clamped", () => {
  assert.equal(tickStep(100), 1);
  assert.equal(tickStep(10), 10);
  assert.equal(tickStep(0.5), 300);
  assert.equal(thumbIndex(5.5, 1, 20), 5);
  assert.equal(thumbIndex(500, 1, 20), 19);
  assert.equal(thumbIndex(-1, 1, 20), 0);
});

test("the main button says what will happen, and a split that can't run says why", () => {
  const c = setPart(build(30, 60), 1, { keep: false });
  assert.equal(actionLabel(c, D, "separate"), "Split into 2 videos");
  assert.equal(actionLabel(c, D, "join"), "Join 2 parts into one video");
  assert.equal(actionLabel(setPart(c, 0, { keep: false }), D, "join"), "Export the video (40 s)");
  const o = { output: "separate" as const, mode: "precise" as const, maxParts: 100, preciseMaxSec: 3600 };
  assert.equal(blockReason(c, D, o), null);
  assert.match(blockReason(EMPTY, D, o)!, /Add a cut first/);
  assert.equal(blockReason(EMPTY, D, { ...o, output: "join" }), null);
  assert.match(blockReason(c, D, { ...o, preciseMaxSec: 30 })!, /split it in two goes/);
  assert.match(blockReason(c, D, { ...o, maxParts: 1 })!, /up to 1 at a time/);
  const none = setPart(setPart(setPart(c, 0, { keep: false }), 1, { keep: false }), 2, { keep: false });
  assert.match(blockReason(none, D, o)!, /Restore at least one/);
});
