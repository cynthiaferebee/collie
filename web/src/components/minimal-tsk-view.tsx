import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MinimalComposer } from "@/components/minimal-composer";
import { MinimalDeckPips } from "@/components/minimal-deck-pips";
import { useMinimalDeck } from "@/components/minimal-deck-provider";
import { MinimalSwipeCue } from "@/components/minimal-swipe-cue";
import { useNav } from "@/hooks/use-nav";
import { useSimpleSwipe } from "@/hooks/use-simple-swipe";
import { paneScope } from "@/lib/hosts";
import { minimalPaneLabel, minimalPaneSignal } from "@/lib/minimal-deck";
import { panePath } from "@/lib/nav";
import { usePairing } from "@/lib/pairing";
import { useRootData } from "@/lib/route-data";
import { useScope } from "@/lib/session";
import {
  createTskTask,
  fetchTskDetail,
  fetchTskList,
  replyTskTask,
  setTskCheck,
  setTskStatus,
  sortTskActionableFirst,
  toggleTskStep,
  type TskCheckState,
  type TskStatus,
  type TskTask,
} from "@/lib/tsk-api";
import { isReadOnly } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TskSection {
  readonly key: string;
  readonly label: string;
  readonly tasks: readonly TskTask[];
  readonly collapsible?: boolean;
}

function StatusGlyph({ status }: { readonly status: TskStatus }) {
  if (status === "blocked") {
    return (
      <span
        aria-label="blocked"
        className="mt-1.5 inline-block size-2 shrink-0 rounded-full bg-[#c1121f]"
      />
    );
  }
  if (status === "review") {
    return (
      <span
        aria-label="review"
        className="mt-1.5 inline-block size-2 shrink-0 rounded-full bg-[#de9435]"
      />
    );
  }
  if (status === "started") {
    return (
      <span
        aria-label="started"
        className="mt-1.5 inline-block size-2 shrink-0 rounded-full bg-[#295473] dark:bg-[#5e7e96]"
      />
    );
  }
  if (status === "done") {
    return (
      <Check className="mt-1 size-3 shrink-0 text-muted-foreground" aria-label="done" />
    );
  }
  return (
    <span
      aria-label={status}
      className="mt-1.5 inline-block size-2 shrink-0 rounded-full border border-muted-foreground/50"
    />
  );
}

function nextCheckState(cur: TskCheckState): TskCheckState {
  if (cur === "open") return "passed";
  if (cur === "passed") return "failed";
  return "open";
}

/**
 * First page of Minimal Collie: live TSK task board.
 * Actionable items (blocked/review -> started -> ready) sit at top; open inbox folds cleanly below.
 * Swipe left -> first attention/new-response Herdr pane.
 * Bottom bar -> dictation-first new task capture (or reply to an expanded blocked/review task).
 */
