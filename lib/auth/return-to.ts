const PLACEHOLDER_ORIGIN = "http://internal.invalid";

/**
 * 認証後の戻り先。オープンリダイレクト防止のため同一オリジンの相対パスのみ許可する。
 * URL の解釈では `\` が `/` になり、タブと改行は消えるため、先頭の文字だけでは判定できない。
 */
export function sanitizeReturnTo(value: string | null | undefined): string | undefined {
  const path = value?.trim();
  if (!path?.startsWith("/") || /[\\\t\n\r]/.test(path)) return undefined;
  if (!URL.canParse(path, PLACEHOLDER_ORIGIN)) return undefined;
  return new URL(path, PLACEHOLDER_ORIGIN).origin === PLACEHOLDER_ORIGIN
    ? path
    : undefined;
}

export function buildLoginHref(returnTo?: string): string {
  const safe = sanitizeReturnTo(returnTo);
  if (!safe) return "/api/auth/login";
  return `/api/auth/login?returnTo=${encodeURIComponent(safe)}`;
}
