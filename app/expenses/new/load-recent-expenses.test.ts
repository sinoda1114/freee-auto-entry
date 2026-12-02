import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentExpenseLimit } from "@/lib/expenses/recent-expense-list";

const getValidFreeeAuthMock = vi.fn();
const getAccountItemsMock = vi.fn();
const listRecentRegisteredExpensesMock = vi.fn();

vi.mock("@/lib/freee/session-client", () => ({
  getValidFreeeAuth: () => getValidFreeeAuthMock(),
}));
vi.mock("@/lib/freee/accounting", () => ({
  getAccountItems: () => getAccountItemsMock(),
}));
vi.mock("@/lib/freee/recent-expenses", () => ({
  listRecentRegisteredExpenses: (...args: unknown[]) =>
    listRecentRegisteredExpensesMock(...args),
}));

import { loadRecentExpensesAction } from "./load-recent-expenses";

const auth = { accessToken: "token-abc", companyId: "11122591" };
const accountItems = [{ id: 10, name: "消耗品費", defaultTaxCode: 136 }];

describe("loadRecentExpensesAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not call freee for a count other than 5, 50, or 100", async () => {
    const result = await loadRecentExpensesAction(
      "11122591",
      30 as RecentExpenseLimit,
    );

    expect(result).toEqual({ rows: [], unavailable: true });
    expect(getValidFreeeAuthMock).not.toHaveBeenCalled();
    expect(listRecentRegisteredExpensesMock).not.toHaveBeenCalled();
  });

  it("loads only the requested count for an expense company", async () => {
    getValidFreeeAuthMock.mockResolvedValue(auth);
    getAccountItemsMock.mockResolvedValue(accountItems);
    const rows = [
      {
        id: 8,
        issueDate: "2026-10-08",
        amount: 800,
        description: "文具",
        accountItemName: "消耗品費",
      },
    ];
    listRecentRegisteredExpensesMock.mockResolvedValue(rows);

    const result = await loadRecentExpensesAction("11122591", 50);

    expect(result).toEqual({ rows, unavailable: false });
    expect(listRecentRegisteredExpensesMock).toHaveBeenCalledWith(
      auth,
      accountItems,
      50,
    );
  });

  it("does not load expenses for a different company than the session", async () => {
    getValidFreeeAuthMock.mockResolvedValue(auth);

    const result = await loadRecentExpensesAction("11040830", 5);

    expect(result).toEqual({ rows: [], unavailable: true });
    expect(getAccountItemsMock).not.toHaveBeenCalled();
    expect(listRecentRegisteredExpensesMock).not.toHaveBeenCalled();
  });

  it("does not load expenses when the company cannot register them", async () => {
    getValidFreeeAuthMock.mockResolvedValue({
      accessToken: "token-abc",
      companyId: "999",
    });

    const result = await loadRecentExpensesAction("999", 100);

    expect(result).toEqual({ rows: [], unavailable: true });
    expect(getAccountItemsMock).not.toHaveBeenCalled();
    expect(listRecentRegisteredExpensesMock).not.toHaveBeenCalled();
  });

  it("reports the list as unavailable when loading fails", async () => {
    getValidFreeeAuthMock.mockResolvedValue(auth);
    getAccountItemsMock.mockResolvedValue(accountItems);
    listRecentRegisteredExpensesMock.mockRejectedValue(new Error("freee down"));

    const result = await loadRecentExpensesAction("11122591", 5);

    expect(result).toEqual({ rows: [], unavailable: true });
  });
});
