import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useParams, useRevalidator } from "react-router";

import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { BottomSheet } from "@/components/ui/sheet";
import { useNav } from "@/hooks/use-nav";
import { startLaunch, type BranchableWhat } from "@/lib/api";
import { paneScope } from "@/lib/hosts";
import { useLaunchers } from "@/lib/launchers";
import { minimalPaneLabel, minimalPaneSignal, type MinimalPaneSignal } from "@/lib/minimal-deck";
import { panePath } from "@/lib/nav";
import { stampTopology } from "@/lib/poll-intent";
import { useRootData } from "@/lib/route-data";
import { useScope } from "@/lib/session";
import { isReadOnly, type AgentView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { mintRequestId } from "@/lib/worktree-name";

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
  const revalidator = useRevalidator();
  const launchers = useLaunchers(scope, treeOpen);
  const [addingWs, setAddingWs] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const readOnly = isReadOnly(root.device);

  const quickLaunchChoices = useMemo(() => {
    const out: { key: string; label: string; what: BranchableWhat }[] = [];
    const seen = new Set<string>();
    const add = (key: string, label: string, what: BranchableWhat) => {
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ key, label, what });
    };
    if (launchers.items && launchers.items.length > 0) {
      for (const item of launchers.items) {
        if ("available" in item && item.available === false) continue;
        if ("harness" in item.start) {
          add(item.key, item.label, { kind: "harness", id: item.start.harness });
        } else if ("command" in item.start) {
          add(item.key, item.label, { kind: "row", command: item.start.command });
        } else if ("shell" in item.start) {
          add("shell", item.label || "Shell", { kind: "shell" });
        }
      }
    } else {
      for (const h of launchers.harnesses ?? []) {
        if (!h.found) continue;
        add(`harness:${h.id}`, h.label, { kind: "harness", id: h.id });
      }
    }
    if (!seen.has("shell")) add("shell", "Shell", { kind: "shell" });
    return out;
  }, [launchers.items, launchers.harnesses]);

  const selectPane = (pane: AgentView) => {
    setTreeOpen(false);
    setAddingWs(null);
    setLaunchError(null);
    refreshDeck();
    const targetScope = paneScope(scope, pane, root.servers, root.sessions);
    nav.side(panePath(pane.paneId, targetScope));
  };

  const launchInWorkspace = async (anchorPane: AgentView, choice: { key: string; what: BranchableWhat }) => {
    if (busyKey || readOnly) return;
    setBusyKey(choice.key);
    setLaunchError(null);
    try {
      const targetScope = paneScope(scope, anchorPane, root.servers, root.sessions);
      const res = await startLaunch(
        choice.what,
        { besidePaneId: anchorPane.paneId, requestId: mintRequestId() },
        targetScope,
      );
      if (!res.ok) {
        setLaunchError(res.error || "Could not create pane");
        return;
      }
      stampTopology();
      refreshDeck();
      revalidator.revalidate();
      setAddingWs(null);
      setTreeOpen(false);
      nav.side(panePath(res.pane.paneId, targetScope));
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Could not create pane");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <BottomSheet
      open={treeOpen}
      onClose={() => {
        setTreeOpen(false);
        setAddingWs(null);
        setLaunchError(null);
      }}
      title="Workspaces"
    >
      {launchError && (
        <div
          role="alert"
          className="mb-3 rounded-sm border border-[#c1121f]/40 bg-[#c1121f]/10 px-3 py-2 font-mono text-xs text-[#c1121f]"
        >
          {launchError}
        </div>
      )}
      {tree.length === 0 ? (
        <p className="py-6 text-center font-mono text-xs text-muted-foreground">
          No open panes
        </p>
      ) : (
        <div className="flex flex-col gap-4 pb-2" data-slot="minimal-tree">
          {tree.map((ws) => {
            const anchorPane = ws.panes[0];
            const showAdd = addingWs === ws.id && anchorPane !== undefined;
            return (
              <section key={ws.id} className="flex flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1 font-mono text-[11px] tracking-wide text-muted-foreground uppercase">
                  <div className="flex min-w-0 items-center gap-2">
                    <SignalDot signal={ws.topSignal} />
                    <span className="truncate">{ws.label}</span>
                  </div>
                  {!readOnly && anchorPane && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingWs((cur) => (cur === ws.id ? null : ws.id));
                        setLaunchError(null);
                      }}
                      aria-label={`New pane in ${ws.label}`}
                      title={`New pane in ${ws.label}`}
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors",
                        showAdd
                          ? "bg-[#295473]/15 text-[#295473] dark:bg-[#5e7e96]/20 dark:text-[#5e7e96]"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  )}
                </div>
                {showAdd && anchorPane && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 border-l border-[#295473]/50 py-1 pl-2.5 dark:border-[#5e7e96]/50">
                    {quickLaunchChoices.map((choice) => (
                      <button
                        key={choice.key}
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void launchInWorkspace(anchorPane, choice)}
                        className="min-h-8 rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:border-[#295473] active:bg-accent disabled:opacity-40 dark:hover:border-[#5e7e96]"
                      >
                        {busyKey === choice.key ? "Starting…" : `+ ${choice.label}`}
                      </button>
                    ))}
                  </div>
                )}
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
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
}
