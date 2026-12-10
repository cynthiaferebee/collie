import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MinimalPaneUsageStrip } from "./minimal-pane-controls";

describe("MinimalPaneUsageStrip", () => {
  it("renders nothing when usage is absent or carries only cost", () => {
    expect(render(<MinimalPaneUsageStrip usage={undefined} />).container.innerHTML).toBe("");
    expect(render(<MinimalPaneUsageStrip usage={{ cost: 1.42 }} />).container.innerHTML).toBe("");
  });

  it("shows context percentage, token count, and fill bar while omitting cost", () => {
    const { container } = render(
      <MinimalPaneUsageStrip
        usage={{
          context: 34.4,
          contextTokens: 344_000,
          cost: 2.75,
        }}
      />,
    );
    const ctx = container.querySelector("[data-slot='minimal-usage-context']");
    expect(ctx?.textContent).toBe("Context34%344k");
    expect(container.querySelector("[data-slot='minimal-usage-bar']")).not.toBeNull();
    expect(container.textContent).not.toContain("$2.75");
  });

  it("shows raw context tokens without a progress bar when no window percent is known", () => {
    const { container } = render(<MinimalPaneUsageStrip usage={{ contextTokens: 222_000 }} />);
    const ctx = container.querySelector("[data-slot='minimal-usage-context']");
    expect(ctx?.textContent).toBe("Context222k");
    expect(container.querySelector("[data-slot='minimal-usage-bar']")).toBeNull();
  });

  it("renders subscription limits alongside context and marks readings hot at 80% or above", () => {
    const { container } = render(
      <MinimalPaneUsageStrip
        usage={{
          context: 84,
          contextTokens: 840_000,
          limits: [
            { window: "5h", used: 42 },
            { window: "7d", used: 79.6 },
            { window: "7d:opus", used: 18, label: "Opus" },
          ],
          cost: 0.99,
        }}
      />,
    );

    const hotCtx = container.querySelector("[data-slot='minimal-usage-context'] [data-hot='true']");
    expect(hotCtx?.textContent).toBe("84%");

    const fiveH = container.querySelector("[data-limit='5h']");
    expect(fiveH?.textContent).toBe("5h42%");
    expect(fiveH?.getAttribute("data-hot")).toBeNull();

    const sevenD = container.querySelector("[data-limit='7d']");
    expect(sevenD?.textContent).toBe("7d80%");
    expect(sevenD?.getAttribute("data-hot")).toBe("true");

    const scoped = container.querySelector("[data-limit='7d:opus']");
    expect(scoped?.textContent).toBe("7d Opus18%");
    expect(container.textContent).not.toContain("$0.99");
  });

  it("renders limits cleanly even when context is unreported", () => {
    const { container } = render(
      <MinimalPaneUsageStrip
        usage={{
          limits: [{ window: "5h", used: 12 }],
        }}
      />,
    );
    expect(container.querySelector("[data-slot='minimal-usage-context']")).toBeNull();
    expect(container.querySelector("[data-slot='minimal-usage-bar']")).toBeNull();
    expect(container.querySelector("[data-limit='5h']")?.textContent).toBe("5h12%");
  });
});
