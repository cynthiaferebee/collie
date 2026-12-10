import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  MessageSquare,
  Pencil,
  Plus,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRevalidator } from "react-router";

import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { USAGE_HOT_AT } from "@/components/model-tag";
import { BottomSheet } from "@/components/ui/sheet";
import { useNav } from "@/hooks/use-nav";
import { knownWindowName } from "@/lib/accounts";
import {
  abortPane,
  clearPane,
  closePane,
  renamePane,
  startLaunch,
  type BranchableWhat,
} from "@/lib/api";
import { useLaunchers } from "@/lib/launchers";
import { minimalPaneLabel } from "@/lib/minimal-deck";
import { setMinimalPaneViewMode, useMinimalPaneViewMode } from "@/lib/minimal-mode";
import { homePath, newPath, panePath } from "@/lib/nav";
import { stampTopology } from "@/lib/poll-intent";
import type { Scope } from "@/lib/scope";
import { formatTokens } from "@/lib/token-count";
import type { AgentView, PaneUsage, UsageLimit } from "@/lib/types";
import { cn } from "@/lib/utils";
import { mintRequestId } from "@/lib/worktree-name";

export type MinimalPaneControlsMode = "menu" | "new" | "close";

export interface MinimalPaneControlsSheetProps {
  readonly open: boolean;
  readonly initialMode: MinimalPaneControlsMode;
  readonly onClose: () => void;
  readonly paneId: string;
  readonly agent: AgentView | undefined;
  readonly scope: Scope | undefined;
  readonly disabled: boolean;
  /** Called right after the pane is closed so the parent can move to a neighbor or TSK. */
  readonly onClosed: () => void;
}

interface LaunchChoice {
  readonly key: string;
  readonly label: string;
  readonly what: BranchableWhat;
}

const SCOPED_WEEK_PREFIX = "7d:";
const LIMIT_LABEL_MAX = 12;

function isReading(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}

function wholePercent(used: number): number {
  return Math.min(100, Math.max(0, Math.round(used)));
}

function formatLimitLabel(limit: UsageLimit): string {
  if (limit.window === "5h") return "5h";
  if (limit.window === "7d") return "7d";
  if (limit.window.startsWith(SCOPED_WEEK_PREFIX)) {
    const scopeName = limit.label ?? limit.window.slice(SCOPED_WEEK_PREFIX.length);
    const trimmed =
      scopeName.length > LIMIT_LABEL_MAX
        ? `${scopeName.slice(0, LIMIT_LABEL_MAX - 1)}\u2026`
        : scopeName;
    return `7d ${trimmed}`;
  }
  const raw = limit.label ?? knownWindowName(limit.window) ?? limit.window;
  return raw.length > LIMIT_LABEL_MAX ? `${raw.slice(0, LIMIT_LABEL_MAX - 1)}\u2026` : raw;
}

/**
 * Read-only context and subscription-limit telemetry strip for the `⋯` sheet.
 * Styled open and borderless (hairline divider only) so it reads as status rather than an action.
 * Intentionally omits session cost.
 */
