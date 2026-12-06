import { paneRowKey } from "./hosts";
import { activityAt } from "./pane-order";
import { paneName } from "./pane-name";
import { bucketOf, isUnseen, shownStatus } from "./triage";
import { realAgentPanes } from "./tricks/places";
import type { AgentStatus, AgentView, WorkspaceView } from "./types";

/**
 * Priority rank for swipe ordering (matches Herdr sidebar priority):
 * 0 = blocked (needs attention / question / error)
 * 1 = new response / done unseen (or Herdr status === "done")
 * 2 = working (actively running)
 * 3 = idle agent (most recently active first)
 * 4 = bare shell / unknown
 */
export function swipePriorityRank(pane: AgentView): number {
  if (pane.kind === "shell") return 4;
  const bucket = bucketOf(pane);
  if (bucket === "needs") return 0;
  if (bucket === "ready" || pane.status === "done") return 1;
  if (pane.status === "working") return 2;
  return 3;
}

/**
 * Visual status category for minimal dots in the tree and swipe preview.
 * Distinguishes blocked (red), new/done (amber/gold), working (accent blue), and idle (muted).
 */
export type MinimalPaneSignal = "blocked" | "new" | "working" | "idle";

export function minimalPaneSignal(pane: AgentView): MinimalPaneSignal {
  if (pane.kind === "shell") return "idle";
  const shown: AgentStatus = shownStatus(pane);
  if (shown === "blocked") return "blocked";
  if (isUnseen(pane) || pane.status === "done") return "new";
  if (pane.status === "working") return "working";
  return "idle";
}

/**
 * Order all live panes for horizontal swipe navigation:
 * blocked -> new response/done -> working -> idle (newest activity first) -> bare shells.
 */
export function buildSwipeDeck(
  agents: readonly AgentView[],
  shellPanes: readonly AgentView[],
): AgentView[] {
  const realAgents = realAgentPanes(agents);
  const all = [...realAgents, ...shellPanes];
  return all.toSorted((a, b) => {
    const rankDiff = swipePriorityRank(a) - swipePriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    const actDiff = activityAt(b) - activityAt(a);
    if (actDiff !== 0) return actDiff;
    if (a.workspaceNumber !== b.workspaceNumber) return a.workspaceNumber - b.workspaceNumber;
    return (a.tabPosition ?? 0) - (b.tabPosition ?? 0);
  });
}

/**
 * Freeze a deck's ordering by pane row keys while still pulling fresh AgentView objects
 * from the latest snapshot so statuses/labels stay live without shuffling under the thumb.
 */
export function applyFrozenDeckOrder(
  livePanes: readonly AgentView[],
  frozenKeys: readonly string[],
): AgentView[] {
  if (frozenKeys.length === 0) return [...livePanes];
  const byKey = new Map<string, AgentView>();
  for (const p of livePanes) byKey.set(paneRowKey(p), p);

  const ordered: AgentView[] = [];
  const placed = new Set<string>();
  for (const key of frozenKeys) {
    const pane = byKey.get(key);
    if (pane !== undefined) {
      ordered.push(pane);
      placed.add(key);
    }
  }
  for (const pane of livePanes) {
    const key = paneRowKey(pane);
    if (!placed.has(key)) ordered.push(pane);
  }
  return ordered;
}

export interface WorkspaceTreeGroup {
  readonly id: string;
  readonly label: string;
  readonly number: number;
  readonly panes: readonly AgentView[];
  readonly topSignal: MinimalPaneSignal;
}

const SIGNAL_RANK = {
  blocked: 0,
  new: 1,
  working: 2,
  idle: 3,
} as const satisfies Record<MinimalPaneSignal, number>;

/**
 * Build a clean Workspace -> Panes tree exposing each pane's label.
 * Workspaces stay in Herdr's workspace number order; inside each workspace, panes keep
 * priority-first visibility (or tab order) with labels clearly surfaced.
 */
export function buildWorkspaceTree(
  workspaces: readonly WorkspaceView[],
  agents: readonly AgentView[],
  shellPanes: readonly AgentView[],
): WorkspaceTreeGroup[] {
  const all = [...realAgentPanes(agents), ...shellPanes];
  const byWs = new Map<string, AgentView[]>();
  for (const pane of all) {
    const list = byWs.get(pane.workspaceId);
    if (list) list.push(pane);
    else byWs.set(pane.workspaceId, [pane]);
  }

  const wsMeta = new Map<string, WorkspaceView>();
  for (const ws of workspaces) wsMeta.set(ws.workspaceId, ws);

  const groups: WorkspaceTreeGroup[] = [];
  for (const [wsId, panes] of byWs.entries()) {
    const ws = wsMeta.get(wsId);
    const first = panes[0]!;
    const label = ws?.label || first.workspaceLabel || wsId;
    const number = ws?.number ?? first.workspaceNumber ?? 999;
    let topSignal: MinimalPaneSignal = "idle";
    for (const p of panes) {
      const sig = minimalPaneSignal(p);
      if (SIGNAL_RANK[sig] < SIGNAL_RANK[topSignal]) topSignal = sig;
    }
    const sortedPanes = panes.toSorted((a, b) => {
      const r = swipePriorityRank(a) - swipePriorityRank(b);
      if (r !== 0) return r;
      return (a.tabPosition ?? 0) - (b.tabPosition ?? 0);
    });
    groups.push({ id: wsId, label, number, panes: sortedPanes, topSignal });
  }

  return groups.toSorted((a, b) => a.number - b.number);
}

/** Human-readable label for a pane — explicitly prioritizes Herdr's user-set paneLabel. */
export function minimalPaneLabel(pane: AgentView): string {
  const explicit = pane.paneLabel?.trim();
  if (explicit) return explicit;
  return paneName(pane);
}
