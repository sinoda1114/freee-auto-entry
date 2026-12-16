import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildConsultationSystemPrompt,
  parseConsultationHistoryJson,
} from "./consultation-agent";

describe("parseConsultationHistoryJson", () => {
  it("keeps only valid user/assistant turns and caps length", () => {
    const turns = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `msg-${i}`,
    }));
    const parsed = parseConsultationHistoryJson(JSON.stringify(turns));
    expect(parsed).toHaveLength(8);
    expect(parsed[0]?.content).toBe("msg-4");
    expect(parsed.at(-1)?.content).toBe("msg-11");
  });

  it("returns empty on invalid JSON", () => {
    expect(parseConsultationHistoryJson("not-json")).toEqual([]);
    expect(parseConsultationHistoryJson("")).toEqual([]);
  });
});

describe("buildConsultationSystemPrompt", () => {
  it("keeps core free of consumption-tax domain terms", () => {
    const system = buildConsultationSystemPrompt("損益計算書を表示して");
    expect(system).not.toContain("消費税");
    expect(system).not.toContain("みなし仕入");
    expect(system).not.toContain("販売管理費");
    expect(system).not.toContain("追加ガイド");
  });

  it("appends consumption-tax recipe when matched", () => {
    const system = buildConsultationSystemPrompt(
      "一般課税と簡易課税どっちが得？",
    );
    expect(system).toContain("## 追加ガイド（consumption-tax）");
    expect(system).toContain("概算・要確認");
  });

  it("keeps recipe from history on vague follow-up", () => {
    const system = buildConsultationSystemPrompt("それを調べて", [
      { role: "user", content: "簡易課税と一般課税の比較" },
      { role: "assistant", content: "みなし仕入率を教えてください" },
    ]);
    expect(system).toContain("## 追加ガイド（consumption-tax）");
  });

  it("appends invoice-list recipe prioritizing prefetch data", () => {
    const system = buildConsultationSystemPrompt(
      "博報堂プロダクツの請求書をここ三ヶ月でリストアップして",
    );
    expect(system).toContain("## 追加ガイド（invoice-list）");
    expect(system).toContain("事前取得した請求書データ");
  });
});

describe("runConsultationAgent", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("ai");
    vi.doUnmock("@/lib/ai/consultation-model-route");
    vi.doUnmock("@/lib/ai/consultation-tools");
    vi.resetModules();
  });

  it("returns a stub report in E2E mode without calling Gemini", async () => {
    vi.stubEnv("E2E_TEST_MODE", "1");
    const { runConsultationAgent } = await import("./consultation-agent");
    const report = await runConsultationAgent({
      auth: { accessToken: "t", companyId: "1" },
      question: "なぜ現金？",
      history: [{ role: "user", content: "前の質問" }],
    });
    expect(report.summary).toContain("E2E");
    expect(report.mode).toBe("investigate");
  });

  it("rejects an answer cut off at the output token limit instead of returning it", async () => {
    vi.stubEnv("E2E_TEST_MODE", "");
    vi.stubEnv("GCP_PROJECT_ID", "freee-ai-test");
    vi.stubEnv("GCP_PROJECT_NUMBER", "123456789012");
    vi.stubEnv("GCP_SERVICE_ACCOUNT_EMAIL", "vertex-caller@freee-ai-test.iam.gserviceaccount.com");
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_POOL_ID", "vercel");
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID", "vercel-oidc");
    vi.stubEnv("GCP_VERTEX_LOCATION", "global");
    vi.doMock("ai", async (importOriginal) => ({
      ...(await importOriginal<typeof import("ai")>()),
      generateText: vi.fn().mockResolvedValue({
        text: "1月と2月の比較: 1月は",
        finishReason: "length",
      }),
    }));
    vi.doMock("@/lib/ai/consultation-model-route", () => ({
      resolveConsultationModel: async () => ({
        modelId: "gemini-test",
        tier: "hard",
        reason: "test",
      }),
      logConsultationModelRoute: () => {},
    }));
    vi.doMock("@/lib/ai/consultation-tools", () => ({
      createConsultationTools: () => ({}),
    }));
    const { runConsultationAgent, CONSULTATION_TRUNCATED_MESSAGE } =
      await import("./consultation-agent");

    await expect(
      runConsultationAgent({
        auth: { accessToken: "t", companyId: "1" },
        question: "去年の月次損益を全部比べて",
      }),
    ).rejects.toThrow(CONSULTATION_TRUNCATED_MESSAGE);
  });

  async function agentFailingWith(error: unknown) {
    vi.stubEnv("E2E_TEST_MODE", "");
    vi.stubEnv("GCP_PROJECT_ID", "freee-ai-test");
    vi.stubEnv("GCP_PROJECT_NUMBER", "123456789012");
    vi.stubEnv("GCP_SERVICE_ACCOUNT_EMAIL", "vertex-caller@freee-ai-test.iam.gserviceaccount.com");
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_POOL_ID", "vercel");
    vi.stubEnv("GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID", "vercel-oidc");
    vi.stubEnv("GCP_VERTEX_LOCATION", "global");
    vi.doMock("ai", async (importOriginal) => ({
      ...(await importOriginal<typeof import("ai")>()),
      generateText: vi.fn().mockRejectedValue(error),
    }));
    vi.doMock("@/lib/ai/consultation-model-route", () => ({
      resolveConsultationModel: async () => ({ modelId: "gemini-test", tier: "hard", reason: "test" }),
      logConsultationModelRoute: () => {},
    }));
    vi.doMock("@/lib/ai/consultation-tools", () => ({
      createConsultationTools: () => ({}),
    }));
    const { runConsultationAgent } = await import("./consultation-agent");
    return runConsultationAgent({ auth: { accessToken: "t", companyId: "1" }, question: "今月の損益は？" });
  }

  it("shows a fixed message, not the upstream error text, and logs only name and status", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const upstream = Object.assign(new Error("Request failed: ya29.secret-token in body"), {
      name: "GaxiosError",
      status: 403,
    });

    await expect(agentFailingWith(upstream)).rejects.toThrow(/^AI相談を取得できませんでした。$/);
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("GaxiosError");
    expect(logged).toContain("403");
    expect(logged).not.toContain("ya29");
    errorSpy.mockRestore();
  });

  it("shows the fixed auth message when the token exchange failed underneath the AI SDK", async () => {
    const { VertexAuthError, VERTEX_AUTH_FAILED_MESSAGE } = await import("./vertex");
    const wrapped = new Error("headers failed", { cause: new VertexAuthError() });

    await expect(agentFailingWith(wrapped)).rejects.toThrow(VERTEX_AUTH_FAILED_MESSAGE);
  });
});