export function MinimalPaneUsageStrip({ usage }: { readonly usage: PaneUsage | undefined }) {
  const contextPct = isReading(usage?.context) ? wholePercent(usage.context) : null;
  const contextTokens =
    usage?.contextTokens !== undefined ? formatTokens(usage.contextTokens) : null;
  const limits = (usage?.limits ?? [])
    .filter((limit) => isReading(limit.used) && limit.window !== "")
    .map((limit) => {
      const percent = wholePercent(limit.used);
      return {
        id: limit.window,
        label: formatLimitLabel(limit),
        percent,
        hot: percent >= USAGE_HOT_AT,
      };
    });

  if (contextPct === null && contextTokens === null && limits.length === 0) return null;

  const contextHot = contextPct !== null && contextPct >= USAGE_HOT_AT;

  return (
    <div
      data-slot="minimal-pane-usage"
      className="mb-1.5 flex flex-col gap-1.5 px-0.5 pb-1"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-mono">
        {(contextPct !== null || contextTokens !== null) && (
          <div data-slot="minimal-usage-context" className="flex items-baseline gap-1.5">
            <span className="text-[11px] text-muted-foreground">Context</span>
            {contextPct !== null ? (
              <>
                <span
                  data-hot={contextHot || undefined}
                  className={cn(
                    "text-[13px] font-medium tabular-nums",
                    contextHot ? "text-status-blocked" : "text-foreground",
                  )}
                >
                  {contextPct}%
                </span>
                {contextTokens !== null && (
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {contextTokens}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[13px] font-medium tabular-nums text-foreground">
                {contextTokens}
              </span>
            )}
          </div>
        )}

        {limits.length > 0 && (
          <div
            data-slot="minimal-usage-limits"
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11px] tabular-nums"
          >
            {limits.map((limit) => (
              <span
                key={limit.id}
                data-limit={limit.id}
                data-hot={limit.hot || undefined}
                className="inline-flex items-baseline gap-1"
              >
                <span className="text-muted-foreground">{limit.label}</span>
                <span
                  className={cn(limit.hot ? "font-medium text-status-blocked" : "text-foreground")}
                >
                  {limit.percent}%
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      {contextPct !== null && (
        <div
          aria-hidden="true"
          data-slot="minimal-usage-bar"
          className="h-[2px] w-full overflow-hidden rounded-full bg-border/80"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-200",
              contextHot ? "bg-status-blocked" : "bg-[#295473] dark:bg-[#5e7e96]",
            )}
            style={{ width: `${contextPct}%` }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Compact critical-commands sheet for a zoomed pane:
 * - Read-only context and subscription-limit strip (for non-shell panes when reported)
 * - New pane in the current pane's workspace (installed agents + Shell + link to full /new)
 * - Stop (interrupt), Clear input, Rename, Chat/Terminal view toggle
 * - Close pane with two-tap confirm (pre-armed when opened via two-finger swipe down)
 */
export function MinimalPaneControlsSheet({
  open,
  initialMode,
  onClose,
  paneId,
  agent,
  scope,
  disabled,
  onClosed,
}: MinimalPaneControlsSheetProps) {
  const nav = useNav();
  const revalidator = useRevalidator();
  const { refreshDeck } = useMinimalDeck();
  const viewMode = useMinimalPaneViewMode();
  const launchers = useLaunchers(scope, open);

  const [view, setView] = useState<"menu" | "new" | "rename">("menu");
  const [armClose, setArmClose] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setView(initialMode === "new" ? "new" : "menu");
    setArmClose(initialMode === "close");
    setBusy(null);
    setError(null);
    setRenameDraft(agent?.paneLabel ?? "");
  }, [open, initialMode, paneId, agent?.paneLabel]);

  useEffect(() => {
    if (open && view === "rename") {
      requestAnimationFrame(() => renameInputRef.current?.focus());
    }
  }, [open, view]);

  const workspaceLabel = agent?.workspaceLabel?.trim() || agent?.workspaceId || "this workspace";
  const paneTitle = agent ? minimalPaneLabel(agent) : paneId;
  const isShell = agent?.kind === "shell";

  const launchChoices = useMemo<LaunchChoice[]>(() => {
    const out: LaunchChoice[] = [];
    const seen = new Set<string>();
    const add = (choice: LaunchChoice) => {
      if (seen.has(choice.key)) return;
      seen.add(choice.key);
      out.push(choice);
    };

    if (launchers.items && launchers.items.length > 0) {
      for (const item of launchers.items) {
        if ("available" in item && item.available === false) continue;
        if ("harness" in item.start) {
          add({ key: item.key, label: item.label, what: { kind: "harness", id: item.start.harness } });
        } else if ("command" in item.start) {
          add({ key: item.key, label: item.label, what: { kind: "row", command: item.start.command } });
        } else if ("shell" in item.start) {
          add({ key: "shell", label: item.label || "Shell", what: { kind: "shell" } });
        }
      }
    } else {
      for (const h of launchers.harnesses ?? []) {
        if (!h.found) continue;
        add({ key: `harness:${h.id}`, label: h.label, what: { kind: "harness", id: h.id } });
      }
      for (const row of launchers.launchers) {
        add({ key: `row:${row.command}`, label: row.label, what: { kind: "row", command: row.command } });
      }
    }

    if (!seen.has("shell")) {
      add({ key: "shell", label: "Shell", what: { kind: "shell" } });
    }
    return out;
  }, [launchers.items, launchers.harnesses, launchers.launchers]);

  const handleLaunch = async (choice: LaunchChoice) => {
    if (busy || disabled) return;
    setBusy(choice.key);
    setError(null);
    try {
      const res = await startLaunch(
        choice.what,
        { besidePaneId: paneId, requestId: mintRequestId() },
        scope,
      );
      if (!res.ok) {
        setError(res.error || "Could not create pane");
        return;
      }
      stampTopology();
      refreshDeck();
      revalidator.revalidate();
      onClose();
      nav.side(panePath(res.pane.paneId, scope));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create pane");
    } finally {
      setBusy(null);
    }
  };

  const handleClosePane = async () => {
    if (busy || disabled) return;
    if (!armClose) {
      setArmClose(true);
      setError(null);
      return;
    }
    setBusy("close");
    setError(null);
    try {
      const res = await closePane(paneId, scope);
      if (!res.ok) {
        setError(res.error || "Could not close pane");
        return;
      }
      stampTopology();
      refreshDeck();
      revalidator.revalidate();
      onClose();
      onClosed();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close pane");
    } finally {
      setBusy(null);
    }
  };

  const handleStop = async () => {
    if (busy || disabled) return;
    setBusy("stop");
    setError(null);
    try {
      const res = await abortPane(paneId, { requestId: mintRequestId() }, scope);
      if (res.outcome === "refused") {
        setError(res.reason ?? "Could not stop pane");
        return;
      }
      revalidator.revalidate();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop pane");
    } finally {
      setBusy(null);
    }
  };

  const handleClear = async () => {
    if (busy || disabled) return;
    setBusy("clear");
    setError(null);
    try {
      const res = await clearPane(paneId, { requestId: mintRequestId() }, scope);
      if (res.outcome === "refused") {
        setError(res.reason ?? "Could not clear input");
        return;
      }
      revalidator.revalidate();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear input");
    } finally {
      setBusy(null);
    }
  };

  const handleRenameSubmit = async () => {
    if (busy || disabled) return;
    setBusy("rename");
    setError(null);
    try {
      const res = await renamePane(paneId, renameDraft.trim(), scope);
      if (!res.ok) {
        setError(res.error || "Could not rename pane");
        return;
      }
      stampTopology();
      revalidator.revalidate();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename pane");
    } finally {
      setBusy(null);
    }
  };

  const openFullNewPage = () => {
    onClose();
    nav.down(newPath({ beside: paneId, session: scope?.session, machine: scope?.host }));
  };

  const title =
    view === "new"
      ? `New pane · ${workspaceLabel}`
      : view === "rename"
        ? "Rename pane"
        : paneTitle;

  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-1.5 pb-2" data-slot="minimal-pane-controls">
        {error && (
          <div
            role="alert"
            className="mb-1 rounded-sm border border-[#c1121f]/40 bg-[#c1121f]/10 px-3 py-2 font-mono text-xs text-[#c1121f]"
          >
            {error}
          </div>
        )}

        {view === "new" && (
          <>
            {initialMode !== "new" && (
              <button
                type="button"
                onClick={() => {
                  setView("menu");
                  setError(null);
                }}
                className="mb-1 flex min-h-9 items-center gap-1 self-start rounded-sm px-1 font-mono text-xs text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="size-3.5" />
                <span>Back</span>
              </button>
            )}
            <div className="flex flex-col gap-1" data-slot="minimal-new-pane-list">
              {launchChoices.map((choice) => (
                <button
                  key={choice.key}
                  type="button"
                  disabled={disabled || busy !== null}
                  onClick={() => void handleLaunch(choice)}
                  className="flex min-h-11 w-full items-center justify-between rounded-sm border border-border bg-card px-3 py-2 text-left font-mono text-[13px] text-foreground transition-colors hover:border-[#295473] active:bg-accent disabled:opacity-40 dark:hover:border-[#5e7e96]"
                >
                  <span className="truncate">{choice.label}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {busy === choice.key ? "Starting…" : "Start"}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={disabled || busy !== null}
              onClick={openFullNewPage}
              className="mt-1 flex min-h-10 w-full items-center justify-between rounded-sm px-3 py-2 text-left font-mono text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <span>Custom folder or worktree…</span>
              <ChevronRight className="size-3.5" />
            </button>
          </>
        )}

        {view === "rename" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRenameSubmit();
            }}
            className="flex flex-col gap-2.5"
          >
            <input
              ref={renameInputRef}
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="Pane label (blank clears)"
              className="min-h-11 w-full rounded-sm border border-border bg-card px-3 py-2 text-[16px] text-foreground placeholder:text-muted-foreground focus:border-[#295473] focus:outline-none dark:focus:border-[#5e7e96]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setView("menu");
                  setError(null);
                }}
                className="flex min-h-11 flex-1 items-center justify-center rounded-sm border border-border bg-card font-mono text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={disabled || busy !== null}
                className="flex min-h-11 flex-1 items-center justify-center rounded-sm bg-[#295473] font-mono text-xs text-[#fcfcfc] hover:opacity-90 disabled:opacity-40 dark:bg-[#5e7e96] dark:text-[#19191a]"
              >
                {busy === "rename" ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        )}

        {view === "menu" && (
          <>
            {!isShell && initialMode !== "close" && (
              <MinimalPaneUsageStrip usage={agent?.usage} />
            )}

            {initialMode === "close" && (
              <button
                type="button"
                disabled={disabled || busy !== null}
                onClick={() => void handleClosePane()}
                data-slot="minimal-close-pane-btn"
                className="mb-1 flex min-h-12 w-full items-center justify-between rounded-sm border border-[#c1121f] bg-[#c1121f] px-3.5 py-2.5 text-left font-mono text-[13px] text-[#fcfcfc] transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-40"
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="size-4 shrink-0" />
                  <span>{busy === "close" ? "Closing…" : "Tap again to close pane"}</span>
                </span>
                <span className="truncate pl-2 text-[11px] opacity-85">{paneTitle}</span>
              </button>
            )}

            <button
              type="button"
              disabled={disabled || busy !== null}
              onClick={() => {
                setView("new");
                setError(null);
              }}
              data-slot="minimal-new-pane-btn"
              className="flex min-h-11 w-full items-center justify-between rounded-sm border border-border bg-card px-3 py-2 text-left font-mono text-[13px] text-foreground transition-colors hover:border-[#295473] active:bg-accent disabled:opacity-40 dark:hover:border-[#5e7e96]"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Plus className="size-4 shrink-0 text-[#295473] dark:text-[#5e7e96]" />
                <span className="truncate">New pane</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 pl-2 text-[11px] text-muted-foreground">
                <span className="max-w-32 truncate">{workspaceLabel}</span>
                <ChevronRight className="size-3.5" />
              </span>
            </button>

            {!isShell && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={disabled || busy !== null}
                  onClick={() => void handleStop()}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-sm border border-border bg-card px-3 py-2 font-mono text-xs text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                >
                  <Square className="size-3.5" />
                  <span>{busy === "stop" ? "Stopping…" : "Stop"}</span>
                </button>
                <button
                  type="button"
                  disabled={disabled || busy !== null}
                  onClick={() => void handleClear()}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-sm border border-border bg-card px-3 py-2 font-mono text-xs text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                >
                  <Eraser className="size-3.5" />
                  <span>{busy === "clear" ? "Clearing…" : "Clear input"}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={disabled || busy !== null}
              onClick={() => {
                setView("rename");
                setError(null);
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-sm border border-border bg-card px-3 py-2 text-left font-mono text-[13px] text-foreground transition-colors hover:bg-accent disabled:opacity-40"
            >
              <Pencil className="size-4 shrink-0 text-muted-foreground" />
              <span>Rename pane</span>
            </button>

            {!isShell && (
              <button
                type="button"
                onClick={() => {
                  setMinimalPaneViewMode(viewMode === "chat" ? "screen" : "chat");
                  onClose();
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-sm border border-border bg-card px-3 py-2 text-left font-mono text-[13px] text-foreground transition-colors hover:bg-accent"
              >
                <span className="flex items-center gap-2.5">
                  {viewMode === "chat" ? (
                    <Terminal className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span>{viewMode === "chat" ? "Terminal view" : "Chat view"}</span>
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {viewMode === "chat" ? "Now: Chat" : "Now: Terminal"}
                </span>
              </button>
            )}

            {initialMode !== "close" && (
              <button
                type="button"
                disabled={disabled || busy !== null}
                onClick={() => void handleClosePane()}
                data-slot="minimal-close-pane-btn"
                className={cn(
                  "mt-1 flex min-h-11 w-full items-center gap-2.5 rounded-sm border px-3 py-2 text-left font-mono text-[13px] transition-colors disabled:opacity-40",
                  armClose
                    ? "border-[#c1121f] bg-[#c1121f] text-[#fcfcfc]"
                    : "border-[#c1121f]/40 bg-card text-[#c1121f] hover:bg-[#c1121f]/10",
                )}
              >
                <Trash2 className="size-4 shrink-0" />
                <span>
                  {busy === "close"
                    ? "Closing…"
                    : armClose
                      ? "Tap again to close pane"
                      : "Close pane"}
                </span>
              </button>
            )}

            <p className="pt-1 text-center font-mono text-[10px] text-muted-foreground">
              2-finger swipe ↑ new · ↓ close
            </p>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

export function closeDestinationPath(
  prevPane: AgentView | null,
  nextPane: AgentView | null,
  scope: Scope | undefined,
  resolveScope: (pane: AgentView) => Scope,
): string {
  const target = nextPane ?? prevPane;
  if (target) return panePath(target.paneId, resolveScope(target));
  return homePath(scope);
}
