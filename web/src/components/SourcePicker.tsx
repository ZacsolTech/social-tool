"use client";

/** The first step of the upload tools: upload a video (drop or pick) or paste a link (resolved by the downloader). */

import clsx from "clsx";
import { ArrowRight, CloudUpload, Link2, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import { ApiError, resolveUrl, type Resolved } from "@/lib/api";
import { extractUrl } from "@/lib/platforms";
import type { LinkHandoff } from "@/lib/reframe";

export function SourcePicker({
  allowLinks,
  maxUploadMb,
  dropTitle,
  initialTab = "upload",
  hideNote = false,
  onFile,
  onLink,
}: {
  allowLinks: boolean;
  maxUploadMb: number;
  dropTitle: string;
  initialTab?: "upload" | "link";
  /** The tool shows its own "only use videos you own" line under the picker. */
  hideNote?: boolean;
  onFile: (f: File) => void;
  onLink: (l: LinkHandoff) => void;
}) {
  const [tab, setTab] = useState<"upload" | "link">(allowLinks ? initialTab : "upload");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      {allowLinks && (
        <div role="tablist" className="mb-4 flex gap-1 rounded-xl border border-line bg-raised/70 p-1">
          {(
            [
              ["upload", "Upload a video", CloudUpload],
              ["link", "Paste a link", Link2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={clsx("flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors", tab === id ? "bg-elev text-fg shadow-xs" : "text-muted hover:text-fg")}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      )}
      {tab === "upload" ? (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) onFile(f);
          }}
          className={clsx(
            "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed bg-bg/50 px-6 py-14 text-center transition-colors",
            over ? "border-accent bg-accent-soft/60" : "border-line-strong hover:border-accent/60 hover:bg-bg",
          )}
        >
          <span className="grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent-ink">
            <CloudUpload className="size-7" />
          </span>
          <span className="text-lg font-medium">{dropTitle}</span>
          <span className="text-sm text-muted">
            or <span className="font-medium text-accent-ink underline underline-offset-2">choose a file</span> · MP4, MOV, WebM, MKV · up to {maxUploadMb} MB
          </span>
          <input
            ref={input}
            type="file"
            accept="video/*,.mkv,.mov,.m4v"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </label>
      ) : (
        <LinkInput onLink={onLink} hideNote={hideNote} />
      )}
    </div>
  );
}

function LinkInput({ onLink, hideNote }: { onLink: (l: LinkHandoff) => void; hideNote: boolean }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [choices, setChoices] = useState<Resolved | null>(null);

  const pick = (r: Resolved, index: number) => {
    const it = r.items[index];
    onLink({ token: r.token, index, title: it.title || r.title, thumbnail: it.thumbnail, duration: it.duration, width: it.width, height: it.height });
  };

  async function go(e: React.FormEvent) {
    e.preventDefault();
    const url = extractUrl(value) ?? value.trim();
    if (!url) return;
    setBusy(true);
    setErr(null);
    setChoices(null);
    try {
      const r = await resolveUrl(url);
      const usable = r.items.filter((it) => !it.error && it.options.some((o) => o.kind === "video"));
      if (!usable.length) throw new ApiError(r.items[0]?.error ?? "This post has no video we can use.");
      if (usable.length === 1) pick(r, usable[0].index);
      else setChoices(r);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Couldn't read this link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={go} className="flex gap-2 rounded-xl border border-line-strong bg-bg p-1.5 transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/15">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Paste a YouTube, TikTok, Instagram, Facebook or X link"
          inputMode="url"
          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-subtle"
        />
        <button type="submit" disabled={busy || !value.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-50">
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />} Use
        </button>
      </form>
      {err && <p className="text-sm text-danger">{err}</p>}
      {choices && (
        <div>
          <p className="mb-2 text-sm text-muted">This post has several videos. Pick one:</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {choices.items
              .filter((it) => !it.error)
              .map((it) => (
                <button key={it.index} type="button" onClick={() => pick(choices, it.index)} className="relative h-24 w-16 shrink-0 overflow-hidden rounded-lg border-2 border-transparent bg-line hover:border-accent">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {it.thumbnail && <img src={it.thumbnail} alt="" className="size-full object-cover" />}
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[11px] text-white">{it.index + 1}</span>
                </button>
              ))}
          </div>
        </div>
      )}
      {!hideNote && <p className="text-xs text-subtle">Only use videos you own or have permission to repost.</p>}
    </div>
  );
}
