import { afterEach, describe, expect, it, vi } from "vitest";

import { __resetPairing, setDeviceToken } from "./pairing";
import { fetchTskList } from "./tsk-api";

describe("tsk-api auth header", () => {
  afterEach(() => {
    __resetPairing();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("attaches the paired device bearer token to /api/tsk requests", async () => {
    setDeviceToken("tok_test_123");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, tasks: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const tasks = await fetchTskList();
    expect(tasks).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer tok_test_123");
    expect(headers.get("x-requested-with")).toBe("XMLHttpRequest");
  });

  it("omits authorization header when no device token is stored", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, tasks: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await fetchTskList();
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBeNull();
  });
});
