import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai/receipt-ocr", () => ({
  extractReceiptOcr: vi.fn(),
  extractGeminiReceiptOcr: vi.fn(),
}));

describe("POST /api/internal/receipt-ocr-compare", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 404 when the check token is not configured", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/receipt-ocr-compare", {
        method: "POST",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns 401 when the bearer token does not match", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/receipt-ocr-compare", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 404 on production even when the check token is set", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/receipt-ocr-compare", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns 404 when VERCEL_ENV is unset even when the check token is set", async () => {
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/receipt-ocr-compare", {
        method: "POST",
        headers: { authorization: "Bearer check-token" },
      }),
    );
    expect(response.status).toBe(404);
  });

  it("returns Gemini and production OCR results for the same image", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CLAUDE_WIF_CHECK_TOKEN", "check-token");
    const { extractReceiptOcr, extractGeminiReceiptOcr } = await import(
      "@/lib/ai/receipt-ocr"
    );
    vi.mocked(extractGeminiReceiptOcr).mockResolvedValue({
      issueDate: "2026-12-01",
      amount: 2480,
      description: "タクシー利用",
      accountItemName: "旅費交通費",
      taxName: "課対仕入10%",
    });
    vi.mocked(extractReceiptOcr).mockResolvedValue({
      issueDate: "2026-12-01",
      amount: 2480,
      description: "タクシー",
      accountItemName: "旅費交通費",
      taxName: "課対仕入10%",
    });

    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/internal/receipt-ocr-compare", {
        method: "POST",
        headers: {
          authorization: "Bearer check-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          imageBase64: "abc123",
          mimeType: "application/pdf",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(extractGeminiReceiptOcr).toHaveBeenCalledOnce();
    expect(extractReceiptOcr).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toEqual({
      ok: true,
      gemini: {
        ok: true,
        result: {
          issueDate: "2026-12-01",
          amount: 2480,
          description: "タクシー利用",
          accountItemName: "旅費交通費",
          taxName: "課対仕入10%",
        },
      },
      claude: {
        ok: true,
        result: {
          issueDate: "2026-12-01",
          amount: 2480,
          description: "タクシー",
          accountItemName: "旅費交通費",
          taxName: "課対仕入10%",
        },
      },
    });
  });
});
