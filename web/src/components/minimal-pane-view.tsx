import { useCallback, useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";

import { AnsiOutput } from "@/components/ansi-output";
import { MinimalComposer } from "@/components/minimal-composer";
import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { MinimalArrivalPill, MinimalSwipeCue } from "@/components/minimal-swipe-cue";
import { SessionStream } from "@/components/session-stream";
import { ChatMessageList, type ChatMessageListHandle } from "@/components/ui/chat/chat-message-list";
import { useChatWindow } from "@/hooks/use-chat-window";
import { useDashPrefs } from "@/hooks/use-dash-prefs";
import { useDisplayPrefs } from "@/hooks/use-display-prefs";
import { useNav } from "@/hooks/use-nav";
import { useSimpleSwipe } from "@/hooks/use-simple-swipe";
import { paneScope } from "@/lib/hosts";
import { hasJournalAdapter } from "@/lib/journal-agents";
import { minimalPaneLabel, minimalPaneSignal } from "@/lib/minimal-deck";
import { useMinimalPaneViewMode } from "@/lib/minimal-mode";
import { homePath, panePath } from "@/lib/nav";
import { sendText } from "@/lib/reply-action";
import { useRootData } from "@/lib/route-data";
import { paneScopeKey, type Scope } from "@/lib/scope";
import type { AgentView } from "@/lib/types";

export interface MinimalPaneViewProps {
  readonly paneId: string;
  readonly scope: Scope | undefined;
  readonly agent: AgentView | undefined;
  readonly text: string;
  readonly logicalText: string | undefined;
  readonly stale: boolean;
  readonly readOnly: boolean;
}

/**
 * Zoomed, distraction-free pane view for Minimal Mode:
 * - Zero header clutter, zero action belt, zero tab strip
 * - Full-viewport readable Chat stream (auto-fallback to wrapped AnsiOutput terminal mirror)
 * - Effortless single-finger thumb swipe (and instant 2-finger swipe) across the priority deck:
 *     TSK <-> Pane 1 (most urgent/new) <-> Pane 2 <-> ...
 * - Dictation-first bottom bar wired to Collie's guarded Send Protocol
 */
export function MinimalPaneView({
  paneId,
  scope,
  agent,
  text,
  logicalText,
  stale,
  readOnly,
}: MinimalPaneViewProps) {
  const root = useRootData();
  const nav = useNav();
  const revalidator = useRevalidator();
  const { deck, indexOfPane, refreshDeck } = useMinimalDeck();
  const { prefs } = useDisplayPrefs();
  const dash = useDashPrefs();
  const preferredView = useMinimalPaneViewMode();

  const swipeAreaRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<ChatMessageListHandle>(null);

  const isShell = agent?.kind === "shell";
  const hasChat =
    preferredView === "chat" &&
    !isShell &&
    (Boolean(agent?.hasSession) || hasJournalAdapter(agent?.agent));

  const chatFeed = useChatWindow({
    paneId,
    scope,
    instance: agent?.instance,
    enabled: hasChat,
    savedCopy: stale,
  });

  const chatStatus = chatFeed.window.status;
  const chatAvailable =
    hasChat &&
    chatStatus.kind !== "unavailable" &&
    chatFeed.window.entries.length > 0;

  // Brief ephemeral arrival pill when landing on a pane (~1.2s), keeping resting screen uncluttered.
  const [arrivalVisible, setArrivalVisible] = useState(true);
  useEffect(() => {
    setArrivalVisible(true);
    const t = setTimeout(() => setArrivalVisible(false), 1250);
    return () => clearTimeout(t);
  }, [paneId]);

  const currentIdx = indexOfPane(paneId);
  const prevPane = currentIdx > 0 ? deck[currentIdx - 1] ?? null : null;
  const nextPane = currentIdx >= 0 && currentIdx + 1 < deck.length ? deck[currentIdx + 1] ?? null : null;

  const goPrev = useCallback(() => {
    if (prevPane) {
      const targetScope = paneScope(scope ?? {}, prevPane, root.servers, root.sessions);
      nav.side(panePath(prevPane.paneId, targetScope));
    } else {
      refreshDeck();
      nav.side(homePath(scope));
    }
  }, [prevPane, scope, root.servers, root.sessions, nav, refreshDeck]);

  const goNext = useCallback(() => {
    if (!nextPane) return;
    const targetScope = paneScope(scope ?? {}, nextPane, root.servers, root.sessions);
    nav.side(panePath(nextPane.paneId, targetScope));
  }, [nextPane, scope, root.servers, root.sessions, nav]);

  const swipePreview = useSimpleSwipe(swipeAreaRef, {
    canPrev: true, // Leftmost pane always swipes right back to TSK!
    canNext: nextPane !== null,
    onPrev: goPrev,
    onNext: goNext,
  });

  const handleSend = useCallback(
    async (line: string): Promise<boolean> => {
      const outcome = await sendText({
        paneId,
        text: line,
        scope,
        held: null,
      });
      if (outcome.status === "answered") {
        if (outcome.reading.clear) {
          revalidator.revalidate();
          return true;
        }
        throw new Error(outcome.reading.detail ?? "Send refused");
      }
      throw new Error(outcome.error || "Could not reach pane");
    },
    [paneId, scope, revalidator],
  );

  const label = agent ? minimalPaneLabel(agent) : paneId;
  const signal = agent ? minimalPaneSignal(agent) : "idle";
  const connecting = root.bridge !== "connected" || root.error;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={swipeAreaRef}
        data-slot="minimal-pane-view"
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-screen-md flex-1 flex-col">
          {chatAvailable ? (
            <SessionStream
              feed={chatFeed}
              address={paneScopeKey(scope, paneId)}
              working={agent?.status === "working" && !connecting}
              agent={agent?.agent}
              asks={
                agent?.asks === undefined
                  ? undefined
                  : {
                      list: agent.asks,
                      card: {
                        paneId,
                        scope,
                        disabled: readOnly || stale || connecting,
                        offline: stale || connecting,
                        onSettled: () => revalidator.revalidate(),
                      },
                    }
              }
              showToolCalls={dash.prefs.showToolCalls}
              showCompactions={dash.prefs.showCompactions}
              fontSize={prefs.chatFontSize}
              listRef={listRef}
            />
          ) : (
            <ChatMessageList
              ref={listRef}
              className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
            >
              {text ? (
                <AnsiOutput
                  text={text}
                  logicalText={logicalText}
                  wrap={true}
                  fontSize={prefs.fontSize}
                  agent={isShell ? undefined : agent?.agent}
                />
              ) : (
                <div className="py-10 text-center font-mono text-xs text-muted-foreground">
                  {connecting ? "Connecting…" : "Empty pane"}
                </div>
              )}
            </ChatMessageList>
          )}
        </div>

        <MinimalArrivalPill label={label} signal={signal} visible={arrivalVisible} />
      </div>

      <MinimalSwipeCue
        preview={swipePreview}
        prevLabel={prevPane ? minimalPaneLabel(prevPane) : "TSK"}
        prevSignal={prevPane ? minimalPaneSignal(prevPane) : "tsk"}
        nextLabel={nextPane ? minimalPaneLabel(nextPane) : null}
        nextSignal={nextPane ? minimalPaneSignal(nextPane) : "idle"}
      />

      <MinimalComposer
        targetKey={paneScopeKey(scope, paneId)}
        placeholder="Reply…"
        dictateLabel="Dictate"
        disabled={readOnly || stale || connecting || !agent}
        onSubmit={handleSend}
      />
    </div>
  );
}
