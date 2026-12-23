import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, setAutonomiaSessionExpiredHandler } from "./api";

// apiFetch 的 401 會話失效通知：開發者 API 的 401 必須觸發 handler
// （SessionProvider 清除登入狀態、登入牆導向 /login），而 /auth/* 的 401
// 屬正常協定行為（登入失敗、未登入探測）不得觸發。

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  setAutonomiaSessionExpiredHandler(null);
  vi.unstubAllGlobals();
});

describe("apiFetch session-expired notification", () => {
  it("notifies the handler on a developer API 401", async () => {
    const expired = vi.fn();
    setAutonomiaSessionExpiredHandler(expired);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(401, { error: "Authentication required.", code: "authentication_required" }),
      ),
    );

    const response = await apiFetch("/ai/developer/keys");
    expect(response.status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("does not notify for /auth/* 401 responses (protocol-level auth flow)", async () => {
    const expired = vi.fn();
    setAutonomiaSessionExpiredHandler(expired);
    // node 環境無 document；POST 路徑的 CSRF 預讀需要空 cookie jar。
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(401, { error: "Email or password is incorrect.", code: "invalid_credentials" }),
      ),
    );

    const login = await apiFetch("/auth/login", { method: "POST", body: "{}" });
    const me = await apiFetch("/auth/me");
    expect(login.status).toBe(401);
    expect(me.status).toBe(401);
    expect(expired).not.toHaveBeenCalled();
  });

  it("does not notify on successful or other-status responses", async () => {
    const expired = vi.fn();
    setAutonomiaSessionExpiredHandler(expired);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { keys: [] }))
        .mockResolvedValueOnce(
          jsonResponse(429, { error: "Too many requests.", code: "rate_limit_exceeded" }),
        ),
    );

    expect((await apiFetch("/ai/developer/keys")).status).toBe(200);
    expect((await apiFetch("/ai/developer/logs")).status).toBe(429);
    expect(expired).not.toHaveBeenCalled();
  });

  it("tolerates concurrent 401s with an idempotent handler and unregistered state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(401, { error: "Authentication required.", code: "authentication_required" }),
      ),
    );
    // 未註冊 handler 時不得拋錯。
    await expect(apiFetch("/ai/developer/keys")).resolves.toHaveProperty("status", 401);

    const expired = vi.fn();
    setAutonomiaSessionExpiredHandler(expired);
    await Promise.all([apiFetch("/ai/developer/keys"), apiFetch("/ai/developer/usage/summary")]);
    expect(expired).toHaveBeenCalledTimes(2);
  });
});
