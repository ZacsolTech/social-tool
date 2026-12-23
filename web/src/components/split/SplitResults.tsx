"use client";

/** What a split made: progress while it works, then every part with a player, its download and a hand-over to
 * the compressor. Parts appear as soon as each one is ready. */

import clsx from "clsx";
import { Check, CircleAlert, Download, FileArchive, LoaderCircle, Pencil, RefreshCw, Shrink } from "lucide-react";
import { useRouter } from "next/navigation";
import { compressHref } from "@/lib/compress";
import { formatSize } from "@/lib/compressCore";
import { formatEta } from "@/lib/reframe";
import { ACTIVE, type SplitJob, type SplitPart } from "@/lib/split";
import { formatLength, formatTime } from "@/lib/splitCore";

export function SplitResults({ job, onEdit, onNew, onCancel }: { job: SplitJob; onEdit: () => void; onNew: () => void; onCancel: () => void }) {
  const working = ACTIVE.includes(job.state);
  const done = job.parts.filter((p) => p.state === "done");
  const joined = job.output === "join";
  const pct = Math.round(job.progress * 100);

  return (
    <div className="space-y-4">
      {working ? (
        <div className="space-y-3 rounded-2xl border border-line bg-bg p-4" aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-medium">
              <LoaderCircle className="size-5 animate-spin text-accent-ink" />
              {job.state === "queued" && job.queue_position ? `Waiting in line (#${job.queue_position})` : job.stage}
            </p>
            <span className="font-mono text-sm text-muted">{pct}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Splitting">
            <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out" style={{ width: `${Math.max(2, pct)}%` }} />
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>
              {job.mode === "fast" ? "Fast: copying the original, no quality lost." : "Precise: cutting on the exact frames."}{" "}
              {formatEta(job.eta)}
            </span>
            <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1 font-medium transition-colors hover:bg-line hover:text-fg">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl bg-ok/10 p-4 sm:flex-row sm:items-center">
          <p className="flex flex-1 items-center gap-2 text-sm font-medium">
            <Check className="size-4 shrink-0 text-ok" />
            {joined ? "Done: your video is ready" : `Done: ${done.length} video${done.length === 1 ? "" : "s"} ready`}
            {job.mode === "fast" ? <span className="font-normal text-muted">· lossless</span> : null}
          </p>
          {job.zip && (
            <a
              href={job.zip.url}
              download
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-accent-fg transition-colors hover:bg-accent-hover"
            >
              <FileArchive className="size-4" /> Download all ({job.zip.count}, {formatSize(job.zip.size)} ZIP)
            </a>
          )}
        </div>
      )}
      {job.note && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {job.note}
        </p>
      )}

      <ul className={clsx("grid gap-3", joined ? "" : "sm:grid-cols-2 lg:grid-cols-3")} data-testid="results">
        {job.parts.map((p) => (
          <PartCard key={`${job.version}-${p.index}`} job={job} part={p} big={joined} />
        ))}
      </ul>

      {!working && (
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium transition-colors hover:border-fg">
            <Pencil className="size-4" /> Change the cuts
          </button>
          <button type="button" onClick={onNew} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium transition-colors hover:border-fg">
            <RefreshCw className="size-4" /> Split another video
          </button>
        </div>
      )}
    </div>
  );
}

function PartCard({ job, part, big }: { job: SplitJob; part: SplitPart; big: boolean }) {
  const router = useRouter();
  const ready = part.state === "done" && part.url;
  const tall = (part.height ?? 0) > (part.width ?? 0);
  const label = part.name || (big ? job.title : `Part ${part.index}`);
  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-bg" data-testid="result-part">
      <div className={clsx("relative bg-black", big ? "mx-auto" : "")}>
        {ready ? (
          <video
            src={`${part.url}&inline=1`}
            poster={part.thumb ?? undefined}
            controls
            playsInline
            preload="none"
            className={clsx("mx-auto block w-full bg-black object-contain", big ? "max-h-[60vh]" : "aspect-video")}
            style={big && part.width && part.height ? { aspectRatio: `${part.width}/${part.height}`, maxWidth: tall ? "22rem" : undefined } : undefined}
          />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-white/70">
            {part.state === "error" ? (
              <span className="flex items-center gap-1.5 px-4 text-center text-red-300">
                <CircleAlert className="size-4 shrink-0" /> {part.error ?? "This part couldn't be cut."}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                {part.state === "working" && <LoaderCircle className="size-4 animate-spin" />}
                {part.state === "working" ? "Cutting…" : "Waiting…"}
              </span>
            )}
          </div>
        )}
        {!big && (
          <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
            {String(part.index).padStart(2, "0")}
          </span>
        )}
      </div>
      <div className="space-y-2 p-3">
        <div>
          <p className="truncate text-sm font-medium" title={part.file_name}>
            {label}
          </p>
          <p className="truncate text-xs text-muted">
            {formatLength(part.duration)}
            {!big && ` · ${formatTime(part.start)} – ${formatTime(part.end)}`}
            {part.size ? ` · ${formatSize(part.size)}` : ""}
            {part.width && part.height ? ` · ${part.width}×${part.height}` : ""}
          </p>
        </div>
        {ready && (
          <div className="flex gap-1.5">
            <a
              href={part.url!}
              download={part.file_name}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-fg px-3 py-2 text-sm font-medium text-bg transition-opacity hover:opacity-90"
            >
              <Download className="size-4" /> Download
            </a>
            <button
              type="button"
              title="Make this part smaller for WhatsApp, Discord or email"
              onClick={() =>
                router.push(compressHref({ kind: "split", job: job.id, part: part.index, title: part.name || part.file_name.replace(/\.mp4$/, ""), url: `${part.url}&inline=1` }))
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-3 py-2 text-sm font-medium transition-colors hover:border-fg"
            >
              <Shrink className="size-4" /> Compress
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
