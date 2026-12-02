export interface ExpenseIdentity {
  issueDate: string;
  amount: number;
  accountItemId: number;
  description: string | null;
}

export interface ExpenseDuplicateMatch {
  accountItemId: number;
  accountItemName: string | null;
  description: string | null;
}

export interface ExpenseDuplicateWarning {
  issueDate: string;
  amount: number;
  matches: ExpenseDuplicateMatch[];
}

export interface ExpenseDealDetail {
  accountItemId?: number | null;
  description?: string | null;
}

/** 前後の空白を除き、中身が空なら摘要なし（null）にする。 */
export function normalizeExpenseDescription(
  description: string | null | undefined,
): string | null {
  if (description == null) {
    return null;
  }
  const trimmed = description.trim();
  return trimmed === "" ? null : trimmed;
}

export function expenseIdentityFromDeal(deal: {
  issueDate: string;
  amount: number;
  details: readonly ExpenseDealDetail[];
}): ExpenseIdentity | null {
  const detail = deal.details.find(
    (item) => typeof item.accountItemId === "number",
  );
  if (detail?.accountItemId == null) {
    return null;
  }

  return {
    issueDate: deal.issueDate,
    amount: deal.amount,
    accountItemId: detail.accountItemId,
    description: normalizeExpenseDescription(detail.description),
  };
}

export function findDuplicateExpenses(
  candidate: { issueDate: string; amount: number },
  existing: readonly ExpenseIdentity[],
): ExpenseIdentity[] {
  return existing.filter(
    (row) =>
      row.issueDate === candidate.issueDate &&
      row.amount === candidate.amount,
  );
}
