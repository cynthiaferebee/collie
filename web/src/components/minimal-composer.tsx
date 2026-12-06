import { ArrowUp, Keyboard, Mic, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { VoiceTakeover } from "@/components/voice-takeover";
import { usePhoneEngineUse } from "@/hooks/use-phone-engine";
import { useSttRecorder } from "@/hooks/use-stt-recorder";
import { useHandsFree, useSttCapability } from "@/lib/stt";
import { cn } from "@/lib/utils";

export interface MinimalComposerProps {
  /** Stable key identifying the target (e.g., paneKey or "tsk" or "tsk:44") — resets armed recording on switch. */
  readonly targetKey: string;
  /** Short placeholder in keyboard mode (e.g., "Reply…" or "New task…"). */
  readonly placeholder: string;
  /** Short label on the dictation bar (e.g., "Dictate" or "Reply to T44"). */
  readonly dictateLabel?: string;
  /** Optional cancel callback when replying to a specific task on TSK. */
  readonly replyContext?: { readonly label: string; readonly onClear: () => void } | null;
  /** Optional compact leading control rendered to the left of the dictate/text input bar. */
  readonly leadingSlot?: ReactNode;
  /** Disabled while offline / read-only / pane gone. */
  readonly disabled?: boolean;
  /** Async submit handler. Return true if accepted (clears draft & returns to mic mode). */
  readonly onSubmit: (text: string) => Promise<boolean>;
}

/**
 * Dictation-first bottom input bar:
 * - Default mode is Mic (dictation) so the soft keyboard never steals half the screen.
 * - Adjacent right toggle switches seamlessly between Keyboard input and Mic dictation.
 * - Reuses Collie's exact useSttRecorder + VoiceTakeover (Whistle on-phone or host engine).
 */
export function MinimalComposer({
  targetKey,
  placeholder,
  dictateLabel = "Dictate",
  replyContext = null,
  leadingSlot = null,
  disabled = false,
  onSubmit,
}: MinimalComposerProps) {
  const [mode, setMode] = useState<"mic" | "keyboard">("mic");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stt = useSttCapability();
  const phoneEngine = usePhoneEngineUse();
  const handsFree = useHandsFree();

  const phoneUsable = phoneEngine === "phone";
  const micAvailable = phoneUsable || stt?.available === true;
  const sttEngine = phoneUsable ? "phone" : "host";

  const showFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimer.current !== null) clearTimeout(feedbackTimer.current);
    };
  }, []);

  // Reset draft only when switching between panes (not when toggling reply context).
  const prevTargetRef = useRef(targetKey);
  useEffect(() => {
    if (prevTargetRef.current !== targetKey) {
      prevTargetRef.current = targetKey;
      setDraft("");
      setMode("mic");
      setFeedback(null);
    }
  }, [targetKey]);

  const submitText = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed === "" || sending || disabled) return;
      setSending(true);
      setFeedback(null);
      try {
        const ok = await onSubmit(trimmed);
        if (ok) {
          setDraft("");
          setMode("mic");
          inputRef.current?.blur();
        }
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : "Failed to send");
      } finally {
        setSending(false);
      }
    },
    [sending, disabled, onSubmit, showFeedback],
  );

  const handleTranscript = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (clean === "") return;
      if (handsFree && draft.trim() === "") {
        void submitText(clean);
        return;
      }
      setDraft((prev) => (prev.trim() === "" ? clean : `${prev.trimEnd()} ${clean}`));
      setMode("keyboard");
    },
    [handsFree, draft, submitText],
  );

  const recorder = useSttRecorder({
    enabled: micAvailable && !disabled && !sending,
    paneKey: targetKey,
    suspended: disabled,
    engine: sttEngine,
    host: stt,
    onTranscript: handleTranscript,
    onError: (msg) => showFeedback(msg),
  });

  // Auto-size textarea up to 4 lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft, mode]);

  const startDictation = () => {
    if (disabled || sending) return;
    if (!micAvailable) {
      showFeedback(stt?.reason ?? "Enable Voice in Settings to dictate");
      setMode("keyboard");
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    recorder.start();
  };

  const switchToKeyboard = () => {
    setMode("keyboard");
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const toggleMode = () => {
    if (mode === "mic") {
      switchToKeyboard();
    } else if (draft.trim() !== "") {
      // Already holding text in keyboard mode -> append a voice clip
      startDictation();
    } else {
      inputRef.current?.blur();
      setMode("mic");
    }
  };

  const showKeyboardBar = mode === "keyboard" || draft.trim() !== "";
  const voiceActive = recorder.phase !== "idle";

  return (
    <div
      data-slot="minimal-composer"
      data-no-swipe=""
      className="relative shrink-0 border-t border-border bg-background px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
    >
      {replyContext && !voiceActive && (
        <div className="mx-auto mb-1.5 flex max-w-screen-md items-center justify-between gap-2 px-1 font-mono text-[11px] text-muted-foreground">
          <span className="truncate">{replyContext.label}</span>
          <button
            type="button"
            onClick={replyContext.onClear}
            aria-label="Cancel reply"
            className="flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {feedback && !voiceActive && (
        <div
          role="status"
          className="mx-auto mb-1.5 max-w-screen-md truncate px-1 font-mono text-[11px] text-[#c1121f]"
        >
          {feedback}
        </div>
      )}

      <div
        className={cn(
          "mx-auto flex max-w-screen-md items-end gap-2",
          voiceActive && "invisible pointer-events-none",
        )}
        aria-hidden={voiceActive || undefined}
      >
        {leadingSlot}
        {showKeyboardBar ? (
          <>
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              disabled={disabled || sending}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submitText(draft);
                }
              }}
              placeholder={placeholder}
              className="min-h-11 flex-1 resize-none rounded-sm border border-border bg-card px-3 py-2.5 text-[16px] leading-snug text-foreground placeholder:text-muted-foreground focus:border-[#295473] focus:outline-none dark:focus:border-[#5e7e96]"
            />
            <button
              type="button"
              onClick={toggleMode}
              disabled={disabled || sending}
              aria-label="Switch to dictation"
              title="Dictate"
              className="flex size-11 shrink-0 items-center justify-center rounded-sm border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:bg-accent disabled:opacity-40"
            >
              <Mic className="size-[18px]" />
            </button>
            {draft.trim() !== "" && (
              <button
                type="button"
                onClick={() => void submitText(draft)}
                disabled={disabled || sending}
                aria-label="Send"
                title="Send"
                className="flex size-11 shrink-0 items-center justify-center rounded-sm bg-[#295473] text-[#fcfcfc] transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-40 dark:bg-[#5e7e96] dark:text-[#19191a]"
              >
                <ArrowUp className="size-[18px]" strokeWidth={2.2} />
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={startDictation}
              disabled={disabled || sending}
              data-slot="minimal-dictate-btn"
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-card px-4 font-mono text-xs tracking-wide text-foreground transition-colors hover:border-[#295473] active:bg-accent disabled:opacity-40 dark:hover:border-[#5e7e96]"
            >
              <Mic className="size-4 text-[#295473] dark:text-[#5e7e96]" />
              <span>{sending ? "Sending…" : dictateLabel}</span>
            </button>
            <button
              type="button"
              onClick={switchToKeyboard}
              disabled={disabled || sending}
              aria-label="Switch to keyboard"
              title="Keyboard"
              data-slot="minimal-keyboard-toggle"
              className="flex size-11 shrink-0 items-center justify-center rounded-sm border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:bg-accent disabled:opacity-40"
            >
              <Keyboard className="size-[18px]" />
            </button>
          </>
        )}
      </div>

      {recorder.phase !== "idle" && (
        <VoiceTakeover
          phase={recorder.phase}
          elapsed={recorder.elapsedLabel}
          source={recorder.meter}
          layout="field"
          padClassName="pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
          sends={handsFree && draft.trim() === ""}
          engine={recorder.engine}
          failure={recorder.failure}
          onSendToHost={recorder.canSendToHost ? recorder.sendToHost : null}
          onStop={recorder.stopAndSend}
          onDiscard={recorder.discard}
        />
      )}
    </div>
  );
}
