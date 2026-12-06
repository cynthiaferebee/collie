import { render, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { useSimpleSwipe } from "./use-simple-swipe";

function Harness({
  canPrev = true,
  canNext = true,
  onPrev,
  onNext,
  onTwoFingerUp,
  onTwoFingerDown,
}: {
  canPrev?: boolean;
  canNext?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onTwoFingerUp?: () => void;
  onTwoFingerDown?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const preview = useSimpleSwipe(ref, {
    canPrev,
    canNext,
    onPrev,
    onNext,
    onTwoFingerUp,
    onTwoFingerDown,
  });
  return (
    <div ref={ref} data-testid="area" data-dir={preview?.direction ?? ""}>
      <textarea data-testid="box" />
    </div>
  );
}

describe("useSimpleSwipe", () => {
  it("triggers onNext on a clean single-finger left swipe and onPrev on right swipe", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { getByTestId } = render(<Harness onPrev={onPrev} onNext={onNext} />);
    const area = getByTestId("area");

    // Swipe left (dx = -90) -> onNext
    fireEvent.touchStart(area, { touches: [{ clientX: 240, clientY: 200 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 150, clientY: 205 }] });
    fireEvent.touchEnd(area, { touches: [] });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrev).not.toHaveBeenCalled();

    // Swipe right (dx = +90) -> onPrev
    fireEvent.touchStart(area, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 210, clientY: 202 }] });
    fireEvent.touchEnd(area, { touches: [] });
    expect(onPrev).toHaveBeenCalledTimes(1);
  });

  it("ignores vertical scrolls and iOS screen-edge swipes", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { getByTestId } = render(<Harness onPrev={onPrev} onNext={onNext} />);
    const area = getByTestId("area");

    // Vertical scroll
    fireEvent.touchStart(area, { touches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 210, clientY: 160 }] });
    fireEvent.touchEnd(area, { touches: [] });

    // Edge swipe (starts at x=8 < 20)
    fireEvent.touchStart(area, { touches: [{ clientX: 8, clientY: 200 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(area, { touches: [] });

    expect(onPrev).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("calls preventDefault on locked horizontal single-finger swipe to suppress ghost clicks", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { getByTestId } = render(<Harness onPrev={onPrev} onNext={onNext} />);
    const area = getByTestId("area");

    fireEvent.touchStart(area, { touches: [{ clientX: 260, clientY: 200 }] });
    const moveEv = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEv, "touches", { value: [{ clientX: 160, clientY: 204 }] });
    area.dispatchEvent(moveEv);
    expect(moveEv.defaultPrevented).toBe(true);

    const endEv = new Event("touchend", { bubbles: true, cancelable: true });
    Object.defineProperty(endEv, "touches", { value: [] });
    area.dispatchEvent(endEv);
    expect(endEv.defaultPrevented).toBe(true);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("triggers on instant two-finger horizontal swipe even when first finger lifts first", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { getByTestId } = render(<Harness onPrev={onPrev} onNext={onNext} />);
    const area = getByTestId("area");

    fireEvent.touchStart(area, {
      touches: [
        { clientX: 220, clientY: 200 },
        { clientX: 260, clientY: 210 },
      ],
    });
    fireEvent.touchMove(area, {
      touches: [
        { clientX: 150, clientY: 202 },
        { clientX: 190, clientY: 212 },
      ],
    });
    // First finger lifts while second is still touching
    fireEvent.touchEnd(area, { touches: [{ clientX: 190, clientY: 212 }] });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("triggers onTwoFingerUp and onTwoFingerDown on parallel two-finger vertical swipes", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onTwoFingerUp = vi.fn();
    const onTwoFingerDown = vi.fn();
    const { getByTestId } = render(
      <Harness
        onPrev={onPrev}
        onNext={onNext}
        onTwoFingerUp={onTwoFingerUp}
        onTwoFingerDown={onTwoFingerDown}
      />,
    );
    const area = getByTestId("area");

    // Two-finger swipe UP (dy = -80)
    fireEvent.touchStart(area, {
      touches: [
        { clientX: 160, clientY: 320 },
        { clientX: 220, clientY: 325 },
      ],
    });
    fireEvent.touchMove(area, {
      touches: [
        { clientX: 162, clientY: 240 },
        { clientX: 222, clientY: 245 },
      ],
    });
    expect(area.dataset.dir).toBe("up");
    fireEvent.touchEnd(area, { touches: [] });
    expect(onTwoFingerUp).toHaveBeenCalledTimes(1);
    expect(onTwoFingerDown).not.toHaveBeenCalled();

    // Two-finger swipe DOWN (dy = +80)
    fireEvent.touchStart(area, {
      touches: [
        { clientX: 160, clientY: 200 },
        { clientX: 220, clientY: 205 },
      ],
    });
    fireEvent.touchMove(area, {
      touches: [
        { clientX: 158, clientY: 280 },
        { clientX: 218, clientY: 285 },
      ],
    });
    expect(area.dataset.dir).toBe("down");
    fireEvent.touchEnd(area, { touches: [] });
    expect(onTwoFingerDown).toHaveBeenCalledTimes(1);
  });

  it("ignores two-finger pinch zoom so it never misfires vertical actions", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onTwoFingerUp = vi.fn();
    const onTwoFingerDown = vi.fn();
    const { getByTestId } = render(
      <Harness
        onPrev={onPrev}
        onNext={onNext}
        onTwoFingerUp={onTwoFingerUp}
        onTwoFingerDown={onTwoFingerDown}
      />,
    );
    const area = getByTestId("area");

    fireEvent.touchStart(area, {
      touches: [
        { clientX: 180, clientY: 260 },
        { clientX: 210, clientY: 260 },
      ],
    });
    // Spread fingers wide (dist grows from 30 to 160) while moving up
    fireEvent.touchMove(area, {
      touches: [
        { clientX: 115, clientY: 180 },
        { clientX: 275, clientY: 180 },
      ],
    });
    fireEvent.touchEnd(area, { touches: [] });
    expect(onTwoFingerUp).not.toHaveBeenCalled();
    expect(onTwoFingerDown).not.toHaveBeenCalled();
  });
});
