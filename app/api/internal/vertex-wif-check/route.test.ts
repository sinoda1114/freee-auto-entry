import { afterEach, describe, expect, it, vi } from "vitest";

describe("POST /api/internal/vertex-wif-check", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 404 when VERCEL_ENV is unset even when the check token is set", async () => {
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/vertex-wif-check", {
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
      new Request("http://localhost/api/internal/vertex-wif-check", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(404);
  });
});
