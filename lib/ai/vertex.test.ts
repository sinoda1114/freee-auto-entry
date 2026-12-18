import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/oidc", () => ({
  getVercelOidcToken: vi.fn(async () => "vercel-oidc-subject-token"),
}));

const ENV = {
  GCP_PROJECT_ID: "freee-ai-test",
  GCP_PROJECT_NUMBER: "123456789012",
  GCP_SERVICE_ACCOUNT_EMAIL: "vertex-caller@freee-ai-test.iam.gserviceaccount.com",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel-oidc",
  GCP_VERTEX_LOCATION: "global",
};

// gaxios keeps the first global fetch it sees, so every test reprograms this one mock instead of stubbing a new one.
const networkMock = vi.fn<typeof fetch>();

function stubNetwork(handler: typeof fetch) {
  networkMock.mockReset();
  networkMock.mockImplementation(handler);
  vi.stubGlobal("fetch", networkMock);
  return networkMock;
}

function stubGoogleNetwork(generateBody: unknown) {
  return stubNetwork(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://sts.googleapis.com/")) {
      return Response.json({
        access_token: "federated-token",
        issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (url.startsWith("https://iamcredentials.googleapis.com/")) {
      return Response.json({
        accessToken: "sa-access-token",
        expireTime: new Date(Date.now() + 3_600_000).toISOString(),
      });
    }
    if (url.startsWith("https://aiplatform.googleapis.com/")) {
      return Response.json(generateBody);
    }
    return new Response("unexpected host", { status: 599 });
  });
}

function urls(fetchMock: ReturnType<typeof stubGoogleNetwork>): string[] {
  return fetchMock.mock.calls.map(([input]) =>
    String(input instanceof Request ? input.url : input),
  );
}

function headerOf(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

describe("readVertexConfig", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the six GCP_* values when all are present and well formed", async () => {
    const { readVertexConfig } = await import("./vertex");
    expect(readVertexConfig(ENV)).toEqual({
      projectId: "freee-ai-test",
      projectNumber: "123456789012",
      serviceAccountEmail: "vertex-caller@freee-ai-test.iam.gserviceaccount.com",
      poolId: "vercel",
      providerId: "vercel-oidc",
      location: "global",
    });
  });

  it("returns null and logs only the env names, never the values", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { readVertexConfig } = await import("./vertex");
    const config = readVertexConfig({
      ...ENV,
      GCP_PROJECT_NUMBER: "not-a-number",
      GCP_SERVICE_ACCOUNT_EMAIL: undefined,
    });
    expect(config).toBeNull();
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("GCP_PROJECT_NUMBER");
    expect(logged).toContain("GCP_SERVICE_ACCOUNT_EMAIL");
    expect(logged).not.toContain("not-a-number");
  });
});

describe("Vertex AI via Vercel OIDC", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("exchanges the Vercel OIDC token for a service-account token", async () => {
    const fetchMock = stubGoogleNetwork({});
    const { getVertexAccessToken, readVertexConfig } = await import("./vertex");
    const token = await getVertexAccessToken(readVertexConfig(ENV)!);

    expect(token).toBe("sa-access-token");
    const [stsCall, iamCall] = fetchMock.mock.calls;
    expect(String(stsCall[0])).toBe("https://sts.googleapis.com/v1/token");
    const stsBody = new URLSearchParams(String(stsCall[1]?.body));
    expect(stsBody.get("subject_token")).toBe("vercel-oidc-subject-token");
    expect(stsBody.get("audience")).toBe(
      "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/vercel-oidc",
    );
    expect(String(iamCall[0])).toBe(
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/vertex-caller@freee-ai-test.iam.gserviceaccount.com:generateAccessToken",
    );
    expect(headerOf(iamCall[1], "authorization")).toBe("Bearer federated-token");
  });

  it("sends AI SDK calls to the global Vertex host with the exchanged bearer token", async () => {
    const fetchMock = stubGoogleNetwork({
      candidates: [
        {
          content: { role: "model", parts: [{ text: "こんにちは" }] },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    });
    const { generateText } = await import("ai");
    const { readVertexConfig, vertexLanguageModel } = await import("./vertex");

    const result = await generateText({
      model: vertexLanguageModel(readVertexConfig(ENV)!, "gemini-3.5-flash"),
      prompt: "hi",
      maxOutputTokens: 8192,
    });

    expect(result.text).toBe("こんにちは");
    const generateIndex = urls(fetchMock).findIndex((url) =>
      url.startsWith("https://aiplatform.googleapis.com/"),
    );
    const [url, init] = fetchMock.mock.calls[generateIndex];
    expect(String(url)).toMatch(
      /^https:\/\/aiplatform\.googleapis\.com\/v1(beta1)?\/projects\/freee-ai-test\/locations\/global\/publishers\/google\/models\/gemini-3\.5-flash:generateContent$/,
    );
    expect(headerOf(init, "authorization")).toBe("Bearer sa-access-token");
    expect(headerOf(init, "x-goog-api-key")).toBeNull();
    expect(JSON.parse(String(init?.body)).generationConfig.maxOutputTokens).toBe(8192);
  });

  it("tags an STS rejection as VertexAuthError and logs only name and status", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    stubNetwork(async () =>
      Response.json(
        { error: "invalid_grant", error_description: "subject eyJleaked.token.here rejected" },
        { status: 400 },
      ),
    );
    const { getVertexAccessToken, readVertexConfig, VertexAuthError } = await import("./vertex");

    await expect(getVertexAccessToken(readVertexConfig({ ...ENV, GCP_PROJECT_ID: "sts-rejects" })!)).rejects.toBeInstanceOf(VertexAuthError);
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("eyJleaked");
    expect(logged).not.toContain("invalid_grant");
  });

  it("makes an AI SDK call fail with a VertexAuthError when the token exchange fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubNetwork(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    const { generateText } = await import("ai");
    const { isVertexAuthError, readVertexConfig, vertexLanguageModel } = await import("./vertex");

    const error = await generateText({
      model: vertexLanguageModel(readVertexConfig({ ...ENV, GCP_PROJECT_ID: "sts-rejects-sdk" })!, "gemini-3.5-flash"),
      prompt: "hi",
    }).catch((caught: unknown) => caught);

    expect(isVertexAuthError(error)).toBe(true);
  });

  it("builds a regional host when GCP_VERTEX_LOCATION is a region", async () => {
    const { readVertexConfig, vertexGenerateContentUrl } = await import("./vertex");
    const config = readVertexConfig({ ...ENV, GCP_VERTEX_LOCATION: "asia-northeast1" })!;
    expect(vertexGenerateContentUrl(config, "gemini-3.1-flash-lite")).toBe(
      "https://asia-northeast1-aiplatform.googleapis.com/v1/projects/freee-ai-test/locations/asia-northeast1/publishers/google/models/gemini-3.1-flash-lite:generateContent",
    );
  });
});
