import clsx from "clsx";

/** Studio light behind the speaker: one warm hue each, so the three clips read as three different shoots. */
const LIGHT = {
  amber: { glow: "#5a412c", floor: "#17120e" },
  slate: { glow: "#3b4048", floor: "#121315" },
  rose: { glow: "#55332d", floor: "#16100f" },
} as const;

export type ClipFrameProps = {
  score: number;
  hook: string;
  /** caption line; the word in `hot` is drawn in the highlight colour, like the real export */
  caption: string;
  hot?: string;
  range: string;
  light?: keyof typeof LIGHT;
  /** played share of the clip, 0 to 1 */
  played?: number;
  className?: string;
};

/**
 * A finished vertical clip, drawn in code: the speaker under studio light, the hook title on top,
 * word-by-word captions with one highlighted word, and the clip's score. The caption look (heavy
 * uppercase, yellow highlight) is the product's own default style, so it stays bold on purpose.
 */
export function ClipFrame({ score, hook, caption, hot, range, light = "amber", played = 0.4, className }: ClipFrameProps) {
  const l = LIGHT[light];
  return (
    <figure className={clsx("min-w-0", className)}>
      <div
        className="relative aspect-[9/16] overflow-hidden rounded-xl border border-black/10 shadow-sm dark:border-white/10"
        style={{ background: `radial-gradient(120% 65% at 50% 34%, ${l.glow} 0%, ${l.floor} 72%)` }}
      >
        <svg aria-hidden viewBox="0 0 90 160" className="absolute inset-x-0 bottom-0 w-full" preserveAspectRatio="xMidYMax meet">
          <circle cx="45" cy="70" r="15" fill="#0c0a09" />
          <path d="M12 160c0-26 14-50 33-50s33 24 33 50Z" fill="#0c0a09" />
          <path d="M31 63a15 15 0 0 1 24-8" stroke="rgba(255,228,190,0.22)" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </svg>
        <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white">{score}</span>
        <p className="absolute inset-x-3 top-[18%] text-center text-[11px] font-extrabold uppercase leading-tight text-white sm:text-xs">{hook}</p>
        <p
          className="absolute inset-x-2 top-[66%] text-center text-[11px] font-extrabold uppercase leading-tight text-white sm:text-[13px]"
          style={{ textShadow: "0 1px 0 #000, 0 0 3px #000" }}
        >
          {caption.split(" ").map((w, i) => (
            <span key={i} style={hot && w.replace(/\W/g, "").toLowerCase() === hot.toLowerCase() ? { color: "#FFE14D" } : undefined}>
              {i > 0 && " "}
              {w}
            </span>
          ))}
        </p>
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25">
          <span className="block h-full bg-white" style={{ width: `${Math.round(played * 100)}%` }} />
        </span>
      </div>
      <figcaption className="mt-2 font-mono text-[11px] tabular-nums text-subtle" dir="ltr">
        {range}
      </figcaption>
    </figure>
  );
}
