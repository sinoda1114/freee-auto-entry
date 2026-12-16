import { describe, expect, it } from "vitest";
import { isCompanyAllowed, parseCompanyAllowlist } from "./company-allowlist";

describe("company allowlist", () => {
  it("allows only the listed companies", () => {
    const allowlist = parseCompanyAllowlist({
      FREEE_ALLOWED_COMPANY_IDS: " 11040830, 11122591 ",
      VERCEL_ENV: "production",
    });

    expect(isCompanyAllowed("11040830", allowlist)).toBe(true);
    expect(isCompanyAllowed(11122591, allowlist)).toBe(true);
    expect(isCompanyAllowed("99999999", allowlist)).toBe(false);
    expect(isCompanyAllowed(undefined, allowlist)).toBe(false);
  });

  it("denies every company on Vercel when the env is missing or empty", () => {
    for (const raw of [undefined, "", " , ", "abc"]) {
      const allowlist = parseCompanyAllowlist({
        FREEE_ALLOWED_COMPANY_IDS: raw,
        VERCEL_ENV: "preview",
      });
      expect(isCompanyAllowed("11040830", allowlist)).toBe(false);
    }
  });

  it("allows every company off Vercel when the env is missing", () => {
    const allowlist = parseCompanyAllowlist({});
    expect(isCompanyAllowed("99999999", allowlist)).toBe(true);
    expect(isCompanyAllowed(undefined, allowlist)).toBe(true);
  });

  it("denies every company off Vercel when the env is set but has no valid ID", () => {
    for (const raw of ["abc", " , ", "11040830a"]) {
      const allowlist = parseCompanyAllowlist({ FREEE_ALLOWED_COMPANY_IDS: raw });
      expect(isCompanyAllowed("99999999", allowlist)).toBe(false);
      expect(isCompanyAllowed("11040830", allowlist)).toBe(false);
    }
  });

  it("still enforces the list off Vercel when the env is set", () => {
    const allowlist = parseCompanyAllowlist({
      FREEE_ALLOWED_COMPANY_IDS: "11040830",
    });
    expect(isCompanyAllowed("99999999", allowlist)).toBe(false);
  });
});
