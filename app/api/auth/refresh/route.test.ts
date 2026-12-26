import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSessionMock = vi.fn();
const refreshAccessTokenMock = vi.fn();

vi.mock("@/lib/session", () => ({
  getSession: () => getSessionMock(),
}));
vi.mock("@/lib/freee/config", () => ({
  getFreeeOAuthConfig: () => ({
    clientId: "client-1",
    clientSecret: "secret-1",
    redirectUri: "https://example.test/api/auth/callback/freee",
  }),
}));
vi.mock("@/lib/freee/oauth", () => ({
  refreshAccessToken: (...args: unknown[]) => refreshAccessTokenMock(...args),
}));

import { GET } from "./route";

function expiredSessionFor(companyId: string) {
  return {
    accessToken: "expired-token",
    refreshToken: "refresh-1",
    companyId,
    expiresAt: Date.now() - 1000,
    save: vi.fn().mockResolvedValue(undefined),
  };
}

describe("token refresh route company allowlist", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("FREEE_ALLOWED_COMPANY_IDS", "11040830,11122591");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("does not refresh the token of a company outside the allowlist", async () => {
    const session = expiredSessionFor("999");
    getSessionMock.mockResolvedValue(session);

    const response = await GET(
      new Request("https://example.test/api/auth/refresh?returnTo=/expenses"),
    );

    expect(response.headers.get("location")).toBe("https://example.test/");
    expect(refreshAccessTokenMock).not.toHaveBeenCalled();
    expect(session.save).not.toHaveBeenCalled();
    expect(session.accessToken).toBe("expired-token");
  });

  it("refreshes the token of an allowed company and returns to the page", async () => {
    const session = expiredSessionFor("11040830");
    getSessionMock.mockResolvedValue(session);
    refreshAccessTokenMock.mockResolvedValue({
      access_token: "new-token",
      refresh_token: "new-refresh",
      expires_in: 21600,
      company_id: "11040830",
    });

    const response = await GET(
      new Request("https://example.test/api/auth/refresh?returnTo=/expenses"),
    );

    expect(response.headers.get("location")).toBe(
      "https://example.test/expenses",
    );
    expect(session.accessToken).toBe("new-token");
    expect(session.save).toHaveBeenCalledTimes(1);
  });
});

describe("token refresh route return destination", () => {
  function sessionExpiringAt(expiresAt: number) {
    return { ...expiredSessionFor("999"), expiresAt };
  }

  async function locationFor(returnTo: string): Promise<string | null> {
    const response = await GET(
      new Request(
        `https://example.test/api/auth/refresh?returnTo=${encodeURIComponent(returnTo)}`,
      ),
    );
    return response.headers.get("location");
  }

  beforeEach(() => {
    vi.stubEnv("FREEE_ALLOWED_COMPANY_IDS", "999");
    getSessionMock.mockResolvedValue(sessionExpiringAt(Date.now() + 60_000));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it.each(["/\\evil.example", "/\t/evil.example", "//evil.example"])(
    "never redirects a signed-in user to another site: %j",
    async (returnTo) => {
      expect(await locationFor(returnTo)).toBe("https://example.test/");
    },
  );

  it("returns to the requested page with its query", async () => {
    expect(await locationFor("/expenses/suica?p=abc")).toBe(
      "https://example.test/expenses/suica?p=abc",
    );
  });

  it("keeps the requested page through re-login when the refresh fails", async () => {
    getSessionMock.mockResolvedValue(sessionExpiringAt(Date.now() - 1));
    refreshAccessTokenMock.mockRejectedValue(new Error("invalid_grant"));

    expect(await locationFor("/expenses/suica?p=abc")).toBe(
      "https://example.test/api/auth/login?returnTo=%2Fexpenses%2Fsuica%3Fp%3Dabc",
    );
  });
});
