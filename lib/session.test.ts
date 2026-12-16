import { afterEach, describe, expect, it, vi } from "vitest";
import { isSessionAuthenticated, type SessionData } from "./session";

describe("isSessionAuthenticated", () => {
  it("returns false when there is no access token", () => {
    const session: SessionData = {};
    expect(isSessionAuthenticated(session)).toBe(false);
  });

  it("returns false when the access token has expired", () => {
    const session: SessionData = {
      accessToken: "token",
      expiresAt: Date.now() - 1000,
    };
    expect(isSessionAuthenticated(session)).toBe(false);
  });

  it("returns true when the access token is present and not expired", () => {
    const session: SessionData = {
      accessToken: "token",
      expiresAt: Date.now() + 60_000,
    };
    expect(isSessionAuthenticated(session)).toBe(true);
  });

  describe("on Vercel with an allowlist", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("treats a session of another company as signed out", () => {
      vi.stubEnv("VERCEL_ENV", "production");
      vi.stubEnv("FREEE_ALLOWED_COMPANY_IDS", "11040830");
      const fresh = Date.now() + 60_000;

      expect(
        isSessionAuthenticated({
          accessToken: "token",
          expiresAt: fresh,
          companyId: "999",
        }),
      ).toBe(false);
      expect(
        isSessionAuthenticated({
          accessToken: "token",
          expiresAt: fresh,
          companyId: "11040830",
        }),
      ).toBe(true);
    });
  });
});
