import { render, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { useSimpleSwipe } from "./use-simple-swipe";

function Harness({
  canPrev = true,
  canNext = true,
  onPrev,
  onNext,
}: {
  canPrev?: boolean;
  canNext?: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const preview = useSimpleSwipe(ref, { canPrev, canNext, onPrev, onNext });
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
});
