import { timingSafeEqual } from "node:crypto";
import { AnthropicWifError, CLAUDE_CHECK_MAX_TOKENS } from "@/lib/ai/anthropic-wif";
import { createClaudeTextMessage } from "@/lib/ai/claude";

function tokensMatch(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "preview") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const expectedToken = process.env.CLAUDE_WIF_CHECK_TOKEN?.trim();
  if (!expectedToken) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  const actualToken = authHeader.startsWith(prefix)
    ? authHeader.slice(prefix.length)
    : "";
  if (!tokensMatch(actualToken, expectedToken)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await createClaudeTextMessage(
      "Reply with the single word pong.",
      { maxTokens: CLAUDE_CHECK_MAX_TOKENS },
    );
    return Response.json({
      ok: true,
      model: result.model,
      text: result.text,
    });
  } catch (error) {
    const message =
      error instanceof AnthropicWifError
        ? error.message
        : "Claude の応答を取得できませんでした。";
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}
