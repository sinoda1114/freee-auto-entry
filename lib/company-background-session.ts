import { isSessionAuthenticated, type SessionData } from "@/lib/session";
import {
  companyBackgroundTone,
  type CompanyBackgroundTone,
} from "@/lib/company-background";

/** 未認証なら既存の既定色。期限切れでもセッションに残った事業所 ID は使わない。 */
export function companyBackgroundToneForSession(
  session: SessionData,
): CompanyBackgroundTone {
  if (!isSessionAuthenticated(session)) {
    return "default";
  }
  return companyBackgroundTone(session.companyId);
}
