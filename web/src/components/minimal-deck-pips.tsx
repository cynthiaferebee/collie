import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { minimalPaneSignal, type MinimalPaneSignal } from "@/lib/minimal-deck";
import { cn } from "@/lib/utils";

const MAX_VISIBLE_PANES = 15;

function panePipClass(signal: MinimalPaneSignal, active: boolean): string {
  if (active) {
    if (signal === "blocked") return "bg-[#c1121f] scale-125";
    if (signal === "new") return "bg-[#de9435] scale-125";
    return "bg-[#295473] dark:bg-[#5e7e96] scale-125";
  }
  if (signal === "blocked") return "bg-[#c1121f]/80";
  if (signal === "new") return "bg-[#de9435]/80";
  if (signal === "working") return "bg-[#5e7e96]/70";
  return "bg-border";
}

interface MinimalDeckPipsProps {
  /** Active paneId, or null when on the TSK home page. */
  readonly activePaneId: string | null;
}

/**
 * Compact 5px swipe-deck position track right above the bottom composer:
 * [TSK square] · [pane 1] · [pane 2] · ...
 * Pure visual orientation (aria-hidden, pointer-events-none).
 */
export function MinimalDeckPips({ activePaneId }: MinimalDeckPipsProps) {
  const { deck, tskNeedsCount } = useMinimalDeck();
  if (deck.length === 0) return null;

  const onTsk = activePaneId === null;
  const activeIdx = onTsk ? -1 : deck.findIndex((p) => p.paneId === activePaneId);

  // If the herd is huge (> 15 panes), window smoothly around the active pane so pips never wrap.
  let start = 0;
  let end = deck.length;
  if (deck.length > MAX_VISIBLE_PANES) {
    const center = activeIdx < 0 ? 0 : activeIdx;
    start = Math.max(0, Math.min(center - Math.floor(MAX_VISIBLE_PANES / 2), deck.length - MAX_VISIBLE_PANES));
    end = start + MAX_VISIBLE_PANES;
  }
  const visible = deck.slice(start, end);

  return (
    <div
      aria-hidden
      data-slot="minimal-deck-pips"
      className="pointer-events-none flex shrink-0 items-center justify-center gap-1.5 border-t border-border/40 bg-background py-1.5"
    >
      <span
        className={cn(
          "inline-block size-1.5 rounded-[1px] transition-transform",
          onTsk
            ? "scale-125 bg-[#295473] dark:bg-[#5e7e96]"
            : tskNeedsCount > 0
              ? "bg-[#c1121f]/75"
              : "bg-border",
        )}
      />
      {visible.map((pane) => {
        const active = pane.paneId === activePaneId;
        const signal = minimalPaneSignal(pane);
        return (
          <span
            key={`${pane.host ?? ""}:${pane.paneId}`}
            className={cn(
              "inline-block size-[5px] rounded-full transition-transform",
              panePipClass(signal, active),
            )}
          />
        );
      })}
    </div>
  );
}
