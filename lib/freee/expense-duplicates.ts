import { isE2ETestMode } from "@/lib/e2e/fixtures";
import {
  expenseIdentityFromDeal,
  type ExpenseIdentity,
} from "@/lib/expenses/duplicate-expense";
import type { FreeeAuth } from "@/lib/freee/accounting";

const ACCOUNTING_API_BASE = "https://api.freee.co.jp/api/1";
const PAGE_SIZE = 100;
const MAX_PAGES = 30;

const e2eIdentities: ExpenseIdentity[] = [
  {
    issueDate: "2026-04-01",
    amount: 1500,
    accountItemId: 2,
    description: "サンプル文具",
  },
  {
    issueDate: "2026-04-01",
    amount: 1500,
    accountItemId: 1,
    description: "タクシー",
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseListedDeal(value: unknown): {
  issueDate: string;
  amount: number;
  details: Array<{ accountItemId?: number; description?: string | null }>;
} | null {
  if (
    !isRecord(value) ||
    typeof value.issue_date !== "string" ||
    typeof value.amount !== "number"
  ) {
    return null;
  }

  const details = Array.isArray(value.details)
    ? value.details.flatMap((detail) => {
        if (!isRecord(detail)) {
          return [];
        }
        return [
          {
            accountItemId:
              typeof detail.account_item_id === "number"
                ? detail.account_item_id
                : undefined,
            description:
              typeof detail.description === "string"
                ? detail.description
                : null,
          },
        ];
      })
    : [];

  return {
    issueDate: value.issue_date,
    amount: value.amount,
    details,
  };
}

export async function listExpenseIdentitiesOnDate(
  auth: FreeeAuth,
  issueDate: string,
): Promise<ExpenseIdentity[]> {
  if (isE2ETestMode()) {
    return e2eIdentities.filter((row) => row.issueDate === issueDate);
  }

  const identities: ExpenseIdentity[] = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      company_id: auth.companyId,
      type: "expense",
      start_issue_date: issueDate,
      end_issue_date: issueDate,
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    });
    const response = await fetch(`${ACCOUNTING_API_BASE}/deals?${params}`, {
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
      },
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(
        `freee accounting API request failed: ${response.status}`,
      );
    }

    const data: unknown = await response.json();
    if (!isRecord(data) || !Array.isArray(data.deals)) {
      throw new Error("freee deals response is invalid");
    }

    for (const row of data.deals) {
      const deal = parseListedDeal(row);
      if (!deal) {
        continue;
      }
      const identity = expenseIdentityFromDeal(deal);
      if (identity) {
        identities.push(identity);
      }
    }

    if (data.deals.length < PAGE_SIZE) {
      break;
    }
    if (page === MAX_PAGES - 1) {
      throw new Error("expense duplicate lookup truncated");
    }
  }

  return identities;
}
