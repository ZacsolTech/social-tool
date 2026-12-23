"use client";

import clsx from "clsx";
import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { SectionHeading } from "./sections";

type DemoClip = {
  id: string;
  src: string;
  score: number;
  title: string;
  hook: string;
  range: string;
  durationSec: number;
  cropXPercent: number;
  scores: [number, number, number, number];
  phrases: string[];
};

const TRANSCRIPT_LINES = [
  { t: "00:00", text: "One browser workspace for every short-form video workflow.", clipIdx: null },
  { t: "00:08", text: "AI Clips finds viral hooks and reframes speakers to 9:16.", clipIdx: 0 },
  { t: "00:19", text: "Auto Captions renders 40+ languages including Urdu & Arabic.", clipIdx: 1 },
  { t: "00:31", text: "Download HD MP4s, hit 16 MB limits, and split on pauses.", clipIdx: 2 },
  { t: "00:42", text: "Zero watermarks, zero sign-up, ready to publish.", clipIdx: null },
] as const;

const CLIPS: DemoClip[] = [
  {
    id: "clip-1",
    src: "/demo/clip-1.mp4",
    score: 96,
    title: "AI Clips & Smart Reframe",
    hook: "AI CLIPS + REFRAME",
    range: "00:08 → 00:19",
    durationSec: 6,
    cropXPercent: 7,
    scores: [98, 95, 96, 94],
    phrases: ["AI Clips finds viral hooks", "tracks the active speaker", "and exports crisp 9:16"],
  },
  {
    id: "clip-2",
    src: "/demo/clip-2.mp4",
    score: 91,
    title: "Auto Captions in 40+ Languages",
    hook: "40+ LANGUAGE CAPTIONS",
    range: "00:19 → 00:31",
    durationSec: 6,
    cropXPercent: 35,
    scores: [92, 90, 93, 89],
    phrases: ["Dual-pass AI captions", "for Urdu, Hindi & Arabic", "word-by-word perfection"],
  },
  {
    id: "clip-3",
    src: "/demo/clip-3.mp4",
    score: 87,
    title: "Download, Compress & Split",
    hook: "COMPRESS & SPLIT",
    range: "00:31 → 00:42",
    durationSec: 6,
    cropXPercent: 64,
    scores: [88, 89, 86, 85],
    phrases: ["Download HD MP4s fast", "hit 16 MB WhatsApp limits", "and split on pauses"],
  },
];

