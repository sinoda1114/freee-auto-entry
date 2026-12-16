"use server";

import {
  isRecentExpenseLimit,
  type RecentExpenseLimit,
  type RecentExpensesLoad,
} from "@/lib/expenses/recent-expense-list";
import { getAccountItems } from "@/lib/freee/accounting";
import { isExpenseCompany } from "@/lib/freee/company-policy";
import { listRecentRegisteredExpenses } from "@/lib/freee/recent-expenses";
import { getValidFreeeAuth } from "@/lib/freee/session-client";

const unavailable: RecentExpensesLoad = { rows: [], unavailable: true };

export async function loadRecentExpensesAction(
  companyId: string,
  limit: RecentExpenseLimit,
): Promise<RecentExpensesLoad> {
  if (!isRecentExpenseLimit(limit) || companyId.trim() === "") {
    return unavailable;
  }

  const auth = await getValidFreeeAuth();
  if (
    !auth ||
    auth.companyId !== companyId ||
    !isExpenseCompany(auth.companyId)
  ) {
    return unavailable;
  }

  try {
    const accountItems = await getAccountItems(auth);
    const rows = await listRecentRegisteredExpenses(auth, accountItems, limit);
    return { rows, unavailable: false };
  } catch {
    return unavailable;
  }
}
