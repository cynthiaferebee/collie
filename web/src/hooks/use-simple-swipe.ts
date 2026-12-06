import { useEffect, useRef, useState, type RefObject } from "react";

export interface SwipePreview {
  /** Current horizontal drag offset in px (positive = dragging right -> previous item; negative = dragging left -> next item). */
  readonly dx: number;
  /** Current vertical drag offset in px for two-finger vertical gestures (negative = up, positive = down). */
  readonly dy: number;
  /** Direction being previewed once threshold/axis lock engages. */
  readonly direction: "prev" | "next" | "up" | "down";
  /** True once past commit threshold so the UI can emphasize the edge cue. */
  readonly ready: boolean;
}

export interface SimpleSwipeOptions {
  readonly enabled?: boolean;
  readonly canPrev: boolean;
  readonly canNext: boolean;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  /** Two-finger swipe up (e.g. open New Pane in current workspace). */
  readonly onTwoFingerUp?: () => void;
  /** Two-finger swipe down (e.g. open Close Pane confirm). */
  readonly onTwoFingerDown?: () => void;
}

const EDGE_GUARD_PX = 20;
const LOCK_PX = 14;
const COMMIT_PX = 56;
const FLICK_PX = 28;
const FLICK_VELOCITY = 0.45; // px/ms
const TWO_FINGER_COMMIT_PX = 44;
const TWO_FINGER_VERTICAL_COMMIT_PX = 48;
const PINCH_GUARD_PX = 36;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("input, textarea, select, [contenteditable='true'], [data-no-swipe]") !== null;
}

