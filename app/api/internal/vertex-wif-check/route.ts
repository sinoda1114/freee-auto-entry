import { getVercelOidcToken } from "@vercel/oidc";
import { readVertexConfig } from "@/lib/ai/vertex";
import { previewCheckUnauthorized } from "../preview-check-auth";

function readJwtClaims(token: string): {
  sub?: string;
  aud?: unknown;
  environment?: unknown;
} {
  const payload = token.split(".")[1];
  if (!payload) return {};
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sub?: unknown;
      aud?: unknown;
      environment?: unknown;
    };
    return {
      sub: typeof json.sub === "string" ? json.sub : undefined,
      aud: json.aud,
      environment: json.environment,
    };
  } catch {
    return {};
  }
}

function safeErrorText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.replace(/eyJ[A-Za-z0-9._-]+/g, "[token]").slice(0, 300);
}

export async function POST(request: Request) {
  const denied = previewCheckUnauthorized(request);
  if (denied) return denied;

  const config = readVertexConfig();
  if (!config) {
    return Response.json({ ok: false, step: "config" }, { status: 502 });
  }

  let subjectToken: string;
  try {
    subjectToken = await getVercelOidcToken();
  } catch {
    return Response.json({ ok: false, step: "oidc" }, { status: 502 });
  }

  const claims = readJwtClaims(subjectToken);
  const audience = `//iam.googleapis.com/projects/${config.projectNumber}/locations/global/workloadIdentityPools/${config.poolId}/providers/${config.providerId}`;
  const stsResponse = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      audience,
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      scope: "https://www.googleapis.com/auth/cloud-platform",
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
      subjectToken,
    }),
  });
  const stsBody = (await stsResponse.json().catch(() => null)) as {
    error?: unknown;
    error_description?: unknown;
    access_token?: unknown;
  } | null;

  if (!stsResponse.ok || typeof stsBody?.access_token !== "string") {
    return Response.json({
      ok: false,
      step: "sts",
      status: stsResponse.status,
      error: safeErrorText(stsBody?.error),
      errorDescription: safeErrorText(stsBody?.error_description),
      claims,
    });
  }

  const impersonateResponse = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${config.serviceAccountEmail}:generateAccessToken`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${stsBody.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        scope: ["https://www.googleapis.com/auth/cloud-platform"],
      }),
    },
  );
  const impersonateBody = (await impersonateResponse.json().catch(() => null)) as {
    error?: { status?: unknown; message?: unknown };
    accessToken?: unknown;
  } | null;

  if (!impersonateResponse.ok || typeof impersonateBody?.accessToken !== "string") {
    return Response.json({
      ok: false,
      step: "impersonate",
      status: impersonateResponse.status,
      error: safeErrorText(impersonateBody?.error?.status),
      errorDescription: safeErrorText(impersonateBody?.error?.message),
      claims,
    });
  }

  return Response.json({ ok: true, claims });
}