export function ClipsDemo() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0.2);

  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const clipVideoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const activeClip = CLIPS[activeIdx];

  useEffect(() => {
    const srcVid = sourceVideoRef.current;
    if (srcVid) {
      if (playing) srcVid.play().catch(() => {});
      else srcVid.pause();
    }
    clipVideoRefs.current.forEach((vid, i) => {
      if (!vid) return;
      if (playing && i === activeIdx) vid.play().catch(() => {});
      else vid.pause();
    });
  }, [playing, activeIdx]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setProgress((prev) => {
        const next = prev + dt / activeClip.durationSec;
        if (next >= 1) {
          setActiveIdx((i) => (i + 1) % CLIPS.length);
          return 0;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, activeClip.durationSec]);

  const { currentPhrase, activeWordIdx } = useMemo(() => {
    const phrases = activeClip.phrases;
    const phraseFloat = progress * phrases.length;
    const pIdx = Math.min(phrases.length - 1, Math.floor(phraseFloat));
    const withinPhrase = phraseFloat - pIdx;
    const words = phrases[pIdx].split(" ");
    const wIdx = Math.min(words.length - 1, Math.floor(withinPhrase * words.length));
    return { currentPhrase: words, activeWordIdx: wIdx };
  }, [activeClip.phrases, progress]);

  const selectClip = (idx: number) => {
    setActiveIdx(idx);
    setProgress(0.04);
    setPlaying(true);
    const vid = clipVideoRefs.current[idx];
    if (vid) vid.currentTime = 0;
  };

  return (
    <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 sm:pt-16">
      <SectionHeading eyebrow="How it looks" title="Klyprima promo in, 3 tool Shorts out" />
      <div className="mt-6 grid gap-6 rounded-2xl border border-line bg-elev p-4 shadow-card sm:p-6 lg:grid-cols-[1fr_1.15fr] lg:items-start lg:gap-8">
        {/* Left: 16:9 Source Video + Timed Transcript */}
        <div className="flex flex-col gap-3">
          <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-[#120e0f]">
            <video
              ref={sourceVideoRef}
              src="/demo/source-16x9.mp4"
              muted
              loop
              playsInline
              autoPlay
              className="h-full w-full object-cover"
            />
            {/* Auto-Director 9:16 crop window */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-2 w-[31%] rounded-lg border-2 border-gold bg-gold/10 shadow-[0_0_0_999px_rgba(12,8,9,0.42)] transition-all duration-500 ease-out"
              style={{ left: `${activeClip.cropXPercent}%` }}
            >
              <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-gold">
                9:16
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pause demo" : "Play demo"}
              className="absolute bottom-2.5 left-2.5 inline-flex size-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-md transition-transform hover:bg-accent-hover active:scale-95"
            >
              {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-0.5" />}
            </button>
          </div>

          <div className="rounded-xl border border-line bg-bg p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-3 border-b border-line pb-2.5">
              <p className="text-sm font-semibold">Timed transcript</p>
              <span className="rounded-md border border-line bg-elev px-2 py-0.5 font-mono text-[11px] tabular-nums text-subtle">
                00:00 → 00:42
              </span>
            </div>
            <ol className="mt-2.5 space-y-1">
              {TRANSCRIPT_LINES.map((l) => {
                const isSelected = l.clipIdx === activeIdx;
                const isClipLine = l.clipIdx !== null;
                return (
                  <li key={l.t}>
                    <button
                      type="button"
                      disabled={!isClipLine}
                      onClick={() => isClipLine && selectClip(l.clipIdx!)}
                      className={clsx(
                        "flex w-full gap-2.5 rounded-lg border-l-2 py-1.5 pl-2.5 pr-2 text-left text-[13px] leading-snug transition-all",
                        isSelected
                          ? "border-accent bg-accent-soft font-medium text-fg"
                          : isClipLine
                            ? "border-gold/40 bg-gold-soft/30 text-fg/85 hover:border-accent hover:bg-accent-soft/45"
                            : "cursor-default border-transparent text-muted",
                      )}
                    >
                      <span className="mt-0.5 shrink-0 font-mono text-xs tabular-nums text-subtle">{l.t}</span>
                      <span>{l.text}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        {/* Right: 3 Viral 9:16 Shorts */}
        <div className="grid grid-cols-3 items-start gap-3 sm:gap-4">
          {CLIPS.map((c, idx) => {
            const isActive = idx === activeIdx;
            const clipProgress = isActive ? progress : 0.25;
            const words = isActive ? currentPhrase : c.phrases[0].split(" ");
            const hotIdx = isActive ? activeWordIdx : 1;

            return (
              <button
                key={c.id}
                type="button"
                onClick={() => selectClip(idx)}
                className={clsx(
                  "min-w-0 text-left transition-all duration-200 focus-visible:outline-none",
                  isActive ? "scale-[1.015]" : "opacity-80 hover:opacity-100",
                )}
              >
                <div
                  className={clsx(
                    "relative aspect-[9/16] overflow-hidden rounded-xl border bg-[#120e0f] transition-all",
                    isActive ? "border-gold ring-2 ring-gold/30 shadow-lg" : "border-black/15 dark:border-white/15",
                  )}
                >
                  <video
                    ref={(el) => {
                      clipVideoRefs.current[idx] = el;
                    }}
                    src={c.src}
                    muted
                    loop
                    playsInline
                    autoPlay={isActive}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute left-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white">
                    {c.score}
                  </span>
                  <p className="absolute inset-x-2 top-[16%] text-center text-[10px] font-extrabold uppercase leading-tight text-white sm:text-[11px]">
                    {c.hook}
                  </p>
                  <p
                    className="absolute inset-x-2 top-[67%] text-center text-[10.5px] font-extrabold uppercase leading-tight text-white sm:text-[12.5px]"
                    style={{ textShadow: "0 1px 2px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.75)" }}
                  >
                    {words.map((w, wi) => (
                      <span key={wi} style={wi === hotIdx ? { color: "#E8C988" } : undefined}>
                        {wi > 0 && " "}
                        {w}
                      </span>
                    ))}
                  </p>
                  <span className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                    <span
                      className={clsx("block h-full", isActive ? "bg-gold" : "bg-white/75")}
                      style={{ width: `${Math.round(clipProgress * 100)}%` }}
                    />
                  </span>
                </div>
                <p className="mt-2 font-mono text-[11px] tabular-nums text-subtle">{c.range}</p>
                <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug sm:text-sm">{c.title}</p>
                <dl className="mt-2 grid grid-cols-4 gap-1 rounded-lg border border-line bg-bg p-1.5 text-center text-[10px] text-subtle sm:text-[11px]">
                  {["Hook", "Flow", "Value", "Share"].map((k, j) => (
                    <div key={k}>
                      <dt className="truncate">{k}</dt>
                      <dd className="font-mono font-medium tabular-nums text-fg">{c.scores[j]}</dd>
                    </div>
                  ))}
                </dl>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
