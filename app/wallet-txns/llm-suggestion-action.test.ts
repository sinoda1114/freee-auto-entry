import { afterEach, describe, expect, it, vi } from "vitest";
import { VERTEX_NOT_CONFIGURED_MESSAGE } from "@/lib/ai/vertex";
import { requestLlmMatcherSuggestionAction } from "./llm-suggestion-action";

vi.mock("@/lib/freee/session-client", () => ({
  getValidFreeeAuth: async () => ({ accessToken: "t", companyId: "1" }),
}));
vi.mock("@/lib/freee/accounting", () => ({
  getAccountItems: async () => [{ id: 1, name: "通信費", defaultTaxCode: 136 }],
  getTaxCodes: async () => [{ code: 136, name: "課対仕入10%" }],
}));

function form(): FormData {
  const data = new FormData();
  data.set("companyId", "1");
  data.set("description", "DAZN");
  data.set("walletable", "楽天カード");
  data.set("entrySide", "expense");
  data.set("amount", "3700");
  return data;
}

describe("requestLlmMatcherSuggestionAction without Vertex config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns a not-configured error state instead of throwing, and never calls Google", async () => {
    vi.stubEnv("E2E_TEST_MODE", "");
    vi.stubEnv("JEV_ENABLED", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const state = await requestLlmMatcherSuggestionAction({ status: "idle" }, form());

    expect(state).toEqual({
      status: "error",
      message: `AI提案は未設定です。${VERTEX_NOT_CONFIGURED_MESSAGE}`,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