export function MinimalTskView() {
  const root = useRootData();
  const scope = useScope();
  const nav = useNav();
  const { token: pairingToken } = usePairing();
  const { deck, setTskNeedsCount } = useMinimalDeck();

  const [tasks, setTasks] = useState<TskTask[]>([]);
  const [doneTasks, setDoneTasks] = useState<TskTask[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedNum, setExpandedNum] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, TskTask>>({});
  const [detailLoading, setDetailLoading] = useState<number | null>(null);
  const [replyTarget, setReplyTarget] = useState<number | null>(null);
  const [busyTask, setBusyTask] = useState<number | null>(null);
  const [openFolded, setOpenFolded] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const swipeAreaRef = useRef<HTMLDivElement>(null);

  const loadTasks = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await fetchTskList(false, signal);
      const sorted = sortTskActionableFirst(list);
      setTasks(sorted);
      setError(null);
      setTskNeedsCount(
        sorted.filter((t) => t.status === "blocked" || t.status === "review").length,
      );
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Could not load tasks");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [setTskNeedsCount]);

  useEffect(() => {
    const ac = new AbortController();
    void loadTasks(ac.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadTasks();
    }, 15_000);
    return () => {
      ac.abort();
      clearInterval(timer);
    };
  }, [loadTasks, pairingToken]);

  const loadDone = useCallback(async () => {
    try {
      const list = await fetchTskList(true);
      setDoneTasks(list.slice(0, 30));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not load done tasks");
    }
  }, []);

  const toggleExpand = async (num: number) => {
    if (expandedNum === num) {
      setExpandedNum(null);
      if (replyTarget === num) setReplyTarget(null);
      return;
    }
    setExpandedNum(num);
    setActionError(null);
    if (!details[num]) {
      setDetailLoading(num);
      try {
        const full = await fetchTskDetail(num);
        if (full) setDetails((prev) => ({ ...prev, [num]: full }));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Could not load task detail");
      } finally {
        setDetailLoading((cur) => (cur === num ? null : cur));
      }
    }
  };

  const applyUpdatedTask = useCallback(
    (updated: TskTask | null) => {
      if (updated) {
        setDetails((prev) => ({ ...prev, [updated.number]: updated }));
      }
      void loadTasks();
    },
    [loadTasks],
  );

  const handleStatusChange = async (num: number, status: TskStatus) => {
    setBusyTask(num);
    setActionError(null);
    try {
      const updated = await setTskStatus(num, status);
      applyUpdatedTask(updated);
      if (status === "done" && expandedNum === num) {
        setExpandedNum(null);
        if (replyTarget === num) setReplyTarget(null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Status update failed");
    } finally {
      setBusyTask(null);
    }
  };

  const handleQuickReply = async (num: number, text: string) => {
    setBusyTask(num);
    setActionError(null);
    try {
      const updated = await replyTskTask(num, text);
      applyUpdatedTask(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Reply failed");
    } finally {
      setBusyTask(null);
    }
  };

  const handleStepToggle = async (num: number, shortId: string) => {
    setBusyTask(num);
    setActionError(null);
    try {
      const updated = await toggleTskStep(num, shortId);
      applyUpdatedTask(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Step toggle failed");
    } finally {
      setBusyTask(null);
    }
  };

  const handleCheckCycle = async (num: number, index: number, current: TskCheckState) => {
    setBusyTask(num);
    setActionError(null);
    try {
      const updated = await setTskCheck(num, index, nextCheckState(current));
      applyUpdatedTask(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Check update failed");
    } finally {
      setBusyTask(null);
    }
  };

  const sections = useMemo<TskSection[]>(() => {
    const needs = tasks.filter((t) => t.status === "blocked" || t.status === "review");
    const started = tasks.filter((t) => t.status === "started");
    const ready = tasks.filter((t) => t.status === "ready");
    const open = tasks.filter((t) => t.status === "open");
    const out: TskSection[] = [];
    if (needs.length > 0) out.push({ key: "needs", label: "Needs you", tasks: needs });
    if (started.length > 0) out.push({ key: "started", label: "Started", tasks: started });
    if (ready.length > 0) out.push({ key: "ready", label: "Ready", tasks: ready });
    if (open.length > 0) out.push({ key: "open", label: "Inbox", tasks: open, collapsible: true });
    return out;
  }, [tasks]);

  // Swipe left from TSK -> first pane in priority deck
  const firstPane = deck[0] ?? null;
  const openFirstPane = useCallback(() => {
    if (!firstPane) return;
    const targetScope = paneScope(scope, firstPane, root.servers, root.sessions);
    nav.side(panePath(firstPane.paneId, targetScope));
  }, [firstPane, scope, root.servers, root.sessions, nav]);

  const swipePreview = useSimpleSwipe(swipeAreaRef, {
    canPrev: false,
    canNext: firstPane !== null,
    onPrev: () => {},
    onNext: openFirstPane,
  });

  const handleComposerSubmit = useCallback(
    async (text: string): Promise<boolean> => {
      if (replyTarget !== null) {
        const updated = await replyTskTask(replyTarget, text);
        applyUpdatedTask(updated);
        setReplyTarget(null);
        return true;
      }
      await createTskTask(text);
      await loadTasks();
      return true;
    },
    [replyTarget, applyUpdatedTask, loadTasks],
  );

  const replyTask = replyTarget !== null ? tasks.find((t) => t.number === replyTarget) ?? null : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={swipeAreaRef}
        data-slot="minimal-tsk-view"
        className="min-h-0 flex-1 overflow-y-auto px-3 pt-2 pb-4"
      >
        <div className="mx-auto max-w-screen-md">
          {error && (
            <div className="mb-3 border-b border-[#c1121f]/40 pb-2 font-mono text-xs text-[#c1121f]">
              {error}
            </div>
          )}

          {actionError && (
            <div className="mb-3 border-b border-[#c1121f]/40 pb-2 font-mono text-xs text-[#c1121f]">
              {actionError}
            </div>
          )}

          {loading ? (
            <div className="py-8 font-mono text-xs text-muted-foreground">Loading…</div>
          ) : sections.length === 0 ? (
            <div className="py-10 font-mono text-xs text-muted-foreground">No active tasks</div>
          ) : (
            <div className="flex flex-col gap-5">
              {sections.map((section) => {
                const folded = section.collapsible === true && openFolded;
                return (
                  <section key={section.key} className="flex flex-col">
                    {section.collapsible ? (
                      <button
                        type="button"
                        onClick={() => setOpenFolded((v) => !v)}
                        className="flex min-h-9 items-center gap-1.5 border-b border-border/70 pb-1 text-left font-mono text-[11px] tracking-wider text-muted-foreground uppercase"
                      >
                        {folded ? (
                          <ChevronRight className="size-3.5" />
                        ) : (
                          <ChevronDown className="size-3.5" />
                        )}
                        <span>{section.label}</span>
                      </button>
                    ) : (
                      <div className="border-b border-border/70 pb-1 font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                        {section.label}
                      </div>
                    )}

                    {!folded && (
                      <ul className="divide-y divide-border/50">
                        {section.tasks.map((task) => {
                          const isExpanded = expandedNum === task.number;
                          const full = details[task.number] ?? task;
                          const isBusy = busyTask === task.number;
                          const canReply =
                            full.status === "blocked" || full.status === "review";

                          return (
                            <li key={task.id} className="py-1">
                              <button
                                type="button"
                                onClick={() => void toggleExpand(task.number)}
                                aria-expanded={isExpanded}
                                className="flex min-h-11 w-full items-start gap-2.5 py-2 text-left transition-colors active:bg-accent/50"
                              >
                                <StatusGlyph status={task.status} />
                                <span className="shrink-0 pt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                                  T{task.number}
                                </span>
                                <span className="min-w-0 flex-1 text-[14px] leading-snug text-foreground">
                                  {task.title}
                                </span>
                              </button>

                              {isExpanded && (
                                <div
                                  data-slot="tsk-detail"
                                  className="ml-5 space-y-3 border-l border-border pl-3 pb-3 pt-1 text-xs"
                                >
                                  {detailLoading === task.number && (
                                    <div className="font-mono text-[11px] text-muted-foreground">
                                      Loading…
                                    </div>
                                  )}

                                  {full.block && (
                                    <div className="space-y-2">
                                      {full.block.why && (
                                        <p className="leading-relaxed text-foreground">
                                          {full.block.why}
                                        </p>
                                      )}
                                      {full.block.needs && (
                                        <p className="font-mono text-[11px] text-muted-foreground">
                                          {full.block.needs}
                                        </p>
                                      )}
                                      {full.block.options && full.block.options.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                          {full.block.options.map((opt) => (
                                            <button
                                              key={opt}
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() => void handleQuickReply(task.number, opt)}
                                              className="min-h-9 rounded-sm border border-border bg-card px-2.5 py-1.5 font-mono text-[11px] text-foreground hover:border-[#295473] active:bg-accent disabled:opacity-40"
                                            >
                                              {opt}
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                      {full.block.replies && full.block.replies.length > 0 && (
                                        <div className="space-y-1 border-t border-border/50 pt-1.5">
                                          {full.block.replies.map((r, i) => (
                                            <p
                                              key={i}
                                              className="font-mono text-[11px] text-muted-foreground"
                                            >
                                              → {r.text}
                                            </p>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {full.review && (
                                    <div className="space-y-2">
                                      {full.review.done && (
                                        <p className="leading-relaxed text-foreground">
                                          {full.review.done}
                                        </p>
                                      )}
                                      {full.review.checks && full.review.checks.length > 0 && (
                                        <ul className="space-y-1">
                                          {full.review.checks.map((chk, idx) => (
                                            <li key={idx}>
                                              <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() =>
                                                  void handleCheckCycle(
                                                    task.number,
                                                    idx + 1,
                                                    chk.state,
                                                  )
                                                }
                                                className="flex min-h-9 w-full items-start gap-2 py-1 text-left font-mono text-[11px] text-foreground/90 active:bg-accent/40 disabled:opacity-40"
                                              >
                                                <span
                                                  className={cn(
                                                    "shrink-0",
                                                    chk.state === "passed" && "text-[#295473] dark:text-[#5e7e96]",
                                                    chk.state === "failed" && "text-[#c1121f]",
                                                    chk.state === "open" && "text-muted-foreground",
                                                  )}
                                                >
                                                  {chk.state === "passed"
                                                    ? "[x]"
                                                    : chk.state === "failed"
                                                      ? "[!]"
                                                      : "[ ]"}
                                                </span>
                                                <span className="leading-snug">{chk.text}</span>
                                              </button>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </div>
                                  )}

                                  {full.steps && full.steps.length > 0 && (
                                    <ul className="space-y-0.5">
                                      {full.steps.map((step) => {
                                        const sid = step.short_id ?? step.id.slice(0, 8);
                                        return (
                                          <li key={step.id}>
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() =>
                                                void handleStepToggle(task.number, sid)
                                              }
                                              className="flex min-h-9 w-full items-start gap-2 py-1 text-left font-mono text-[11px] active:bg-accent/40 disabled:opacity-40"
                                            >
                                              <span className="shrink-0 text-muted-foreground">
                                                {step.done ? "[x]" : "[ ]"}
                                              </span>
                                              <span
                                                className={cn(
                                                  "leading-snug",
                                                  step.done
                                                    ? "text-muted-foreground line-through"
                                                    : "text-foreground/90",
                                                )}
                                              >
                                                {step.text}
                                              </span>
                                            </button>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}

                                  {full.notes && (
                                    <p className="max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-muted-foreground">
                                      {full.notes}
                                    </p>
                                  )}

                                  <div className="flex flex-wrap items-center gap-2 pt-1">
                                    {canReply && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setReplyTarget(task.number)}
                                        className="min-h-9 rounded-sm border border-[#295473] px-3 py-1 font-mono text-[11px] text-[#295473] active:bg-accent disabled:opacity-40 dark:border-[#5e7e96] dark:text-[#93a8b8]"
                                      >
                                        Reply
                                      </button>
                                    )}
                                    {task.status !== "started" && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleStatusChange(task.number, "started")
                                        }
                                        className="min-h-9 rounded-sm border border-border px-3 py-1 font-mono text-[11px] text-foreground active:bg-accent disabled:opacity-40"
                                      >
                                        Start
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleStatusChange(task.number, "done")
                                      }
                                      className="min-h-9 rounded-sm border border-border px-3 py-1 font-mono text-[11px] text-muted-foreground hover:text-foreground active:bg-accent disabled:opacity-40"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showDone;
                    setShowDone(next);
                    if (next && doneTasks === null) void loadDone();
                  }}
                  className="font-mono text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {showDone ? "Hide done" : "Show done"}
                </button>
                {showDone && doneTasks && (
                  <ul className="mt-2 divide-y divide-border/40">
                    {doneTasks.map((t) => (
                      <li
                        key={t.id}
                        className="flex items-start gap-2.5 py-2 text-muted-foreground"
                      >
                        <StatusGlyph status="done" />
                        <span className="shrink-0 font-mono text-xs tabular-nums">
                          T{t.number}
                        </span>
                        <span className="min-w-0 flex-1 text-xs line-through">{t.title}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <MinimalSwipeCue
        preview={swipePreview}
        prevLabel={null}
        nextLabel={firstPane ? minimalPaneLabel(firstPane) : null}
        nextSignal={firstPane ? minimalPaneSignal(firstPane) : "idle"}
      />

      <MinimalDeckPips activePaneId={null} />

      <MinimalComposer
        targetKey={replyTarget !== null ? `tsk:${replyTarget}` : "tsk"}
        placeholder={replyTask ? `Reply to T${replyTask.number}…` : "New task…"}
        dictateLabel={replyTask ? `Reply T${replyTask.number}` : "New task"}
        disabled={isReadOnly(root.device)}
        replyContext={
          replyTask
            ? {
                label: `Replying to T${replyTask.number}: ${replyTask.title}`,
                onClear: () => setReplyTarget(null),
              }
            : null
        }
        onSubmit={handleComposerSubmit}
      />
    </div>
  );
}
