import { isSessionAuthenticated, type SessionData } from "@/lib/session";

export type CompanyBackgroundTone = "default" | "shinoda";

/** 会社切替と同じ companyId。表示名では判定しない。11122591 は株式会社Waalsforce。 */
const WAALSFORCE_COMPANY_ID = "11122591";
/** 11040830 は篠田 ITサービス。E2E bootstrap と company.test.ts の対応と同じ。 */
const SHINODA_IT_COMPANY_ID = "11040830";

const COMPANY_BACKGROUND_TONES: Readonly<
  Record<string, CompanyBackgroundTone>
> = {
  [WAALSFORCE_COMPANY_ID]: "default",
  [SHINODA_IT_COMPANY_ID]: "shinoda",
};

export function companyBackgroundTone(
  companyId: string | number | undefined,
): CompanyBackgroundTone {
  if (companyId === undefined || companyId === "") {
    return "default";
  }
  return COMPANY_BACKGROUND_TONES[String(companyId)] ?? "default";
}

/** 未認証なら既存の既定色。期限切れでもセッションに残った事業所 ID は使わない。 */
export function companyBackgroundToneForSession(
  session: SessionData,
): CompanyBackgroundTone {
  if (!isSessionAuthenticated(session)) {
    return "default";
  }
  return companyBackgroundTone(session.companyId);
}
