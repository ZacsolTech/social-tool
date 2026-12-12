import clsx from "clsx";
import { Captions, Crop, Download, Scissors, Shrink } from "lucide-react";
import type { CatalogTool, ToolId } from "@/lib/catalog";

export const TOOL_ICONS: Record<ToolId, React.ComponentType<{ className?: string }>> = {
  download: Download,
  clips: Scissors,
  captions: Captions,
  reframe: Crop,
  compress: Shrink,
};

/** The tool's icon on a small tile; only the main tool's tile carries the accent. */
export function ToolTile({ tool, size = "md" }: { tool: CatalogTool; size?: "sm" | "md" | "lg" }) {
  const Icon = TOOL_ICONS[tool.id];
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center",
        tool.featured ? "bg-accent-soft text-accent-ink" : "bg-raised text-muted",
        size === "sm" && "size-8 rounded-lg",
        size === "md" && "size-10 rounded-xl",
        size === "lg" && "size-12 rounded-2xl",
      )}
    >
      <Icon className={size === "lg" ? "size-6" : size === "md" ? "size-5" : "size-4"} />
    </span>
  );
}
