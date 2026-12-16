import { createVertex } from "@ai-sdk/google-vertex";
import { getVercelOidcToken } from "@vercel/oidc";
import type { LanguageModel } from "ai";
import { ExternalAccountClient } from "google-auth-library";
import { z } from "zod";

export const VERTEX_NOT_CONFIGURED_MESSAGE =
  "Vertex AI の接続設定（GCP_*）がありません。AI 機能は Vercel の Production でだけ動きます。";

export const VERTEX_AUTH_FAILED_MESSAGE = "Vertex AI の認証に失敗しました。";

/** OIDC→STS→SA 偽装のどこかで失敗した。原因の文面は画面にもログにも出さない。 */
export class VertexAuthError extends Error {
  constructor() {
    super(VERTEX_AUTH_FAILED_MESSAGE);
    this.name = "VertexAuthError";
  }
}

/** ログに出してよいのは種類とステータスだけ。 */
export function describeErrorForLog(error: unknown): {
  name: string;
  status?: unknown;
} {
  if (!(error instanceof Error)) return { name: typeof error };
  const record = error as { status?: unknown; statusCode?: unknown };
  return { name: error.name, status: record.status ?? record.statusCode };
}

export function isVertexAuthError(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 5; depth += 1) {
    if (current instanceof VertexAuthError) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export type VertexConfig = Readonly<{
  projectId: string;
  projectNumber: string;
  serviceAccountEmail: string;
  poolId: string;
  providerId: string;
  location: string;
}>;

const VERTEX_ENV_NAMES = {
  projectId: "GCP_PROJECT_ID",
  projectNumber: "GCP_PROJECT_NUMBER",
  serviceAccountEmail: "GCP_SERVICE_ACCOUNT_EMAIL",
  poolId: "GCP_WORKLOAD_IDENTITY_POOL_ID",
  providerId: "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID",
  location: "GCP_VERTEX_LOCATION",
} as const satisfies Record<keyof VertexConfig, string>;

const pathSegment = z.string().trim().regex(/^[a-z0-9][a-z0-9-]*$/);

const vertexConfigSchema = z.object({
  projectId: pathSegment,
  projectNumber: z.string().trim().regex(/^\d+$/),
  serviceAccountEmail: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/),
  poolId: pathSegment,
  providerId: pathSegment,
  location: pathSegment,
});

/** 6 つの GCP_* が揃って形式も正しいときだけ設定を返す。値はログに出さない。 */
export function readVertexConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): VertexConfig | null {
  const raw = Object.fromEntries(
    Object.entries(VERTEX_ENV_NAMES).map(([field, name]) => [field, env[name]]),
  );
  const parsed = vertexConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const invalid = parsed.error.issues.map(
    (issue) => VERTEX_ENV_NAMES[issue.path[0] as keyof VertexConfig],
  );
  console.error("[vertex] env missing or invalid", { invalid });
  return null;
}

function vertexHost(config: VertexConfig): string {
  return config.location === "global"
    ? "aiplatform.googleapis.com"
    : `${config.location}-aiplatform.googleapis.com`;
}

export function vertexGenerateContentUrl(
  config: VertexConfig,
  modelId: string,
): string {
  return `https://${vertexHost(config)}/v1/projects/${config.projectId}/locations/${config.location}/publishers/google/models/${modelId}:generateContent`;
}

function createVertexAuthClient(config: VertexConfig) {
  const client = ExternalAccountClient.fromJSON({
    type: "external_account",
    audience: `//iam.googleapis.com/projects/${config.projectNumber}/locations/global/workloadIdentityPools/${config.poolId}/providers/${config.providerId}`,
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${config.serviceAccountEmail}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  if (!client) throw new Error("external account config rejected");
  return client;
}

type VertexClients = {
  getAccessToken: () => Promise<string>;
  provider: ReturnType<typeof createVertex>;
};

function accessTokenGetter(
  auth: ReturnType<typeof createVertexAuthClient>,
): () => Promise<string> {
  return async () => {
    try {
      const { token } = await auth.getAccessToken();
      if (!token) throw new Error("no access token returned");
      return token;
    } catch (error) {
      console.error("[vertex] token exchange failed", describeErrorForLog(error));
      throw new VertexAuthError();
    }
  };
}

let cached: { key: string; clients: VertexClients } | null = null;

function vertexClients(config: VertexConfig): VertexClients {
  const key = JSON.stringify(config);
  if (cached?.key === key) return cached.clients;
  const getAccessToken = accessTokenGetter(createVertexAuthClient(config));
  const authClient = {
    getAccessToken: async () => ({ token: await getAccessToken() }),
  };
  const provider = createVertex({
    project: config.projectId,
    location: config.location,
    googleAuthOptions: {
      // GoogleAuth only calls getAccessToken() on it, so the AI SDK path shares the same token exchange and error tagging.
      authClient: authClient as unknown as NonNullable<
        NonNullable<Parameters<typeof createVertex>[0]>["googleAuthOptions"]
      >["authClient"],
    },
  });
  cached = { key, clients: { getAccessToken, provider } };
  return cached.clients;
}

/** Vercel の OIDC トークンを GCP の STS で交換し、サービスアカウントのアクセストークンを得る。 */
export async function getVertexAccessToken(
  config: VertexConfig,
): Promise<string> {
  return vertexClients(config).getAccessToken();
}

export function vertexLanguageModel(
  config: VertexConfig,
  modelId: string,
): LanguageModel {
  return vertexClients(config).provider(modelId);
}
