import { homedir } from "node:os";

import {
  asJsonBoolean,
  asJsonNumber,
  asJsonString,
  parseJson,
  parseJsonObject,
  type JsonObject,
  type JsonValue,
} from "../web/src/lib/json.ts";
import { findTool } from "./tools.ts";

const TSK_TIMEOUT_MS = 10_000;
const TSK_MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_STATUSES = new Set(["open", "ready", "started", "blocked", "review", "done"]);
const ALLOWED_CHECK_STATES = new Set(["open", "passed", "failed"]);

export interface TskExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type TskRunner = (args: readonly string[]) => Promise<TskExecResult>;

interface TskApiBody {
  readonly ok: boolean;
  readonly error?: string;
  readonly tasks?: readonly JsonValue[];
  readonly task?: JsonValue | null;
  readonly ts?: number;
}

interface CliError {
  readonly status: number;
  readonly error: string;
}

async function defaultTskRunner(args: readonly string[]): Promise<TskExecResult> {
  const bin = findTool("tsk", process.env, homedir());
  if (bin === null) {
    return { exitCode: 127, stdout: "", stderr: "tsk binary not found" };
  }
  const proc = Bun.spawn([bin, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill("SIGKILL");
    } catch {
      // already exited
    }
  }, TSK_TIMEOUT_MS);
  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (timedOut) {
      return { exitCode: 124, stdout, stderr: "tsk timed out" };
    }
    return { exitCode, stdout, stderr };
  } finally {
    clearTimeout(timer);
  }
}

