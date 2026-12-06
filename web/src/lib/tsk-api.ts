import { mounted } from "./base-path";
import { authHeader } from "./pairing";

export type TskStatus = "open" | "ready" | "started" | "blocked" | "review" | "done";
export type TskCheckState = "open" | "passed" | "failed";

export interface TskStep {
  readonly id: string;
  readonly short_id?: string;
  readonly text: string;
  readonly done: boolean;
}

export interface TskBlockReply {
  readonly at?: unknown;
  readonly by?: string;
  readonly text: string;
}

export interface TskBlock {
  readonly why?: string | null;
  readonly needs?: string | null;
  readonly options?: readonly string[];
  readonly on?: string | null;
  readonly replies?: readonly TskBlockReply[];
}

export interface TskReviewCheck {
  readonly text: string;
  readonly state: TskCheckState;
}

export interface TskReview {
  readonly round?: number;
  readonly done?: string | null;
  readonly checks?: readonly TskReviewCheck[];
  readonly next?: string | null;
  readonly on?: string | null;
  readonly feedback?: readonly { readonly text: string; readonly by?: string }[];
}

export interface TskTask {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly status: TskStatus;
  readonly project: string | null;
  readonly thread: string | null;
  readonly assignee: string | null;
  readonly due?: string | null;
  readonly notes?: string | null;
  readonly steps?: readonly TskStep[];
  readonly steps_done?: number;
  readonly steps_total?: number;
  readonly block?: TskBlock | null;
  readonly review?: TskReview | null;
}

interface TskApiEnvelope {
  readonly ok?: boolean;
  readonly error?: string;
  readonly tasks?: TskTask[];
  readonly task?: TskTask | null;
}

async function tskFetch(path: string, init?: RequestInit): Promise<TskApiEnvelope> {
  const headers = new Headers(init?.headers);
  headers.set("X-Requested-With", "XMLHttpRequest");
  for (const [key, value] of Object.entries(authHeader())) {
    if (!headers.has(key)) headers.set(key, value);
  }
  if (init?.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(mounted(path), {
    ...init,
    headers,
    credentials: "same-origin",
    redirect: "manual",
  });
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
    throw new Error("Sign-in required");
  }
  const text = await res.text();
  let parsed: TskApiEnvelope = {};
  try {
    // SAFETY: /api/tsk returns the JSON envelope serialized by bridge/tsk.ts.
    parsed = JSON.parse(text) as TskApiEnvelope;
  } catch {
    if (!res.ok) throw new Error(text.trim() || `HTTP ${res.status}`);
  }
  if (!res.ok || parsed.ok === false) {
    throw new Error(parsed.error ?? `HTTP ${res.status}`);
  }
  return parsed;
}

export async function fetchTskList(done = false, signal?: AbortSignal): Promise<TskTask[]> {
  const qs = done ? "?done=1" : "";
  const data = await tskFetch(`/api/tsk${qs}`, { method: "GET", signal });
  return Array.isArray(data.tasks) ? data.tasks : [];
}

export async function fetchTskDetail(number: number, signal?: AbortSignal): Promise<TskTask | null> {
  const data = await tskFetch(`/api/tsk/${number}`, { method: "GET", signal });
  return data.task ?? null;
}

export async function createTskTask(title: string, notes?: string): Promise<TskTask | null> {
  const data = await tskFetch("/api/tsk", {
    method: "POST",
    body: JSON.stringify({ title, notes }),
  });
  return data.task ?? null;
}

export async function setTskStatus(number: number, status: TskStatus): Promise<TskTask | null> {
  const data = await tskFetch(`/api/tsk/${number}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  return data.task ?? null;
}

export async function replyTskTask(number: number, text: string, send = false): Promise<TskTask | null> {
  const data = await tskFetch(`/api/tsk/${number}/reply`, {
    method: "POST",
    body: JSON.stringify({ text, send }),
  });
  return data.task ?? null;
}

export async function toggleTskStep(number: number, shortId: string): Promise<TskTask | null> {
  const data = await tskFetch(`/api/tsk/${number}/step`, {
    method: "POST",
    body: JSON.stringify({ shortId }),
  });
  return data.task ?? null;
}

export async function setTskCheck(number: number, index: number, state: TskCheckState): Promise<TskTask | null> {
  const data = await tskFetch(`/api/tsk/${number}/check`, {
    method: "POST",
    body: JSON.stringify({ index, state }),
  });
  return data.task ?? null;
}

/** Order tasks actionable-first: blocked/review (needs you) -> started -> ready -> open -> done. */
export function sortTskActionableFirst(tasks: readonly TskTask[]): TskTask[] {
  const rank = {
    blocked: 0,
    review: 1,
    started: 2,
    ready: 3,
    open: 4,
    done: 5,
  } as const satisfies Record<TskStatus, number>;
  return tasks.toSorted((a, b) => {
    const d = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    if (d !== 0) return d;
    return b.number - a.number;
  });
}
