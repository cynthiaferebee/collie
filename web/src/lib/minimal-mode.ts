import { useSyncExternalStore } from "react";

const MINIMAL_MODE_KEY = "collie:minimal-mode:v1";
const MINIMAL_PANE_VIEW_KEY = "collie:minimal-pane-view:v1";

export type MinimalPaneViewMode = "chat" | "screen";

let minimalMode = loadMinimalMode();
let paneViewMode = loadPaneViewMode();

const modeListeners = new Set<() => void>();
const viewListeners = new Set<() => void>();

function loadMinimalMode(): boolean {
  try {
    const raw = localStorage.getItem(MINIMAL_MODE_KEY);
    // Default ON in this fork unless explicitly turned off.
    return raw !== "0";
  } catch {
    return true;
  }
}

function loadPaneViewMode(): MinimalPaneViewMode {
  try {
    return localStorage.getItem(MINIMAL_PANE_VIEW_KEY) === "screen" ? "screen" : "chat";
  } catch {
    return "chat";
  }
}

export function isMinimalMode(): boolean {
  return minimalMode;
}

export function setMinimalMode(on: boolean): void {
  if (minimalMode === on) return;
  minimalMode = on;
  try {
    localStorage.setItem(MINIMAL_MODE_KEY, on ? "1" : "0");
  } catch {
    // ignore storage restrictions
  }
  for (const fn of modeListeners) fn();
}

export function useMinimalMode(): boolean {
  return useSyncExternalStore(
    (cb) => {
      modeListeners.add(cb);
      return () => modeListeners.delete(cb);
    },
    () => minimalMode,
    () => minimalMode,
  );
}

export function getMinimalPaneViewMode(): MinimalPaneViewMode {
  return paneViewMode;
}

export function setMinimalPaneViewMode(mode: MinimalPaneViewMode): void {
  if (paneViewMode === mode) return;
  paneViewMode = mode;
  try {
    localStorage.setItem(MINIMAL_PANE_VIEW_KEY, mode);
  } catch {
    // ignore storage restrictions
  }
  for (const fn of viewListeners) fn();
}

export function useMinimalPaneViewMode(): MinimalPaneViewMode {
  return useSyncExternalStore(
    (cb) => {
      viewListeners.add(cb);
      return () => viewListeners.delete(cb);
    },
    () => paneViewMode,
    () => paneViewMode,
  );
}
