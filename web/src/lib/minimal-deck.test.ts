import { describe, expect, it } from "vitest";

import { paneRowKey } from "./hosts";
import {
  applyFrozenDeckOrder,
  buildSwipeDeck,
  buildWorkspaceTree,
  minimalPaneLabel,
  minimalPaneSignal,
} from "./minimal-deck";
import type { AgentView, WorkspaceView } from "./types";

function makePane(overrides: Partial<AgentView> & { paneId: string }): AgentView {
  return {
    workspaceId: "w1",
    workspaceLabel: "~",
    workspaceNumber: 1,
    tabId: "w1:t1",
    agent: "pi",
    status: "idle",
    cwd: "/Users/cynthia.bai",
    focused: false,
    ...overrides,
  };
}

describe("minimal-deck", () => {
  it("sorts panes by Herdr sidebar priority: blocked -> new/done -> working -> idle (newest first) -> shell", () => {
    const shell = makePane({ paneId: "w1:p9", kind: "shell", status: "unknown", lastActiveAt: 9999 });
    const idleOld = makePane({ paneId: "w1:p2", status: "idle", lastActiveAt: 100, lastSeenAt: 200 });
    const idleNew = makePane({ paneId: "w1:p3", status: "idle", lastActiveAt: 500, lastSeenAt: 600 });
    const working = makePane({ paneId: "w1:p4", status: "working", lastActiveAt: 300 });
    const doneNew = makePane({ paneId: "w1:p5", status: "done", lastActiveAt: 400, lastSeenAt: 100 });
    const blocked = makePane({ paneId: "w1:p6", status: "blocked", lastActiveAt: 50 });

    const deck = buildSwipeDeck([idleOld, working, idleNew, doneNew, blocked], [shell]);
    expect(deck.map((p) => p.paneId)).toEqual([
      "w1:p6", // blocked
      "w1:p5", // new/done
      "w1:p4", // working
      "w1:p3", // idle newer
      "w1:p2", // idle older
      "w1:p9", // shell last
    ]);
  });

  it("freezes deck order while keeping live AgentView updates and appending newly opened panes", () => {
    const p1 = makePane({ paneId: "w1:p1", status: "blocked", paneLabel: "first" });
    const p2 = makePane({ paneId: "w1:p2", status: "working", paneLabel: "second" });
    const p3 = makePane({ paneId: "w1:p3", status: "done", paneLabel: "brand new" });

    // Suppose p1 transitions to idle while user is swiping; order stays [p1, p2, p3]
    const updatedP1 = { ...p1, status: "idle" as const };
    const frozen = applyFrozenDeckOrder([p3, p2, updatedP1], [paneRowKey(p1), paneRowKey(p2)]);
    expect(frozen.map((p) => p.paneId)).toEqual(["w1:p1", "w1:p2", "w1:p3"]);
    expect(frozen[0]?.status).toBe("idle");
  });

  it("builds Workspace -> Pane tree exposing paneLabel and highest urgency signal per workspace", () => {
    const workspaces: WorkspaceView[] = [
      { workspaceId: "w1", label: "~", number: 1, focused: true, activeTabId: "w1:t1", tabCount: 1, paneCount: 1 },
      { workspaceId: "w3", label: "cynthiq 2.0", number: 2, focused: false, activeTabId: "w3:t1", tabCount: 1, paneCount: 1 },
    ];
    const p1 = makePane({ paneId: "w1:p1", workspaceId: "w1", workspaceNumber: 1, paneLabel: "collie fork", status: "working" });
    const p2 = makePane({ paneId: "w3:p1", workspaceId: "w3", workspaceNumber: 2, workspaceLabel: "cynthiq 2.0", paneLabel: "firm launch prep", status: "done", lastActiveAt: 500, lastSeenAt: 100 });

    const tree = buildWorkspaceTree(workspaces, [p2, p1], []);
    expect(tree.map((g) => g.label)).toEqual(["~", "cynthiq 2.0"]);
    expect(tree[0]?.topSignal).toBe("working");
    expect(tree[1]?.topSignal).toBe("new");
    expect(minimalPaneLabel(p1)).toBe("collie fork");
    expect(minimalPaneSignal(p2)).toBe("new");
  });
});
