/**
 * 認証後の戻り先。オープンリダイレクト防止のため同一オリジンの相対パスのみ許可する。
 * URL の解釈では `\` が `/` になり、タブと改行は消えるため、`//` の確認だけでは足りない。
 */
export function sanitizeReturnTo(value: string | null | undefined): string | undefined {
  const path = value?.trim();
  return path && /^\/(?!\/)[^\\\t\n\r]*$/.test(path) ? path : undefined;
}

export function buildLoginHref(returnTo?: string): string {
  const safe = sanitizeReturnTo(returnTo);
  if (!safe) return "/api/auth/login";
  return `/api/auth/login?returnTo=${encodeURIComponent(safe)}`;
}
