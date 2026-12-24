import { describe, expect, it } from "vitest";
import { companyBackgroundTone } from "./company-background";
import { companyBackgroundToneForSession } from "./company-background-session";

describe("companyBackgroundTone", () => {
  it("keeps Waalsforce on the default background tone", () => {
    expect(companyBackgroundTone("11122591")).toBe("default");
  });

  it("maps Shinoda IT to the shinoda background tone", () => {
    expect(companyBackgroundTone("11040830")).toBe("shinoda");
    expect(companyBackgroundTone(11040830)).toBe("shinoda");
  });

  it("keeps an unknown companyId on the default background tone", () => {
    expect(companyBackgroundTone("99999999")).toBe("default");
  });

  it("keeps a missing or empty companyId on the default background tone", () => {
    expect(companyBackgroundTone(undefined)).toBe("default");
    expect(companyBackgroundTone("")).toBe("default");
  });

  it("does not decide from display names", () => {
    expect(companyBackgroundTone("株式会社Waalsforce")).toBe("default");
    expect(companyBackgroundTone("篠田 ITサービス")).toBe("default");
  });
});

describe("companyBackgroundToneForSession", () => {
  it("keeps Shinoda tone while the session is authenticated", () => {
    expect(
      companyBackgroundToneForSession({
        accessToken: "token",
        expiresAt: Date.now() + 60_000,
        companyId: "11040830",
      }),
    ).toBe("shinoda");
  });

  it("returns default when auth expired even if Shinoda companyId remains", () => {
    expect(
      companyBackgroundToneForSession({
        accessToken: "token",
        expiresAt: Date.now() - 1000,
        companyId: "11040830",
      }),
    ).toBe("default");
  });

  it("returns default when there is no access token even if Shinoda companyId remains", () => {
    expect(
      companyBackgroundToneForSession({
        companyId: "11040830",
      }),
    ).toBe("default");
  });
});
