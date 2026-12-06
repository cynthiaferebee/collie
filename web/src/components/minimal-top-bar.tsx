import { FolderTree, ListChecks, Settings } from "lucide-react";
import { useLocation, useParams } from "react-router";

import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { useNav } from "@/hooks/use-nav";
import { minimalPaneLabel, minimalPaneSignal, type MinimalPaneSignal } from "@/lib/minimal-deck";
import { homePath, settingsPath } from "@/lib/nav";
import { useScope } from "@/lib/session";
import { cn } from "@/lib/utils";

function inlineDotClass(signal: MinimalPaneSignal): string {
  if (signal === "blocked") return "bg-[#c1121f]";
  if (signal === "new") return "bg-[#de9435]";
  if (signal === "working") return "bg-[#5e7e96]";
  return "border border-muted-foreground/60";
}

/**
 * Ultra-minimal top bar (Alt A):
 * ONLY 3 controls — TSK home, Workspace/Pane Tree (with inline current pane label when on a pane), Settings.
 * Zero extra toggles, wordmarks, breadcrumbs, or secondary chrome.
 */
export function MinimalTopBar() {
  const { pathname } = useLocation();
  const { paneId } = useParams();
  const nav = useNav();
  const scope = useScope();
  const { deck, treeOpen, setTreeOpen, tskNeedsCount, refreshDeck } = useMinimalDeck();

  const onTsk = pathname === "/";
  const onSettings = pathname.startsWith("/settings");
  const activePane =
    paneId !== undefined && pathname.startsWith("/pane/")
      ? deck.find((p) => p.paneId === paneId) ?? null
      : null;

  const goTsk = () => {
    setTreeOpen(false);
    refreshDeck();
    if (!onTsk) nav.side(homePath(scope));
  };

  const toggleTree = () => {
    setTreeOpen(!treeOpen);
  };

  const toggleSettings = () => {
    setTreeOpen(false);
    if (onSettings) nav.up(homePath(scope));
    else nav.down(settingsPath(scope));
  };

  return (
    <header
      data-slot="minimal-top-bar"
      className="sticky top-0 z-30 shrink-0 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm"
    >
      <div className="mx-auto flex h-11 max-w-screen-md items-center justify-between gap-2 px-2">
        <button
          type="button"
          onClick={goTsk}
          aria-label="TSK tasks"
          aria-current={onTsk ? "page" : undefined}
          title="TSK tasks"
          className={cn(
            "relative flex size-11 shrink-0 items-center justify-center rounded-sm border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            onTsk
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground active:bg-accent/60",
          )}
        >
          <ListChecks className="size-[19px]" strokeWidth={onTsk ? 2.1 : 1.7} />
          {onTsk && (
            <span
              aria-hidden
              className="absolute inset-x-3 bottom-0 h-[2px] bg-[#295473] dark:bg-[#5e7e96]"
            />
          )}
          {!onTsk && tskNeedsCount > 0 && (
            <span
              aria-hidden
              className="absolute top-2.5 right-2.5 size-1.5 rounded-full bg-[#c1121f]"
            />
          )}
        </button>

        <button
          type="button"
          onClick={toggleTree}
          aria-label={
            activePane
              ? `Workspaces and panes — ${minimalPaneLabel(activePane)}`
              : "Workspaces and panes"
          }
          aria-expanded={treeOpen}
          title="Workspaces and panes"
          data-slot="minimal-tree-trigger"
          className={cn(
            "relative flex h-11 min-w-11 max-w-[65%] items-center justify-center gap-2 rounded-sm border border-transparent px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            treeOpen
              ? "bg-accent text-foreground"
              : activePane
                ? "text-foreground/90 hover:bg-accent/50 active:bg-accent/70"
                : "text-muted-foreground hover:text-foreground active:bg-accent/60",
          )}
        >
          <FolderTree
            className="size-[18px] shrink-0 text-muted-foreground"
            strokeWidth={treeOpen ? 2.1 : 1.7}
          />
          {activePane && (
            <>
              <span
                aria-hidden
                className={cn(
                  "inline-block size-1.5 shrink-0 rounded-full",
                  inlineDotClass(minimalPaneSignal(activePane)),
                )}
              />
              <span
                data-slot="minimal-active-label"
                className="min-w-0 truncate font-mono text-xs text-foreground"
              >
                {minimalPaneLabel(activePane)}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={toggleSettings}
          aria-label="Settings"
          aria-current={onSettings ? "page" : undefined}
          title="Settings"
          className={cn(
            "relative flex size-11 shrink-0 items-center justify-center rounded-sm border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            onSettings
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground active:bg-accent/60",
          )}
        >
          <Settings className="size-[19px]" strokeWidth={onSettings ? 2.1 : 1.7} />
          {onSettings && (
            <span
              aria-hidden
              className="absolute inset-x-3 bottom-0 h-[2px] bg-[#295473] dark:bg-[#5e7e96]"
            />
          )}
        </button>
      </div>
    </header>
  );
}