function jsonResponse(body: TskApiBody, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function parseTaskNumber(raw: string): number | null {
  if (!/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function readJsonBody(req: Request): Promise<{ ok: true; obj: JsonObject } | { ok: false; status: number; error: string }> {
  try {
    const raw = await req.text();
    if (raw.length > TSK_MAX_BODY_BYTES) {
      return { ok: false, status: 413, error: "request body too large" };
    }
    const obj = parseJsonObject(raw);
    if (obj === undefined) return { ok: false, status: 400, error: "invalid JSON body" };
    return { ok: true, obj };
  } catch {
    return { ok: false, status: 400, error: "invalid JSON body" };
  }
}

function parseCliError(res: TskExecResult): CliError {
  if (res.exitCode === 127) return { status: 503, error: "tsk is not installed on this machine" };
  if (res.exitCode === 124) return { status: 504, error: "tsk timed out" };
  const msg = (res.stderr.trim() || res.stdout.trim() || `tsk exited with code ${res.exitCode}`).slice(0, 400);
  if (msg.includes("unknown-task")) return { status: 404, error: msg };
  return { status: 400, error: msg };
}

const DETAIL_ROUTE = /^\/api\/tsk\/(\d+)$/;
const ACTION_ROUTE = /^\/api\/tsk\/(\d+)\/(status|reply|step|check)$/;

export function isTskRoute(pathname: string): boolean {
  return pathname === "/api/tsk" || DETAIL_ROUTE.test(pathname) || ACTION_ROUTE.test(pathname);
}

export async function handleTskRoute(
  req: Request,
  url: URL,
  gate: (level: "read" | "write") => Response | null,
  run: TskRunner = defaultTskRunner,
): Promise<Response | null> {
  const { pathname } = url;
  if (!isTskRoute(pathname)) return null;

  // GET /api/tsk — list all live tasks (or ?done=1 for done tasks)
  if (pathname === "/api/tsk" && req.method === "GET") {
    const denied = gate("read");
    if (denied) return denied;
    const args = ["list", "--all", "--json"];
    if (url.searchParams.get("done") === "1") args.splice(2, 0, "--done");
    const res = await run(args);
    if (res.exitCode !== 0) {
      const err = parseCliError(res);
      return jsonResponse({ ok: false, error: err.error }, err.status);
    }
    const parsed = parseJson(res.stdout);
    if (parsed === undefined) {
      return jsonResponse({ ok: false, error: "failed to parse tsk list output" }, 502);
    }
    return jsonResponse({ ok: true, tasks: Array.isArray(parsed) ? parsed : [], ts: Date.now() });
  }

  // POST /api/tsk — create a new task
  if (pathname === "/api/tsk" && req.method === "POST") {
    const denied = gate("write");
    if (denied) return denied;
    const body = await readJsonBody(req);
    if (!body.ok) return jsonResponse({ ok: false, error: body.error }, body.status);
    const title = (asJsonString(body.obj.title) ?? "").trim();
    if (title === "") return jsonResponse({ ok: false, error: "title is required" }, 400);
    const args = ["add", `--title=${title}`, "--desk", "--json"];
    const notes = (asJsonString(body.obj.notes) ?? "").trim();
    if (notes !== "") args.push(`--notes=${notes}`);
    const thread = (asJsonString(body.obj.thread) ?? "").trim();
    if (thread !== "") args.push(`--thread=${thread}`);
    const res = await run(args);
    if (res.exitCode !== 0) {
      const err = parseCliError(res);
      return jsonResponse({ ok: false, error: err.error }, err.status);
    }
    const created = parseJson(res.stdout);
    if (created !== undefined) return jsonResponse({ ok: true, task: created }, 201);
    return jsonResponse({ ok: true }, 201);
  }

  // GET /api/tsk/:number — one task in full (notes, steps, block, review)
  const detailMatch = DETAIL_ROUTE.exec(pathname);
  if (detailMatch !== null && req.method === "GET") {
    const denied = gate("read");
    if (denied) return denied;
    const num = parseTaskNumber(detailMatch[1]!);
    if (num === null) return jsonResponse({ ok: false, error: "invalid task number" }, 400);
    const res = await run(["list", String(num), "--json"]);
    if (res.exitCode !== 0) {
      const err = parseCliError(res);
      return jsonResponse({ ok: false, error: err.error }, err.status);
    }
    const parsed = parseJson(res.stdout);
    if (parsed === undefined) {
      return jsonResponse({ ok: false, error: "failed to parse tsk detail output" }, 502);
    }
    const task = Array.isArray(parsed) ? parsed[0] ?? null : parsed;
    if (task === null) return jsonResponse({ ok: false, error: "task not found" }, 404);
    return jsonResponse({ ok: true, task });
  }

  // POST /api/tsk/:number/(status|reply|step|check)
  const actionMatch = ACTION_ROUTE.exec(pathname);
  if (actionMatch !== null && req.method === "POST") {
    const denied = gate("write");
    if (denied) return denied;
    const num = parseTaskNumber(actionMatch[1]!);
    if (num === null) return jsonResponse({ ok: false, error: "invalid task number" }, 400);
    const action = actionMatch[2]!;
    const body = await readJsonBody(req);
    if (!body.ok) return jsonResponse({ ok: false, error: body.error }, body.status);

    let args: string[];
    if (action === "status") {
      const status = (asJsonString(body.obj.status) ?? "").trim();
      if (!ALLOWED_STATUSES.has(status)) {
        return jsonResponse({ ok: false, error: `unsupported status: ${status}` }, 400);
      }
      args = ["status", String(num), status];
      if (status === "started") args.push("--no-dispatch");
    } else if (action === "reply") {
      const text = (asJsonString(body.obj.text) ?? "").trim();
      if (text === "") return jsonResponse({ ok: false, error: "reply text is required" }, 400);
      args = ["reply", String(num)];
      if (asJsonBoolean(body.obj.send) === true) args.push("--send");
      args.push("--", text);
    } else if (action === "step") {
      const shortId = (asJsonString(body.obj.shortId) ?? "").trim();
      const addText = (asJsonString(body.obj.add) ?? "").trim();
      if (shortId !== "") {
        if (!/^[a-zA-Z0-9_-]{1,36}$/.test(shortId)) {
          return jsonResponse({ ok: false, error: "invalid step id" }, 400);
        }
        args = ["steps", String(num), "toggle", shortId];
      } else if (addText !== "") {
        args = ["steps", String(num), "add", "--", addText];
      } else {
        return jsonResponse({ ok: false, error: "shortId or add text is required" }, 400);
      }
    } else if (action === "check") {
      const index = asJsonNumber(body.obj.index) ?? Number.NaN;
      const state = (asJsonString(body.obj.state) ?? "").trim();
      if (!Number.isInteger(index) || index < 1) {
        return jsonResponse({ ok: false, error: "valid 1-based check index is required" }, 400);
      }
      if (!ALLOWED_CHECK_STATES.has(state)) {
        return jsonResponse({ ok: false, error: `unsupported check state: ${state}` }, 400);
      }
      args = ["checks", String(num), "set", String(index), state];
    } else {
      return null;
    }

    const res = await run(args);
    if (res.exitCode !== 0) {
      const err = parseCliError(res);
      return jsonResponse({ ok: false, error: err.error }, err.status);
    }
    const updated = await run(["list", String(num), "--json"]);
    if (updated.exitCode === 0) {
      const parsed = parseJson(updated.stdout);
      if (parsed !== undefined) {
        const task = Array.isArray(parsed) ? parsed[0] ?? null : parsed;
        return jsonResponse({ ok: true, task });
      }
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: false, error: "method not allowed" }, 405);
}
