import { isE2ETestMode } from "@/lib/e2e/fixtures";
import {
  getVertexAccessToken,
  readVertexConfig,
  VERTEX_NOT_CONFIGURED_MESSAGE,
  vertexGenerateContentUrl,
  type VertexConfig,
} from "@/lib/ai/vertex";

const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export class GeminiApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "GeminiApiError";
  }
}

export function requireVertexConfig(): VertexConfig {
  const config = readVertexConfig();
  if (!config) {
    throw new GeminiApiError(VERTEX_NOT_CONFIGURED_MESSAGE);
  }
  return config;
}

async function vertexAccessTokenOrThrow(config: VertexConfig): Promise<string> {
  try {
    return await getVertexAccessToken(config);
  } catch (error) {
    console.error("[vertex] token exchange failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    throw new GeminiApiError("Vertex AI の認証に失敗しました。");
  }
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

export interface GeminiOutputLimit {
  /** 思考トークンも含めた出力の上限。機能ごとに必要な量から決める。 */
  maxOutputTokens: number;
}

async function callGeminiApi<T>(
  parts: Array<Record<string, unknown>>,
  responseSchema: Record<string, unknown>,
  { maxOutputTokens }: GeminiOutputLimit,
): Promise<T> {
  const config = requireVertexConfig();
  const accessToken = await vertexAccessTokenOrThrow(config);

  const model = getGeminiModel();
  const response = await fetch(
    vertexGenerateContentUrl(config, model),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens,
          responseMimeType: "application/json",
          responseSchema,
        },
      }),
    },
  );

  const data = (await response.json()) as GeminiGenerateContentResponse;
  if (!response.ok) {
    throw new GeminiApiError(
      data.error?.message ?? `Vertex AI request failed: ${response.status}`,
      response.status,
    );
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new GeminiApiError("Gemini API returned an empty response.");
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiApiError("Gemini API returned invalid JSON.");
  }
}

export async function generateGeminiJson<T>(
  prompt: string,
  responseSchema: Record<string, unknown>,
  limit: GeminiOutputLimit,
): Promise<T> {
  if (isE2ETestMode()) {
    void prompt;
    void responseSchema;
    return {
      rules: [
        {
          description: "DAZN",
          condition: 0,
          accountItemName: "通信費",
          taxName: "課対仕入10%",
          entrySide: "expense",
          reasoning: "サブスクリプション料金として通信費が妥当です。",
          transactionIds: [102],
        },
      ],
      candidates: [
        {
          accountItemName: "通信費",
          taxName: "課対仕入10%",
          condition: 0,
          reasoning: "サブスクリプション料金として通信費が妥当です。",
        },
      ],
    } as T;
  }

  return callGeminiApi<T>([{ text: prompt }], responseSchema, limit);
}

/**
 * 画像（base64）とテキストプロンプトを組み合わせてGeminiに問い合わせ、JSON応答を返す。
 * マルチモーダル（vision）用。
 */
export async function generateGeminiJsonWithImage<T>(
  prompt: string,
  imageBase64: string,
  mimeType: string,
  responseSchema: Record<string, unknown>,
  limit: GeminiOutputLimit,
): Promise<T> {
  return callGeminiApi<T>(
    [
      { inlineData: { mimeType, data: imageBase64 } },
      { text: prompt },
    ],
    responseSchema,
    limit,
  );
}
