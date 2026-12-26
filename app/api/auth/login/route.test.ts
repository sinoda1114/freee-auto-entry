import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import type { SessionData } from "@/lib/session";

const store = new Map<string, string>();
const cookieStore = {
  get: (name: string) => {
    const value = store.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set: (name: string, value: string) => {
    store.set(name, value);
  },
};
const sessionOptions = {
  password: "login-route-test-secret-32-chars-min",
  cookieName: "session",
};
const readSession = () =>
  getIronSession<SessionData>(cookieStore as never, sessionOptions);

vi.mock("@/lib/session", () => ({ getSession: () => readSession() }));
vi.mock("@/lib/auth/canonical-site", () => ({
  canonicalRedirectUrl: () => null,
}));
vi.mock("@/lib/freee/config", () => ({
  getFreeeOAuthConfig: () => ({
    clientId: "client-1",
    clientSecret: "secret-1",
    redirectUri: "https://example.test/api/auth/callback/freee",
  }),
}));

import { GET } from "./route";

async function login(returnTo: string) {
  return GET(
    new NextRequest(
      `https://example.test/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`,
    ),
  );
}

describe("GET /api/auth/login", () => {
  beforeEach(() => {
    store.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("remembers the page to return to", async () => {
    await login("/expenses/suica?p=abc");

    expect((await readSession()).oauthReturnTo).toBe("/expenses/suica?p=abc");
  });

  it("still reaches freee when the return page is too long for a cookie", async () => {
    const response = await login(`/expenses/suica?p=${"a".repeat(6000)}`);

    expect(response.headers.get("location")).toContain("freee.co.jp");
    const session = await readSession();
    expect(session.oauthState).toBeTruthy();
    expect(session.oauthReturnTo).toBeUndefined();
  });
});
