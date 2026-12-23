/** One colour per part (repeating), used on the timeline and in the parts list so they're easy to match up.
 * Full class names: Tailwind only generates classes it finds written out in the source. */
export const PART_COLORS = [
  { fill: "bg-rose-500/15", bar: "bg-rose-500", chip: "bg-rose-600" },
  { fill: "bg-sky-500/15", bar: "bg-sky-500", chip: "bg-sky-600" },
  { fill: "bg-amber-500/15", bar: "bg-amber-500", chip: "bg-amber-600" },
  { fill: "bg-emerald-500/15", bar: "bg-emerald-500", chip: "bg-emerald-600" },
  { fill: "bg-violet-500/15", bar: "bg-violet-500", chip: "bg-violet-600" },
  { fill: "bg-orange-500/15", bar: "bg-orange-500", chip: "bg-orange-600" },
] as const;
