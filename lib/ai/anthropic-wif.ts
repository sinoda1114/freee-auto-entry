import { getVercelOidcToken } from "@vercel/oidc";
import { z } from "zod";

export const ANTHROPIC_WIF_AUDIENCE = "https://api.anthropic.com";
export const ANTHROPIC_TOKEN_URL = "https://api.anthropic.com/v1/oauth/token";
export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2026-10-21";
export const DEFAULT_CLAUDE_SONNET_MODEL = "claude-sonnet-5-6";

export const ANTHROPIC_WIF_NOT_CONFIGURED_MESSAGE =
  "Claude の接続設定（ANTHROPIC_*）がありません。";
export const ANTHROPIC_WIF_AUTH_FAILED_MESSAGE =
  "Claude の認証に失敗しました。";
export const ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE =
  "Claude の応答を取得できませんでした。";

export class AnthropicWifError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "AnthropicWifError";
  }
}

export type AnthropicWifConfig = Readonly<{
  federationRuleId: string;
  organizationId: string;
  serviceAccountId: string;
  workspaceId: string;
}>;

const ANTHROPIC_ENV_NAMES = {
  federationRuleId: "ANTHROPIC_FEDERATION_RULE_ID",
  organizationId: "ANTHROPIC_ORGANIZATION_ID",
  serviceAccountId: "ANTHROPIC_SERVICE_ACCOUNT_ID",
  workspaceId: "ANTHROPIC_WORKSPACE_ID",
} as const satisfies Record<keyof AnthropicWifConfig, string>;

const anthropicWifConfigSchema = z.object({
  federationRuleId: z.string().trim().regex(/^fdrl_[A-Za-z0-9]+$/),
  organizationId: z
    .string()
    .trim()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    ),
  serviceAccountId: z.string().trim().regex(/^svac_[A-Za-z0-9]+$/),
  workspaceId: z.string().trim().regex(/^wrkspc_[A-Za-z0-9]+$/),
});

export function describeAnthropicErrorForLog(error: unknown): {
  name: string;
  status?: unknown;
} {
  if (!(error instanceof Error)) return { name: typeof error };
  const record = error as { status?: unknown; statusCode?: unknown };
  return { name: error.name, status: record.status ?? record.statusCode };
}

/** 4 つの ANTHROPIC_* が揃って形式も正しいときだけ設定を返す。値はログに出さない。 */
export function readAnthropicWifConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AnthropicWifConfig | null {
  const raw = Object.fromEntries(
    Object.entries(ANTHROPIC_ENV_NAMES).map(([field, name]) => [field, env[name]]),
  );
  const parsed = anthropicWifConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const invalid = parsed.error.issues.map(
    (issue) => ANTHROPIC_ENV_NAMES[issue.path[0] as keyof AnthropicWifConfig],
  );
  console.error("[anthropic-wif] env missing or invalid", { invalid });
  return null;
}

export function getClaudeSonnetModel(): string {
  return process.env.CLAUDE_SONNET_MODEL?.trim() || DEFAULT_CLAUDE_SONNET_MODEL;
}

type TokenResponse = {
  access_token?: unknown;
};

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

/** Vercel OIDC トークンを Anthropic の短命トークンに交換する。 */
export async function getAnthropicAccessToken(
  config: AnthropicWifConfig,
): Promise<string> {
  let assertion: string;
  try {
    assertion = await getVercelOidcToken({
      audience: ANTHROPIC_WIF_AUDIENCE,
      skipCache: true,
    });
  } catch (error) {
    console.error(
      "[anthropic-wif] oidc token failed",
      describeAnthropicErrorForLog(error),
    );
    throw new AnthropicWifError(ANTHROPIC_WIF_AUTH_FAILED_MESSAGE);
  }

  const response = await fetch(ANTHROPIC_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
      federation_rule_id: config.federationRuleId,
      organization_id: config.organizationId,
      service_account_id: config.serviceAccountId,
      workspace_id: config.workspaceId,
    }),
  });

  const body = (await readJson(response)) as TokenResponse | null;
  const accessToken =
    typeof body?.access_token === "string" ? body.access_token.trim() : "";
  if (!response.ok || !accessToken) {
    console.error("[anthropic-wif] token exchange failed", {
      status: response.status,
    });
    throw new AnthropicWifError(
      ANTHROPIC_WIF_AUTH_FAILED_MESSAGE,
      response.status,
    );
  }
  return accessToken;
}

export async function createClaudeTextMessage(
  prompt: string,
  options: { maxTokens: number; model?: string } = { maxTokens: 64 },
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
      messages: [{ role: "user", content: prompt }],
    }),
  });

  const body = (await readJson(response)) as MessageResponse | null;
  if (!response.ok) {
    console.error("[anthropic-wif] messages failed", { status: response.status });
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
