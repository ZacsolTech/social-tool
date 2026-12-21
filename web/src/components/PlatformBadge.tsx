import type { Platform } from "@/lib/platforms";

const MARK: Record<string, string> = {
  youtube: "Yt",
  tiktok: "Tk",
  instagram: "Ig",
  facebook: "f",
  x: "X",
  reddit: "R",
  pinterest: "P",
  dailymotion: "D",
  twitch: "Tw",
};

/** A small neutral monogram that names the detected platform (we don't ship platform logos). */
export function PlatformBadge({ platform, size = 28 }: { platform: Pick<Platform, "id" | "name">; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-md border border-line bg-raised font-mono font-medium text-muted"
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.4) }}
    >
      {MARK[platform.id] ?? platform.name[0]}
    </span>
  );
}
