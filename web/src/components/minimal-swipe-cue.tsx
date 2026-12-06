import type { SwipePreview } from "@/hooks/use-simple-swipe";
import type { MinimalPaneSignal } from "@/lib/minimal-deck";
import { cn } from "@/lib/utils";

function dotClass(signal: MinimalPaneSignal | "tsk"): string {
  switch (signal) {
    case "blocked":
      return "bg-[#c1121f]";
    case "new":
      return "bg-[#de9435]";
    case "working":
      return "bg-[#5e7e96]";
    case "tsk":
      return "bg-[#295473] dark:bg-[#5e7e96]";
    default:
      return "border border-muted-foreground/60";
  }
}

interface MinimalSwipeCueProps {
  readonly preview: SwipePreview | null;
  readonly prevLabel: string | null;
  readonly prevSignal?: MinimalPaneSignal | "tsk";
  readonly nextLabel: string | null;
  readonly nextSignal?: MinimalPaneSignal | "tsk";
  readonly upLabel?: string | null;
  readonly downLabel?: string | null;
}

/**
 * Floating edge pill shown ONLY during an active swipe gesture.
 * Zero layout impact, pointer-events-none.
 */
export function MinimalSwipeCue({
  preview,
  prevLabel,
  prevSignal = "idle",
  nextLabel,
  nextSignal = "idle",
  upLabel = null,
  downLabel = null,
}: MinimalSwipeCueProps) {
  if (!preview) return null;

  if (preview.direction === "up" || preview.direction === "down") {
    const isUp = preview.direction === "up";
    const label = isUp ? upLabel : downLabel;
    if (!label) return null;
    return (
      <div
        aria-hidden
        data-slot="minimal-swipe-cue"
        className={cn(
          "pointer-events-none fixed left-1/2 top-14 z-40 flex -translate-x-1/2 items-center gap-2 rounded-sm border bg-card/95 px-3 py-1.5 font-mono text-xs shadow-sm backdrop-blur-sm transition-colors",
          preview.ready
            ? isUp
              ? "border-[#295473] text-foreground dark:border-[#5e7e96]"
              : "border-[#c1121f] text-[#c1121f]"
            : "border-border text-muted-foreground",
        )}
      >
        <span>{isUp ? "↑" : "↓"}</span>
        <span className="max-w-48 truncate">{label}</span>
      </div>
    );
  }

  const label = preview.direction === "prev" ? prevLabel : nextLabel;
  const signal = preview.direction === "prev" ? prevSignal : nextSignal;
  if (!label) return null;

  const isPrev = preview.direction === "prev";
  return (
    <div
      aria-hidden
      data-slot="minimal-swipe-cue"
      className={cn(
        "pointer-events-none fixed top-14 z-40 flex items-center gap-2 rounded-sm border bg-card/95 px-3 py-1.5 font-mono text-xs shadow-sm backdrop-blur-sm transition-colors",
        isPrev ? "left-3" : "right-3",
        preview.ready
          ? "border-[#295473] text-foreground dark:border-[#5e7e96]"
          : "border-border text-muted-foreground",
      )}
    >
      {isPrev && <span>←</span>}
      <span className={cn("inline-block size-1.5 shrink-0 rounded-full", dotClass(signal))} />
      <span className="max-w-44 truncate">{label}</span>
      {!isPrev && <span>→</span>}
    </div>
  );
}
