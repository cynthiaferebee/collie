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
}

/**
 * Floating edge pill shown ONLY during an active horizontal swipe gesture.
 * Zero layout impact, pointer-events-none.
 */
export function MinimalSwipeCue({
  preview,
  prevLabel,
  prevSignal = "idle",
  nextLabel,
  nextSignal = "idle",
}: MinimalSwipeCueProps) {
  if (!preview) return null;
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

/**
 * Brief ephemeral arrival indicator shown for ~1.2s after swiping onto a pane,
 * keeping the resting viewport 100% free of extra labels.
 */
export function MinimalArrivalPill({
  label,
  signal,
  visible,
}: {
  readonly label: string;
  readonly signal: MinimalPaneSignal;
  readonly visible: boolean;
}) {
  if (!visible) return null;
  return (
    <div
      aria-live="polite"
      data-slot="minimal-arrival-pill"
      className="pointer-events-none fixed top-14 left-1/2 z-30 -translate-x-1/2 animate-in fade-in duration-150"
    >
      <div className="flex items-center gap-2 rounded-sm border border-border bg-card/92 px-3 py-1 font-mono text-xs text-foreground shadow-sm backdrop-blur-sm">
        <span className={cn("inline-block size-1.5 shrink-0 rounded-full", dotClass(signal))} />
        <span className="max-w-56 truncate">{label}</span>
      </div>
    </div>
  );
}
