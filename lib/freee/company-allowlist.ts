/**
 * ログインと Gemini 利用を許す freee 事業所の許可リスト。
 * Vercel 上で env が無い・空のときは誰も許さない（fail closed）。
 * VERCEL_ENV が無い（ローカル・E2E）ときだけ、env 未設定なら全事業所を許す。
 * env に値があるのに有効な ID が1つも無いときは、設定ミスとみなしてどこでも誰も許さない。
 */
export type CompanyAllowlist =
  | { kind: "any" }
  | { kind: "only"; companyIds: ReadonlySet<string> };

export interface CompanyAllowlistEnv {
  FREEE_ALLOWED_COMPANY_IDS?: string;
  VERCEL_ENV?: string;
}

const COMPANY_ID_PATTERN = /^\d+$/;

export const COMPANY_NOT_ALLOWED_MESSAGE =
  "この freee 事業所ではご利用いただけません。利用を許可された事業所を選んで、もう一度「freeeと連携する」を押してください。";

export function parseCompanyAllowlist(env: CompanyAllowlistEnv): CompanyAllowlist {
  const raw = (env.FREEE_ALLOWED_COMPANY_IDS ?? "").trim();
  if (!raw && !env.VERCEL_ENV) {
    return { kind: "any" };
  }

  const companyIds = new Set(
    raw
      .split(",")
      .map((id) => id.trim())
      .filter((id) => COMPANY_ID_PATTERN.test(id)),
  );
  return { kind: "only", companyIds };
}

export function getCompanyAllowlist(): CompanyAllowlist {
  return parseCompanyAllowlist({
    FREEE_ALLOWED_COMPANY_IDS: process.env.FREEE_ALLOWED_COMPANY_IDS,
    VERCEL_ENV: process.env.VERCEL_ENV,
  });
}

export function isCompanyAllowed(
  companyId: string | number | undefined,
  allowlist: CompanyAllowlist = getCompanyAllowlist(),
): boolean {
  if (allowlist.kind === "any") {
    return true;
  }
  return companyId !== undefined && allowlist.companyIds.has(String(companyId));
}
