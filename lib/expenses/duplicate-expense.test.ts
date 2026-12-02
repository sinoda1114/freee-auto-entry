import { describe, expect, it } from "vitest";
import {
  expenseIdentityFromDeal,
  findDuplicateExpenses,
  normalizeExpenseDescription,
  type ExpenseIdentity,
} from "./duplicate-expense";

const stationery: ExpenseIdentity = {
  issueDate: "2026-04-01",
  amount: 1500,
  accountItemId: 2,
  description: "サンプル文具",
};

const taxi: ExpenseIdentity = {
  issueDate: "2026-04-01",
  amount: 1500,
  accountItemId: 8,
  description: "タクシー",
};

describe("normalizeExpenseDescription", () => {
  it("treats a blank description as none", () => {
    expect(normalizeExpenseDescription(null)).toBeNull();
    expect(normalizeExpenseDescription(undefined)).toBeNull();
    expect(normalizeExpenseDescription("")).toBeNull();
    expect(normalizeExpenseDescription(" \n\t ")).toBeNull();
  });

  it("trims surrounding spaces and keeps the text", () => {
    expect(normalizeExpenseDescription("  サンプル文具  ")).toBe(
      "サンプル文具",
    );
  });

  it("treats an ideographic space as none", () => {
    expect(normalizeExpenseDescription("\u3000")).toBeNull();
    expect(normalizeExpenseDescription("\u3000サンプル文具\u3000")).toBe(
      "サンプル文具",
    );
  });
});

describe("findDuplicateExpenses", () => {
  it("matches the same date and amount when the account and description differ", () => {
    expect(
      findDuplicateExpenses(
        { issueDate: "2026-04-01", amount: 1500 },
        [stationery, taxi],
      ),
    ).toEqual([stationery, taxi]);
  });

  it("does not match a different date or amount", () => {
    expect(
      findDuplicateExpenses(
        { issueDate: "2026-04-02", amount: 1500 },
        [stationery],
      ),
    ).toEqual([]);
    expect(
      findDuplicateExpenses(
        { issueDate: "2026-04-01", amount: 1501 },
        [stationery],
      ),
    ).toEqual([]);
  });
});

describe("expenseIdentityFromDeal", () => {
  it("uses the account line's own description", () => {
    expect(
      expenseIdentityFromDeal({
        issueDate: "2026-04-01",
        amount: 1500,
        details: [
          { accountItemId: 2, description: "  サンプル文具  " },
          { description: "別明細" },
        ],
      }),
    ).toEqual(stationery);
    expect(
      expenseIdentityFromDeal({
        issueDate: "2026-04-01",
        amount: 1500,
        details: [
          { accountItemId: 2, description: "  " },
          { description: "別明細" },
        ],
      }),
    ).toEqual({ ...stationery, description: null });
  });

  it("returns null when the deal has no account", () => {
    expect(
      expenseIdentityFromDeal({
        issueDate: "2026-04-01",
        amount: 1500,
        details: [{ description: "サンプル文具" }],
      }),
    ).toBeNull();
  });
});
