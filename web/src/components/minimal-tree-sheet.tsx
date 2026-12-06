import { useParams } from "react-router";

import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { BottomSheet } from "@/components/ui/sheet";
import { useNav } from "@/hooks/use-nav";
import { paneScope } from "@/lib/hosts";
import { minimalPaneLabel, minimalPaneSignal, type MinimalPaneSignal } from "@/lib/minimal-deck";
import { panePath } from "@/lib/nav";
import { useRootData } from "@/lib/route-data";
import { useScope } from "@/lib/session";
import type { AgentView } from "@/lib/types";
import { cn } from "@/lib/utils";

function SignalDot({ signal }: { readonly signal: MinimalPaneSignal }) {
  if (signal === "blocked") {
    return (
      <span
        aria-label="needs attention"
        className="inline-block size-2 shrink-0 rounded-full bg-[#c1121f]"
      />
    );
  }
  if (signal === "new") {
    return (
      <span
        aria-label="new response"
        className="inline-block size-2 shrink-0 rounded-full bg-[#de9435]"
      />
    );
  }
  if (signal === "working") {
    return (
      <span
        aria-label="working"
        className="inline-block size-2 shrink-0 rounded-full bg-[#5e7e96] animate-pulse motion-reduce:animate-none"
      />
    );
  }
  return (
    <span
      aria-label="idle"
      className="inline-block size-2 shrink-0 rounded-full border border-muted-foreground/50"
    />
  );
}

/**
 * Simple Workspace -> Pane tree sheet.
 * Exposes Herdr pane labels directly; tapping any pane jumps straight to its zoomed view.
 */
export function MinimalTreeSheet() {
  const { tree, treeOpen, setTreeOpen, refreshDeck } = useMinimalDeck();
  const { paneId: activePaneId } = useParams();
  const root = useRootData();
  const scope = useScope();
  const nav = useNav();

  const selectPane = (pane: AgentView) => {
    setTreeOpen(false);
    refreshDeck();
    const targetScope = paneScope(scope, pane, root.servers, root.sessions);
    nav.side(panePath(pane.paneId, targetScope));
  };

  return (
    <BottomSheet
      open={treeOpen}
      onClose={() => setTreeOpen(false)}
      title="Workspaces"
    >
      {tree.length === 0 ? (
        <p className="py-6 text-center font-mono text-xs text-muted-foreground">
          No open panes
        </p>
      ) : (
        <div className="flex flex-col gap-4 pb-2" data-slot="minimal-tree">
          {tree.map((ws) => (
            <section key={ws.id} className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-border/60 pb-1 font-mono text-[11px] tracking-wide text-muted-foreground uppercase">
                <SignalDot signal={ws.topSignal} />
                <span className="truncate">{ws.label}</span>
              </div>
              <ul className="mt-1 flex flex-col border-l border-border/70 pl-2">
                {ws.panes.map((pane) => {
                  const active = activePaneId === pane.paneId;
                  const signal = minimalPaneSignal(pane);
                  const label = minimalPaneLabel(pane);
                  return (
                    <li key={`${pane.host ?? ""}:${pane.paneId}`}>
                      <button
                        type="button"
                        onClick={() => selectPane(pane)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 w-full items-center gap-2.5 rounded-sm border border-transparent px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          active
                            ? "border-[#295473]/50 bg-[#295473]/10 text-foreground dark:border-[#5e7e96]/50 dark:bg-[#5e7e96]/15"
                            : "text-foreground/90 hover:bg-accent/60 active:bg-accent",
                        )}
                      >
                        <SignalDot signal={signal} />
                        <span className="min-w-0 flex-1 truncate font-mono text-[13px]">
                          {label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </BottomSheet>
  );
}
