import { afterEach, describe, expect, it, vi } from "vitest";
import { generateGeminiJson, generateGeminiJsonWithImage } from "./gemini";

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
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the caller's maxOutputTokens for text prompts", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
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
    vi.stubEnv("GEMINI_API_KEY", "test-key");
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
