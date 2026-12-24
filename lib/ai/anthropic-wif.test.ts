import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/oidc", () => ({
  getVercelOidcToken: vi.fn(async () => "vercel-oidc-subject-token"),
}));

const ENV = {
  ANTHROPIC_FEDERATION_RULE_ID: "fdrl_testruleid01",
  ANTHROPIC_ORGANIZATION_ID: "00000000-0000-4000-8000-000000000001",
  ANTHROPIC_SERVICE_ACCOUNT_ID: "svac_testservice01",
  ANTHROPIC_WORKSPACE_ID: "wrkspc_testworkspace01",
};

function stubEnv() {
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value);
}

describe("readAnthropicWifConfig", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns the four ANTHROPIC_* values when all are present and well formed", async () => {
    const { readAnthropicWifConfig } = await import("./anthropic-wif");
    expect(readAnthropicWifConfig(ENV)).toEqual({
      federationRuleId: "fdrl_testruleid01",
      organizationId: "00000000-0000-4000-8000-000000000001",
      serviceAccountId: "svac_testservice01",
      workspaceId: "wrkspc_testworkspace01",
    });
  });

  it("returns null and logs only the env names, never the values", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { readAnthropicWifConfig } = await import("./anthropic-wif");
    const config = readAnthropicWifConfig({
      ...ENV,
      ANTHROPIC_FEDERATION_RULE_ID: "not-a-rule",
      ANTHROPIC_SERVICE_ACCOUNT_ID: undefined,
    });
    expect(config).toBeNull();
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).toContain("ANTHROPIC_FEDERATION_RULE_ID");
    expect(logged).toContain("ANTHROPIC_SERVICE_ACCOUNT_ID");
    expect(logged).not.toContain("not-a-rule");
  });
});

describe("Claude API via Vercel OIDC", () => {
  beforeEach(() => {
    vi.resetModules();
    stubEnv();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("exchanges a fresh Vercel OIDC token and calls Claude with the minted bearer", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://api.anthropic.com/v1/oauth/token") {
        return Response.json({ access_token: "anthropic-federated-token" });
      }
      if (url === "https://api.anthropic.com/v1/messages") {
        return Response.json({
          content: [{ type: "text", text: "pong" }],
        });
      }
      return new Response("unexpected host", { status: 599 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { getVercelOidcToken } = await import("@vercel/oidc");
    const { createClaudeTextMessage } = await import("./claude");
    const result = await createClaudeTextMessage("ping", { maxTokens: 1024 });

    expect(result).toEqual({ model: "claude-sonnet-5-6", text: "pong" });
    expect(getVercelOidcToken).toHaveBeenCalledWith({
      audience: "https://api.anthropic.com",
      skipCache: true,
    });

    const tokenCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.anthropic.com/v1/oauth/token",
    );
    expect(JSON.parse(String(tokenCall?.[1]?.body))).toEqual({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: "vercel-oidc-subject-token",
      federation_rule_id: "fdrl_testruleid01",
      organization_id: "00000000-0000-4000-8000-000000000001",
      service_account_id: "svac_testservice01",
      workspace_id: "wrkspc_testworkspace01",
    });

    const messageCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.anthropic.com/v1/messages",
    );
    expect(new Headers(messageCall?.[1]?.headers).get("authorization")).toBe(
      "Bearer anthropic-federated-token",
    );
    expect(new Headers(messageCall?.[1]?.headers).get("x-api-key")).toBeNull();
    expect(JSON.parse(String(messageCall?.[1]?.body))).toMatchObject({
      model: "claude-sonnet-5-6",
      max_tokens: 1024,
      output_config: { effort: "low" },
    });
  });

  it("fails closed when the token exchange is rejected, without logging the assertion", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { message: "assertion vercel-oidc-subject-token rejected" } },
          { status: 401 },
        ),
      ),
    );
    const { AnthropicWifError } = await import("./anthropic-wif");
    const { createClaudeTextMessage } = await import("./claude");

    await expect(
      createClaudeTextMessage("ping", { maxTokens: 1024 }),
    ).rejects.toBeInstanceOf(AnthropicWifError);
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(logged).not.toContain("vercel-oidc-subject-token");
    expect(logged).not.toContain("rejected");
  });

  it("sends a receipt image to Claude and parses the JSON reply", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://api.anthropic.com/v1/oauth/token") {
        return Response.json({ access_token: "anthropic-federated-token" });
      }
      if (url === "https://api.anthropic.com/v1/messages") {
        return Response.json({
          content: [
            {
              type: "text",
              text: '```json\n{"issueDate":"2026-12-01","amount":2480}\n```',
            },
          ],
        });
      }
      return new Response("unexpected host", { status: 599 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { createClaudeJsonWithImage } = await import("./claude");
    const result = await createClaudeJsonWithImage<{
      issueDate: string;
      amount: number;
    }>("read receipt", "abc123", "image/png", { maxTokens: 2048 });

    expect(result).toEqual({ issueDate: "2026-12-01", amount: 2480 });
    const messageCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.anthropic.com/v1/messages",
    );
    expect(JSON.parse(String(messageCall?.[1]?.body))).toMatchObject({
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: "image/png",
                data: "abc123",
              },
            },
            { type: "text", text: "read receipt" },
          ],
        },
      ],
    });
  });

  it("sends a PDF receipt as a Claude document block", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://api.anthropic.com/v1/oauth/token") {
        return Response.json({ access_token: "anthropic-federated-token" });
      }
      if (url === "https://api.anthropic.com/v1/messages") {
        return Response.json({
          content: [{ type: "text", text: '{"issueDate":"2026-12-01","amount":2480}' }],
        });
      }
      return new Response("unexpected host", { status: 599 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { createClaudeJsonWithImage } = await import("./claude");
    await createClaudeJsonWithImage(
      "read receipt",
      "pdf123",
      "application/pdf",
      { maxTokens: 2048 },
    );

    const messageCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.anthropic.com/v1/messages",
    );
    expect(JSON.parse(String(messageCall?.[1]?.body))).toMatchObject({
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: {
                type: "base64",
                media_type: "application/pdf",
                data: "pdf123",
              },
            },
            { type: "text", text: "read receipt" },
          ],
        },
      ],
    });
  });

  it("rejects HEIC before calling Claude", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const { AnthropicWifError } = await import("./anthropic-wif");
    const { createClaudeJsonWithImage, CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE } =
      await import("./claude");

    await expect(
      createClaudeJsonWithImage("read receipt", "heic123", "image/heic", {
        maxTokens: 2048,
      }),
    ).rejects.toThrow(CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(AnthropicWifError).toBeDefined();
  });

  it("rejects a null JSON reply from Claude", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        const url = String(input);
        if (url === "https://api.anthropic.com/v1/oauth/token") {
          return Response.json({ access_token: "anthropic-federated-token" });
        }
        return Response.json({
          content: [{ type: "text", text: "null" }],
        });
      }),
    );
    const { createClaudeJsonWithImage } = await import("./claude");
    const { ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE } = await import(
      "./anthropic-wif"
    );

    await expect(
      createClaudeJsonWithImage("read receipt", "abc123", "image/png", {
        maxTokens: 2048,
      }),
    ).rejects.toThrow(ANTHROPIC_WIF_REQUEST_FAILED_MESSAGE);
  });
});
