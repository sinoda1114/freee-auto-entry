import {
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_VERSION,
  ANTHROPIC_WIF_NOT_CONFIGURED_MESSAGE,
  ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE,
  AnthropicWifError,
  getAnthropicAccessToken,
  getClaudeSonnetModel,
  readAnthropicWifConfig,
} from "@/lib/ai/anthropic-wif";

type MessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | {
          type: "image";
          source: { type: "base64"; media_type: string; data: string };
        }
    >;

type MessageResponse = {
  content?: Array<{ type?: unknown; text?: unknown }>;
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const raw = fenced?.[1]?.trim() || trimmed;
  return JSON.parse(raw) as unknown;
}

async function createClaudeMessage(
  content: MessageContent,
  options: { maxTokens: number; model?: string },
): Promise<{ model: string; text: string }> {
  const config = readAnthropicWifConfig();
  if (!config) {
    throw new AnthropicWifError(ANTHROPIC_WIF_NOT_CONFIGURED_MESSAGE);
  }

  const accessToken = await getAnthropicAccessToken(config);
  const model = options.model?.trim() || getClaudeSonnetModel();
  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: options.maxTokens,
      output_config: { effort: "low" },
      messages: [{ role: "user", content }],
    }),
  });

  const body = (await readJson(response)) as MessageResponse | null;
  if (!response.ok) {
    console.error("[claude] messages failed", { status: response.status });
    throw new AnthropicWifError(
      ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE,
      response.status,
    );
  }

  const text = body?.content
    ?.filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();
  if (!text) {
    throw new AnthropicWifError(ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE);
  }
  return { model, text };
}

export async function createClaudeTextMessage(
  prompt: string,
  options: { maxTokens: number; model?: string },
): Promise<{ model: string; text: string }> {
  return createClaudeMessage(prompt, options);
}

export async function createClaudeJsonWithImage<T>(
  prompt: string,
  imageBase64: string,
  mimeType: string,
  options: { maxTokens: number; model?: string },
): Promise<T> {
  const { text } = await createClaudeMessage(
    [
      {
        type: "image",
        source: { type: "base64", media_type: mimeType, data: imageBase64 },
      },
      { type: "text", text: prompt },
    ],
    options,
  );
  try {
    return parseJsonObject(text) as T;
  } catch {
    throw new AnthropicWifError(ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE);
  }
}
