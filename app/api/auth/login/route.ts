import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { canonicalRedirectUrl } from "@/lib/auth/canonical-site";
import { sanitizeReturnTo } from "@/lib/auth/return-to";
import { getFreeeOAuthConfig } from "@/lib/freee/config";
import { buildAuthorizeUrl } from "@/lib/freee/oauth";
import { getSession } from "@/lib/session";

export async function GET(request: NextRequest) {
  // Cookie のドメインとコールバック URL を揃える（vercel.app → 正規ドメイン）
  const hostRedirect = canonicalRedirectUrl(request.nextUrl);
  if (hostRedirect) {
    return NextResponse.redirect(hostRedirect);
  }

  const config = getFreeeOAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: "freee OAuthの環境変数が未設定です" },
      { status: 500 },
    );
  }

  const state = crypto.randomBytes(16).toString("hex");
  const session = await getSession();
  session.oauthState = state;
  // resume=1 は許可外の事業所で弾かれた直後の再連携。前回の戻り先を引き継ぐ。
  const resumedReturnTo =
    request.nextUrl.searchParams.get("resume") === "1"
      ? sanitizeReturnTo(session.oauthReturnTo)
      : undefined;
  session.oauthReturnTo =
    sanitizeReturnTo(request.nextUrl.searchParams.get("returnTo")) ??
    resumedReturnTo;
  try {
    await session.save();
  } catch (error) {
    if (session.oauthReturnTo === undefined) throw error;
    // Suica の明細入り URL などは Cookie の上限を超える。戻り先をあきらめてログインを通す。
    session.oauthReturnTo = undefined;
    await session.save();
  }

  const url = buildAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    state,
  });
  return NextResponse.redirect(url);
}
