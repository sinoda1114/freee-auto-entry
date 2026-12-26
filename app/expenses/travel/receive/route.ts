import { getTravelNoteOrigin, TRAVEL_HANDOFF_KEY } from "@/lib/travel/config";
import { MAX_ENCODED_LENGTH } from "@/lib/travel/handoff";

/**
 * 出張手当ノートからの入口。行き先を含むので、ブラウザの履歴に残る URL ではなくフォームで受け取る。
 * ログインへの転送で失われないよう、認証を通す前にタブの中へ移す。登録は確認画面で本人が押すまで行わない。
 */
const page = (encoded: string): string => `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>マイ経理 for freee</title>
<p>確認画面を開いています。</p>
<script>
sessionStorage.setItem(${JSON.stringify(TRAVEL_HANDOFF_KEY)}, "${encoded}");
location.replace("/expenses/travel");
</script>
</html>`;

const refuse = (status: number, message: string): Response =>
  new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

export async function POST(request: Request): Promise<Response> {
  if (request.headers.get("origin") !== getTravelNoteOrigin()) {
    return refuse(403, "出張手当ノートから開いてください。");
  }
  const encoded = await request.formData().then(
    (form) => form.get("p"),
    () => null,
  );
  // ページに埋め込むので、base64url 以外の文字は通さない
  if (
    typeof encoded !== "string" ||
    encoded.length > MAX_ENCODED_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(encoded)
  ) {
    return refuse(400, "受け取った内容を読み取れませんでした。");
  }
  return new Response(page(encoded), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
