import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeminiApiError, generateGeminiJson, generateGeminiJsonWithImage } from "./gemini";
import {
  getVertexAccessToken,
  VERTEX_AUTH_FAILED_MESSAGE,
  VERTEX_NOT_CONFIGURED_MESSAGE,
  VertexAuthError,
} from "./vertex";

vi.mock("./vertex", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./vertex")>()),
  getVertexAccessToken: vi.fn(async () => "test-access-token"),
}));

const VERTEX_ENV = {
  GCP_PROJECT_ID: "freee-ai-test",
  GCP_PROJECT_NUMBER: "123456789012",
  GCP_SERVICE_ACCOUNT_EMAIL: "vertex-caller@freee-ai-test.iam.gserviceaccount.com",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel-oidc",
  GCP_VERTEX_LOCATION: "global",
};

function stubVertexEnv() {
  for (const [name, value] of Object.entries(VERTEX_ENV)) vi.stubEnv(name, value);
}

function stubGeminiFetch() {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
      }),
      { status: 200 },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentGenerationConfig(fetchMock: ReturnType<typeof stubGeminiFetch>) {
  const init = fetchMock.mock.calls[0]?.[1];
  return JSON.parse(String(init?.body)).generationConfig;
}

describe("Gemini REST output limit", () => {
  beforeEach(() => {
    vi.stubEnv("E2E_TEST_MODE", "");
    stubVertexEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the caller's maxOutputTokens for text prompts", async () => {
    const fetchMock = stubGeminiFetch();

    const result = await generateGeminiJson<{ ok: boolean }>(
      "prompt",
      { type: "object" },
      { maxOutputTokens: 2048 },
    );

    expect(result).toEqual({ ok: true });
    expect(sentGenerationConfig(fetchMock).maxOutputTokens).toBe(2048);
  });

  it("sends the caller's maxOutputTokens for image prompts", async () => {
    const fetchMock = stubGeminiFetch();

    await generateGeminiJsonWithImage(
      "prompt",
      "aGVsbG8=",
      "image/png",
      { type: "object" },
      { maxOutputTokens: 1024 },
    );

    expect(sentGenerationConfig(fetchMock).maxOutputTokens).toBe(1024);
  });
});

describe("Gemini REST over Vertex AI", () => {
  beforeEach(() => {
    vi.stubEnv("E2E_TEST_MODE", "");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("posts to the Vertex publisher model with the exchanged bearer token", async () => {
    stubVertexEnv();
    const fetchMock = stubGeminiFetch();

    await generateGeminiJson("prompt", { type: "object" }, { maxOutputTokens: 2048 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://aiplatform.googleapis.com/v1/projects/freee-ai-test/locations/global/publishers/google/models/gemini-3.1-flash-lite:generateContent",
    );
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-access-token");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBeNull();
    expect(JSON.parse(String(init?.body)).contents[0].role).toBe("user");
  });

  it("sends images as inlineData", async () => {
    stubVertexEnv();
    const fetchMock = stubGeminiFetch();

    await generateGeminiJsonWithImage(
      "prompt",
      "aGVsbG8=",
      "image/png",
      { type: "object" },
      { maxOutputTokens: 1024 },
    );

    const parts = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).contents[0].parts;
    expect(parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "aGVsbG8=" } });
  });

  it("fails with the not-configured error and makes no request when GCP_* is missing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubGeminiFetch();

    const call = generateGeminiJson("prompt", { type: "object" }, { maxOutputTokens: 2048 });

    await expect(call).rejects.toBeInstanceOf(GeminiApiError);
    await expect(call).rejects.toThrow(VERTEX_NOT_CONFIGURED_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns a token exchange failure into the fixed auth message", async () => {
    stubVertexEnv();
    vi.mocked(getVertexAccessToken).mockRejectedValueOnce(new VertexAuthError());
    const fetchMock = stubGeminiFetch();

    const call = generateGeminiJson("prompt", { type: "object" }, { maxOutputTokens: 2048 });

    await expect(call).rejects.toThrow(VERTEX_AUTH_FAILED_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never shows or logs Google's error body, only the HTTP status", async () => {
    stubVertexEnv();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json(
          { error: { status: "INVALID_ARGUMENT", message: "prompt echo: 社外秘の摘要" } },
          { status: 400 },
        ),
      ),
    );

    const call = generateGeminiJson("社外秘の摘要", { type: "object" }, { maxOutputTokens: 2048 });

    await expect(call).rejects.toThrow("AI の応答を取得できませんでした。");
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("400");
    expect(logged).not.toContain("社外秘");
  });

  it("hides a network failure's message behind the fixed text", async () => {
    stubVertexEnv();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new TypeError("connect ECONNREFUSED 10.0.0.1 internal-detail");
      }),
    );

    const call = generateGeminiJson("prompt", { type: "object" }, { maxOutputTokens: 2048 });

    await expect(call).rejects.toThrow("AI の応答を取得できませんでした。");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("internal-detail");
  });
});
