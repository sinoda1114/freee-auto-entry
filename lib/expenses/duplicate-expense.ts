export interface ExpenseIdentity {
  issueDate: string;
  amount: number;
  accountItemId: number;
  description: string | null;
}

export interface ExpenseDealDetail {
  accountItemId?: number | null;
  description?: string | null;
}

export function descriptionAsTextInput(description: string): string {
  return description.replace(/[\r\n]/g, "");
}

export function descriptionAfterDuplicateCheck(
  current: string,
  submitted: string,
): string {
  return descriptionAsTextInput(current) === submitted ? submitted : current;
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

export function isSameExpense(
  candidate: ExpenseIdentity,
  existing: ExpenseIdentity,
): boolean {
  return (
    candidate.issueDate === existing.issueDate &&
    candidate.amount === existing.amount &&
    candidate.accountItemId === existing.accountItemId &&
    normalizeExpenseDescription(
      descriptionAsTextInput(candidate.description ?? ""),
    ) ===
      normalizeExpenseDescription(
        descriptionAsTextInput(existing.description ?? ""),
      )
  );
}

export function findDuplicateExpense(
  candidate: ExpenseIdentity,
  existing: readonly ExpenseIdentity[],
): ExpenseIdentity | null {
  return existing.find((row) => isSameExpense(candidate, row)) ?? null;
}
