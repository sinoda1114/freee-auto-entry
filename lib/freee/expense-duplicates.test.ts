import { afterEach, describe, expect, it, vi } from "vitest";
import { listExpenseIdentitiesOnDate } from "./expense-duplicates";

const auth = { accessToken: "token-abc", companyId: "11122591" };

function jsonResponse(body: unknown) {
  return { ok: true, json: async () => body };
}

describe("listExpenseIdentitiesOnDate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("reads that day's expenses and skips deals without an account", async () => {
    vi.stubEnv("E2E_TEST_MODE", "");
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        deals: [
          {
            issue_date: "2026-04-01",
            amount: 1500,
            details: [
              { account_item_id: 2, description: "  サンプル文具  " },
            ],
          },
          {
            issue_date: "2026-04-01",
            amount: 999,
            details: [{ description: "科目なし" }],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const rows = await listExpenseIdentitiesOnDate(auth, "2026-04-01");

    expect(rows).toEqual([
      {
        issueDate: "2026-04-01",
        amount: 1500,
        accountItemId: 2,
        description: "サンプル文具",
      },
    ]);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("type=expense");
    expect(url).toContain("start_issue_date=2026-04-01");
    expect(url).toContain("end_issue_date=2026-04-01");
    expect(url).toContain("company_id=11122591");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[1]?.headers["Content-Type"]).toBeUndefined();
  });

  it("rejects a truncated scan instead of returning a partial list", async () => {
    vi.stubEnv("E2E_TEST_MODE", "");
    const deals = Array.from({ length: 100 }, () => ({
      issue_date: "2026-04-01",
      amount: 1,
      details: [{ account_item_id: 2, description: "x" }],
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ deals })),
    );

    await expect(
      listExpenseIdentitiesOnDate(auth, "2026-04-01"),
    ).rejects.toThrow(/truncated/);
  });
});
