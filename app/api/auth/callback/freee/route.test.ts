import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSessionMock = vi.fn();
const exchangeCodeForTokenMock = vi.fn();
const saveCompanyConnectionMock = vi.fn();

vi.mock("@/lib/session", () => ({
  getSession: () => getSessionMock(),
}));
vi.mock("@/lib/auth/canonical-site", () => ({
  getCanonicalSiteOrigin: () => "https://example.test",
  canonicalRedirectUrl: () => null,
}));
vi.mock("@/lib/freee/config", () => ({
  getFreeeOAuthConfig: () => ({
    clientId: "client-1",
    clientSecret: "secret-1",
    redirectUri: "https://example.test/api/auth/callback/freee",
  }),
}));
vi.mock("@/lib/freee/oauth", () => ({
  exchangeCodeForToken: (...args: unknown[]) =>
    exchangeCodeForTokenMock(...args),
  buildAuthorizeUrl: () => "https://accounts.secure.freee.co.jp/authorize",
}));
vi.mock("@/lib/freee/company", () => ({
  getCompanies: async () => [{ id: 11040830, name: "篠田 ITサービス" }],
}));
vi.mock("@/lib/freee/session-client", () => ({
  saveCompanyConnection: (...args: unknown[]) =>
    saveCompanyConnectionMock(...args),
}));

import { GET as login } from "../../login/route";
import { GET } from "./route";

function callbackRequest(state = "state-1"): NextRequest {
  return new NextRequest(
    `https://example.test/api/auth/callback/freee?code=code-1&state=${state}`,
  );
}

function tokenFor(companyId: string) {
  return {
    access_token: "access-1",
    refresh_token: "refresh-1",
    expires_in: 21600,
    company_id: companyId,
  };
}

describe("freee OAuth callback company allowlist", () => {
  beforeEach(() => {
    getSessionMock.mockResolvedValue({ oauthState: "state-1" });
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("FREEE_ALLOWED_COMPANY_IDS", "11040830,11122591");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("saves the session for an allowed company", async () => {
    exchangeCodeForTokenMock.mockResolvedValue(tokenFor("11040830"));

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe("https://example.test/");
    expect(saveCompanyConnectionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "11040830",
        companyName: "篠田 ITサービス",
      }),
    );
  });

  it("rejects another company without creating a session", async () => {
    exchangeCodeForTokenMock.mockResolvedValue(tokenFor("99999999"));

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://example.test/?authError=company_not_allowed",
    );
    expect(saveCompanyConnectionMock).not.toHaveBeenCalled();
  });

  it("returns to the original page after re-selecting an allowed company", async () => {
    const suicaPage = "/expenses/suica?p=statement-1";
    const session: Record<string, unknown> = {
      save: vi.fn().mockResolvedValue(undefined),
    };
    getSessionMock.mockResolvedValue(session);

    await login(
      new NextRequest(
        `https://example.test/api/auth/login?returnTo=${encodeURIComponent(suicaPage)}`,
      ),
    );
    exchangeCodeForTokenMock.mockResolvedValue(tokenFor("99999999"));
    const rejected = await GET(callbackRequest(session.oauthState as string));
    expect(rejected.headers.get("location")).toBe(
      "https://example.test/?authError=company_not_allowed",
    );

    await login(
      new NextRequest("https://example.test/api/auth/login?resume=1"),
    );
    exchangeCodeForTokenMock.mockResolvedValue(tokenFor("11040830"));
    const accepted = await GET(callbackRequest(session.oauthState as string));

    expect(accepted.headers.get("location")).toBe(
      `https://example.test${suicaPage}`,
    );
  });

  it("does not reuse an earlier return path on a plain login", async () => {
    const session: Record<string, unknown> = {
      oauthReturnTo: "/expenses/suica?p=statement-1",
      save: vi.fn().mockResolvedValue(undefined),
    };
    getSessionMock.mockResolvedValue(session);

    await login(new NextRequest("https://example.test/api/auth/login"));

    expect(session.oauthReturnTo).toBeUndefined();
  });

  it("rejects every company on Vercel when the allowlist env is missing", async () => {
    vi.stubEnv("FREEE_ALLOWED_COMPANY_IDS", "");
    exchangeCodeForTokenMock.mockResolvedValue(tokenFor("11040830"));

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://example.test/?authError=company_not_allowed",
    );
    expect(saveCompanyConnectionMock).not.toHaveBeenCalled();
  });
});
