export interface RecentExpenseRow {
  id: number;
  issueDate: string;
  amount: number;
  description: string | null;
  accountItemName: string | null;
}

export interface RecentExpensesLoad {
  rows: RecentExpenseRow[];
  unavailable: boolean;
}

export const RECENT_EXPENSE_LIMITS = [
  10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
] as const;

export type RecentExpenseLimit = (typeof RECENT_EXPENSE_LIMITS)[number];

export const RECENT_EXPENSE_LIMIT: RecentExpenseLimit = 10;

export function isRecentExpenseLimit(value: unknown): value is RecentExpenseLimit {
  return (
    typeof value === "number" &&
    (RECENT_EXPENSE_LIMITS as readonly number[]).includes(value)
  );
}

/**
 * サーバがまだ返していない登録直後の行を残す。
 * id の新しい順に最大 limit 件。同じ id はサーバ側を正とする。
 */
export function mergeRecentExpenses(
  serverRows: readonly RecentExpenseRow[],
  justRegistered: readonly RecentExpenseRow[],
  limit: number = RECENT_EXPENSE_LIMIT,
): RecentExpenseRow[] {
  const byId = new Map<number, RecentExpenseRow>();
  for (const row of serverRows) {
    byId.set(row.id, row);
  }
  for (const row of justRegistered) {
    if (!byId.has(row.id)) {
      byId.set(row.id, row);
    }
  }
  return [...byId.values()]
    .sort((left, right) => right.id - left.id)
    .slice(0, limit);
}