/** True if an ancestor between `target` and `root` can scroll horizontally in the direction of `dx`. */
function canScrollHorizontally(target: EventTarget | null, root: HTMLElement | null, dx: number): boolean {
  if (!(target instanceof Element)) return false;
  let el: Element | null = target;
  while (el !== null && el !== root) {
    // SAFETY: DOM traversal starts at an Element inside our HTML container.
    if (el instanceof HTMLElement) {
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll > 2) {
        const style = window.getComputedStyle(el);
        if (style.overflowX === "auto" || style.overflowX === "scroll") {
          if (dx > 0 && el.scrollLeft > 1) return true;
          if (dx < 0 && el.scrollLeft < maxScroll - 1) return true;
        }
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Effortless horizontal swipe hook:
 * - Single-finger horizontal thumb drag (ignores iOS edge back-swipe zone, vertical scrolling, and active horizontal scrollers)
 * - Two-finger horizontal swipe anywhere on the surface (zero hold choreography!)
 */
export function useSimpleSwipe(
  ref: RefObject<HTMLElement | null>,
  { enabled = true, canPrev, canNext, onPrev, onNext, onTwoFingerUp, onTwoFingerDown }: SimpleSwipeOptions,
): SwipePreview | null {
  const [preview, setPreview] = useState<SwipePreview | null>(null);
  const optsRef = useRef({ enabled, canPrev, canNext, onPrev, onNext, onTwoFingerUp, onTwoFingerDown });
  optsRef.current = { enabled, canPrev, canNext, onPrev, onNext, onTwoFingerUp, onTwoFingerDown };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    type GestureState =
      | { kind: "none" }
      | {
          kind: "single";
          startX: number;
          startY: number;
          startTime: number;
          target: EventTarget | null;
          axis: "pending" | "horizontal" | "vertical";
          lastDx: number;
        }
      | {
          kind: "two";
          startX: number;
          startY: number;
          startDist: number;
          axis: "pending" | "horizontal" | "vertical";
          lastDx: number;
          lastDy: number;
        };

    let state: GestureState = { kind: "none" };

    const reset = () => {
      state = { kind: "none" };
      setPreview(null);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (!optsRef.current.enabled) {
        reset();
        return;
      }
      if (e.touches.length === 2) {
        const a = e.touches[0]!;
        const b = e.touches[1]!;
        state = {
          kind: "two",
          startX: (a.clientX + b.clientX) / 2,
          startY: (a.clientY + b.clientY) / 2,
          startDist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
          axis: "pending",
          lastDx: 0,
          lastDy: 0,
        };
        return;
      }
      if (e.touches.length === 1) {
        if (isInteractiveTarget(e.target)) {
          reset();
          return;
        }
        const touch = e.touches[0]!;
        const vw = window.innerWidth || 390;
        if (touch.clientX < EDGE_GUARD_PX || touch.clientX > vw - EDGE_GUARD_PX) {
          reset();
          return;
        }
        state = {
          kind: "single",
          startX: touch.clientX,
          startY: touch.clientY,
          startTime: e.timeStamp || Date.now(),
          target: e.target,
          axis: "pending",
          lastDx: 0,
        };
      } else {
        reset();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!optsRef.current.enabled || state.kind === "none") return;

      if (state.kind === "two") {
        if (e.touches.length !== 2) return;
        const a = e.touches[0]!;
        const b = e.touches[1]!;
        const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
        if (state.axis === "pending" && Math.abs(dist - state.startDist) > PINCH_GUARD_PX) {
          reset();
          return;
        }
        const dx = (a.clientX + b.clientX) / 2 - state.startX;
        const dy = (a.clientY + b.clientY) / 2 - state.startY;
        if (state.axis === "pending") {
          if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
          if (Math.abs(dx) > Math.abs(dy) * 1.2) {
            state.axis = "horizontal";
          } else if (
            Math.abs(dy) > Math.abs(dx) * 1.2 &&
            (optsRef.current.onTwoFingerUp !== undefined || optsRef.current.onTwoFingerDown !== undefined)
          ) {
            state.axis = "vertical";
          } else {
            reset();
            return;
          }
        }
        if (state.axis === "horizontal") {
          const direction = dx > 0 ? "prev" : "next";
          const allowed = direction === "prev" ? optsRef.current.canPrev : optsRef.current.canNext;
          if (!allowed) {
            setPreview(null);
            return;
          }
          if (e.cancelable) e.preventDefault();
          state.lastDx = dx;
          setPreview({
            dx,
            dy: 0,
            direction,
            ready: Math.abs(dx) >= TWO_FINGER_COMMIT_PX,
          });
          return;
        }
        if (state.axis === "vertical") {
          const direction = dy < 0 ? "up" : "down";
          const allowed =
            direction === "up"
              ? optsRef.current.onTwoFingerUp !== undefined
              : optsRef.current.onTwoFingerDown !== undefined;
          if (!allowed) {
            setPreview(null);
            return;
          }
          if (e.cancelable) e.preventDefault();
          state.lastDy = dy;
          setPreview({
            dx: 0,
            dy,
            direction,
            ready: Math.abs(dy) >= TWO_FINGER_VERTICAL_COMMIT_PX,
          });
        }
        return;
      }

      if (state.kind === "single") {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0]!;
        const dx = touch.clientX - state.startX;
        const dy = touch.clientY - state.startY;
        if (state.axis === "pending") {
          if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
          if (Math.abs(dx) > Math.abs(dy) * 1.35 && !canScrollHorizontally(state.target, el, dx)) {
            state.axis = "horizontal";
          } else {
            state.axis = "vertical";
            return;
          }
        }
        if (state.axis !== "horizontal") return;
        const direction = dx > 0 ? "prev" : "next";
        const allowed = direction === "prev" ? optsRef.current.canPrev : optsRef.current.canNext;
        if (!allowed) {
          setPreview(null);
          return;
        }
        if (e.cancelable) e.preventDefault();
        state.lastDx = dx;
        setPreview({
          dx,
          dy: 0,
          direction,
          ready: Math.abs(dx) >= COMMIT_PX,
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (state.kind === "two") {
        if (state.axis === "horizontal" && Math.abs(state.lastDx) >= TWO_FINGER_COMMIT_PX) {
          if (e.cancelable) e.preventDefault();
          if (state.lastDx > 0 && optsRef.current.canPrev) optsRef.current.onPrev();
          else if (state.lastDx < 0 && optsRef.current.canNext) optsRef.current.onNext();
        } else if (state.axis === "vertical" && Math.abs(state.lastDy) >= TWO_FINGER_VERTICAL_COMMIT_PX) {
          if (e.cancelable) e.preventDefault();
          if (state.lastDy < 0) optsRef.current.onTwoFingerUp?.();
          else if (state.lastDy > 0) optsRef.current.onTwoFingerDown?.();
        }
        reset();
        return;
      }

      if (state.kind === "single" && e.touches.length === 0) {
        if (state.axis === "horizontal") {
          const dt = Math.max(1, (e.timeStamp || Date.now()) - state.startTime);
          const velocity = Math.abs(state.lastDx) / dt;
          const commit =
            Math.abs(state.lastDx) >= COMMIT_PX ||
            (Math.abs(state.lastDx) >= FLICK_PX && velocity >= FLICK_VELOCITY);
          if (commit) {
            if (e.cancelable) e.preventDefault();
            if (state.lastDx > 0 && optsRef.current.canPrev) optsRef.current.onPrev();
            else if (state.lastDx < 0 && optsRef.current.canNext) optsRef.current.onNext();
          }
        }
        reset();
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: false });
    el.addEventListener("touchcancel", reset, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", reset);
    };
  }, [ref]);

  return preview;
}
