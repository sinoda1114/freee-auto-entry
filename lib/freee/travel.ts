import type { FreeeAuth } from "./accounting";
import {
  freeeFetch,
  isRecord,
  parseWalletTransaction,
  type WalletTransaction,
} from "./wallet";
import {
  createE2ETravelDeal,
  e2eTravelTransactions,
  findE2ETravelDeal,
  isE2ETestMode,
} from "@/lib/e2e/fixtures";

const PAGE_SIZE = 100;
const MAX_PAGES = 30;

interface DateRange {
  startDate: string;
  endDate: string;
}

/** 途中で打ち切ると、振込の見落としや二重登録につながるので、読み切れなければ失敗にする。 */
async function fetchAll(
  auth: FreeeAuth,
  resource: "wallet_txns" | "deals",
  query: Record<string, string>,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      company_id: auth.companyId,
      ...query,
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    });
    const data = await freeeFetch(auth, `/${resource}?${params}`, {
      cache: "no-store",
    });
    const batch = isRecord(data) ? data[resource] : undefined;
    if (!Array.isArray(batch)) {
      throw new Error(`freee ${resource} response is invalid`);
    }
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
  throw new Error(`freee ${resource} lookup truncated`);
}

export async function listAllExpenseTransactions(
  auth: FreeeAuth,
  range: DateRange,
): Promise<WalletTransaction[]> {
  if (isE2ETestMode()) return e2eTravelTransactions();
  const rows = await fetchAll(auth, "wallet_txns", {
    entry_side: "expense",
    start_date: range.startDate,
    end_date: range.endDate,
  });
  return rows.map(parseWalletTransaction);
}

/** 勘定科目では絞らない。登録後に freee で科目を直した取引も、登録済みと分かるようにする。 */
export async function findDealIdByRef(
  auth: FreeeAuth,
  input: DateRange & { ref: string },
): Promise<number | null> {
  if (isE2ETestMode()) return findE2ETravelDeal(input.ref);
  const rows = await fetchAll(auth, "deals", {
    type: "expense",
    start_issue_date: input.startDate,
    end_issue_date: input.endDate,
  });
  const found = rows.find(
    (row) => isRecord(row) && row.ref_number === input.ref,
  );
  if (!isRecord(found)) return null;
  if (typeof found.id !== "number") {
    throw new Error("freee deals response is invalid");
  }
  return found.id;
}

/** 明細から取引を作り、その明細を消し込む。取引だけを作る POST /deals では、明細が未処理のまま残る。 */
export async function createDealFromTransaction(
  auth: FreeeAuth,
  transactionId: number,
  input: {
    ref: string;
    amount: number;
    accountItemId: number;
    taxCode: number;
    description: string;
    tagId: number;
  },
): Promise<number> {
  if (isE2ETestMode()) return createE2ETravelDeal(transactionId, input.ref);
  const data = await freeeFetch(
    auth,
    `/wallet_txns/${transactionId}/create_deal`,
    {
      method: "POST",
      body: JSON.stringify({
        company_id: Number(auth.companyId),
        ref: input.ref,
        deal_lines: [
          {
            amount: input.amount,
            account_item_id: input.accountItemId,
            tax_code: input.taxCode,
            description: input.description,
            tag_ids: [input.tagId],
          },
        ],
      }),
    },
  );
  const dealId =
    isRecord(data) && Array.isArray(data.deal_ids) ? data.deal_ids[0] : null;
  if (typeof dealId !== "number") {
    throw new Error("freee create_deal response is invalid");
  }
  return dealId;
}
