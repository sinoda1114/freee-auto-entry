import { describe, expect, it } from "vitest";
import {
  descriptionAfterDuplicateCheck,
  descriptionAsTextInput,
  expenseIdentityFromDeal,
  findDuplicateExpense,
  normalizeExpenseDescription,
  type ExpenseIdentity,
} from "./duplicate-expense";

const base: ExpenseIdentity = {
  issueDate: "2026-04-01",
  amount: 1500,
  accountItemId: 2,
  description: "サンプル文具",
};

describe("descriptionAsTextInput", () => {
  it("removes line breaks before the description is compared", () => {
    expect(descriptionAsTextInput("サンプル\r\n文具")).toBe("サンプル文具");
    expect(descriptionAsTextInput("サンプル文具")).toBe("サンプル文具");
  });

  it("keeps a description edited while the check is in flight", () => {
    expect(descriptionAfterDuplicateCheck("サンプル\n文具", "サンプル文具")).toBe(
      "サンプル文具",
    );
    expect(descriptionAfterDuplicateCheck("訂正後", "サンプル文具")).toBe(
      "訂正後",
    );
  });
});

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

describe("findDuplicateExpense", () => {
  it("matches the same date, amount, account, and description", () => {
    expect(findDuplicateExpense(base, [base])).toEqual(base);
  });

  it("does not match a different date, amount, account, or description", () => {
    expect(
      findDuplicateExpense({ ...base, issueDate: "2026-04-02" }, [base]),
    ).toBeNull();
    expect(findDuplicateExpense({ ...base, amount: 1501 }, [base])).toBeNull();
    expect(
      findDuplicateExpense({ ...base, accountItemId: 3 }, [base]),
    ).toBeNull();
    expect(
      findDuplicateExpense({ ...base, description: "別の品" }, [base]),
    ).toBeNull();
  });

  it("matches blank descriptions with each other, including surrounding spaces", () => {
    const existing: ExpenseIdentity = { ...base, description: null };
    expect(
      findDuplicateExpense({ ...existing, description: "  " }, [existing]),
    ).toEqual(existing);
    expect(
      findDuplicateExpense({ ...existing, description: "" }, [
        { ...existing, description: " \t " },
      ]),
    ).toEqual({ ...existing, description: " \t " });
  });

  it("does not match a blank description with a filled one", () => {
    expect(
      findDuplicateExpense({ ...base, description: "   " }, [base]),
    ).toBeNull();
    expect(
      findDuplicateExpense(base, [{ ...base, description: null }]),
    ).toBeNull();
  });

  it("matches when an existing description differs only by a line break", () => {
    expect(
      findDuplicateExpense(base, [{ ...base, description: "サンプル\r\n文具" }]),
    ).toEqual({ ...base, description: "サンプル\r\n文具" });
  });

  it("matches a description that differs only by surrounding spaces", () => {
    expect(
      findDuplicateExpense({ ...base, description: "  サンプル文具\n" }, [
        base,
      ]),
    ).toEqual(base);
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
    ).toEqual(base);
    expect(
      expenseIdentityFromDeal({
        issueDate: "2026-04-01",
        amount: 1500,
        details: [
          { accountItemId: 2, description: "  " },
          { description: "別明細" },
        ],
      }),
    ).toEqual({ ...base, description: null });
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
