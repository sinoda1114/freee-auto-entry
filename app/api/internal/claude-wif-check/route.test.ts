import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/claude", () => ({
  createClaudeTextMessage: vi.fn(),
}));

describe("POST /api/internal/claude-wif-check", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 404 when the check token is not configured", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/claude-wif-check", {
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns 401 when the bearer token does not match", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/claude-wif-check", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns the Claude reply when federation succeeds", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { createClaudeTextMessage } = await import("@/lib/ai/claude");
    vi.mocked(createClaudeTextMessage).mockResolvedValue({
      model: "claude-sonnet-5-6",
      text: "pong",
    });
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/claude-wif-check", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      model: "claude-sonnet-5-6",
      text: "pong",
    });
  });

  it("returns 404 when VERCEL_ENV is unset even when the check token is set", async () => {
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/claude-wif-check", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns 404 on production even when the check token is set", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/claude-wif-check", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(404);
  });
});
