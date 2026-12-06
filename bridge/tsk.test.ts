import { describe, expect, test } from "bun:test";

import { handleTskRoute, isTskRoute, type TskRunner } from "./tsk.ts";

const allowAll = () => null;
const denyWrites = (level: "read" | "write") => (level === "write" ? new Response("forbidden", { status: 403 }) : null);

describe("bridge/tsk", () => {
  test("matches only /api/tsk routes", () => {
    expect(isTskRoute("/api/tsk")).toBe(true);
    expect(isTskRoute("/api/tsk/42")).toBe(true);
    expect(isTskRoute("/api/tsk/42/status")).toBe(true);
    expect(isTskRoute("/api/tsk/42/reply")).toBe(true);
    expect(isTskRoute("/api/tsk/42/step")).toBe(true);
    expect(isTskRoute("/api/tsk/42/check")).toBe(true);
    expect(isTskRoute("/api/tsk/abc")).toBe(false);
    expect(isTskRoute("/api/snapshot")).toBe(false);
  });

  test("GET /api/tsk returns tasks from tsk list --all --json", async () => {
    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify([{ number: 7, title: "Test", status: "blocked" }]), stderr: "" };
    };
    const url = new URL("http://127.0.0.1/api/tsk");
    const res = await handleTskRoute(new Request(url), url, allowAll, runner);
    expect(res?.status).toBe(200);
    expect(calls).toEqual([["list", "--all", "--json"]]);
    // SAFETY: handleTskRoute always serializes TskApiBody JSON on 200.
    const body = (await res!.json()) as { ok: boolean; tasks: Array<{ number: number }> };
    expect(body.ok).toBe(true);
    expect(body.tasks[0]?.number).toBe(7);
  });

  test("POST /api/tsk enforces write gate and creates desk task", async () => {
    const url = new URL("http://127.0.0.1/api/tsk");
    const denied = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ title: "Buy milk" }) }),
      url,
      denyWrites,
    );
    expect(denied?.status).toBe(403);

    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify({ number: 99, title: "Buy milk", status: "open" }), stderr: "" };
    };
    const ok = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ title: "Buy milk" }) }),
      url,
      allowAll,
      runner,
    );
    expect(ok?.status).toBe(201);
    expect(calls).toEqual([["add", "--title=Buy milk", "--desk", "--json"]]);
  });

  test("POST /api/tsk/:n/status uses --no-dispatch for started and rejects bad status", async () => {
    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify([{ number: 12, status: "started" }]), stderr: "" };
    };
    const url = new URL("http://127.0.0.1/api/tsk/12/status");
    const ok = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ status: "started" }) }),
      url,
      allowAll,
      runner,
    );
    expect(ok?.status).toBe(200);
    expect(calls[0]).toEqual(["status", "12", "started", "--no-dispatch"]);

    const bad = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ status: "bogus" }) }),
      url,
      allowAll,
      runner,
    );
    expect(bad?.status).toBe(400);
  });

  test("POST /api/tsk/:n/reply terminates flags with -- before text", async () => {
    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify([{ number: 44, status: "blocked" }]), stderr: "" };
    };
    const url = new URL("http://127.0.0.1/api/tsk/44/reply");
    const ok = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ text: "--keep-it" }) }),
      url,
      allowAll,
      runner,
    );
    expect(ok?.status).toBe(200);
    expect(calls[0]).toEqual(["reply", "44", "--", "--keep-it"]);
  });

  test("POST /api/tsk/:n/step toggles shortId and validates format", async () => {
    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify([{ number: 52 }]), stderr: "" };
    };
    const url = new URL("http://127.0.0.1/api/tsk/52/step");
    const ok = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ shortId: "a3f" }) }),
      url,
      allowAll,
      runner,
    );
    expect(ok?.status).toBe(200);
    expect(calls[0]).toEqual(["steps", "52", "toggle", "a3f"]);
  });

  test("POST /api/tsk/:n/check sets check state", async () => {
    const calls: (readonly string[])[] = [];
    const runner: TskRunner = async (args) => {
      calls.push(args);
      return { exitCode: 0, stdout: JSON.stringify([{ number: 43 }]), stderr: "" };
    };
    const url = new URL("http://127.0.0.1/api/tsk/43/check");
    const ok = await handleTskRoute(
      new Request(url, { method: "POST", body: JSON.stringify({ index: 1, state: "passed" }) }),
      url,
      allowAll,
      runner,
    );
    expect(ok?.status).toBe(200);
    expect(calls[0]).toEqual(["checks", "43", "set", "1", "passed"]);
  });
});
