import { AnthropicWifError, CLAUDE_CHECK_MAX_TOKENS } from "@/lib/ai/anthropic-wif";
import { createClaudeTextMessage } from "@/lib/ai/claude";
import { previewCheckUnauthorized } from "../preview-check-auth";

export async function POST(request: Request) {
  const denied = previewCheckUnauthorized(request);
  if (denied) return denied;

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
