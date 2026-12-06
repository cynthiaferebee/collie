import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useParams } from "react-router";

import { paneRowKey } from "@/lib/hosts";
import {
  applyFrozenDeckOrder,
  buildSwipeDeck,
  buildWorkspaceTree,
  type WorkspaceTreeGroup,
} from "@/lib/minimal-deck";
import type { AgentView, WorkspaceView } from "@/lib/types";

export interface MinimalDeckValue {
  /** Priority-sorted panes for swipe navigation (frozen while browsing panes, live on TSK). */
  readonly deck: readonly AgentView[];
  /** Workspace -> Panes tree exposing Herdr pane labels. */
  readonly tree: readonly WorkspaceTreeGroup[];
  /** Index in `deck` for a given paneId, or -1 if not found. */
  readonly indexOfPane: (paneId: string) => number;
  /** Re-snapshot the deck order from live priority right now. */
  readonly refreshDeck: () => void;
  /** Tree sheet visibility. */
  readonly treeOpen: boolean;
  readonly setTreeOpen: (open: boolean) => void;
  /** Count of TSK tasks needing attention (blocked + review), for subtle dot on TSK button. */
  readonly tskNeedsCount: number;
  readonly setTskNeedsCount: (n: number) => void;
}

const MinimalDeckContext = createContext<MinimalDeckValue | null>(null);

interface MinimalDeckProviderProps {
  readonly workspaces: readonly WorkspaceView[];
  readonly agents: readonly AgentView[];
  readonly shellPanes: readonly AgentView[];
  readonly children: ReactNode;
}

export function MinimalDeckProvider({
  workspaces,
  agents,
  shellPanes,
  children,
}: MinimalDeckProviderProps) {
  const { pathname } = useLocation();
  const { paneId } = useParams();
  const onPane = paneId !== undefined && pathname.startsWith("/pane/");

  const liveSorted = useMemo(() => buildSwipeDeck(agents, shellPanes), [agents, shellPanes]);
  const liveKeys = useMemo(() => liveSorted.map((p) => paneRowKey(p)), [liveSorted]);

  const [frozenKeys, setFrozenKeys] = useState<readonly string[]>(() => liveKeys);
  const wasOnPane = useRef(onPane);

  // While on TSK (or non-pane routes), keep the deck fresh with live sidebar priority.
  // The moment the user enters a pane, freeze the order so panes don't jump mid-swipe.
  useEffect(() => {
    const sameKeys = (a: readonly string[], b: readonly string[]) =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    if (!onPane) {
      setFrozenKeys((prev) => (sameKeys(prev, liveKeys) ? prev : liveKeys));
    } else if (!wasOnPane.current && frozenKeys.length === 0) {
      setFrozenKeys(liveKeys);
    }
    wasOnPane.current = onPane;
  }, [onPane, liveKeys, frozenKeys.length]);

  const refreshDeck = useCallback(() => {
    setFrozenKeys(liveKeys);
  }, [liveKeys]);

  const deck = useMemo(
    () => (onPane ? applyFrozenDeckOrder(liveSorted, frozenKeys) : liveSorted),
    [onPane, liveSorted, frozenKeys],
  );

  const tree = useMemo(
    () => buildWorkspaceTree(workspaces, agents, shellPanes),
    [workspaces, agents, shellPanes],
  );

  const indexOfPane = useCallback(
    (id: string) => deck.findIndex((p) => p.paneId === id),
    [deck],
  );

  const [treeOpen, setTreeOpen] = useState(false);
  const [tskNeedsCount, setTskNeedsCount] = useState(0);

  const value = useMemo<MinimalDeckValue>(
    () => ({
      deck,
      tree,
      indexOfPane,
      refreshDeck,
      treeOpen,
      setTreeOpen,
      tskNeedsCount,
      setTskNeedsCount,
    }),
    [deck, tree, indexOfPane, refreshDeck, treeOpen, tskNeedsCount],
  );

  return <MinimalDeckContext.Provider value={value}>{children}</MinimalDeckContext.Provider>;
}

export function useMinimalDeck(): MinimalDeckValue {
  const ctx = useContext(MinimalDeckContext);
  if (!ctx) throw new Error("useMinimalDeck must be used inside MinimalDeckProvider");
  return ctx;
}
