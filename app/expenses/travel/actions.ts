"use server";

import {
  getAccountItems,
  getTaxCodes,
  resolveSelectableTax,
  type FreeeAuth,
} from "@/lib/freee/accounting";
import { getAppMemoTagId } from "@/lib/freee/memo-tag";
import { getValidFreeeAuth } from "@/lib/freee/session-client";
import {
  createDealFromTransaction,
  findDealIdByRef,
  listAllExpenseTransactions,
} from "@/lib/freee/travel";
import { formatTokyoDate } from "@/lib/date";
import { getTravelNoteOrigin, TRAVEL_COMPANY_ID } from "@/lib/travel/config";
import {
  parseTravelHandoff,
  travelDescription,
  travelRef,
  travelReturnUrl,
  type TravelHandoff,
} from "@/lib/travel/handoff";
import { findUnregisteredTransfers } from "@/lib/travel/match";

const ACCOUNT_ITEM_NAME = "旅費交通費";
/** 出発前に振り込むこともあるので、振込も登録済みの取引も、最初の出発日より前から探す。 */
const LOOKBACK_DAYS = 60;

function searchStart(items: TravelHandoff["items"]): string {
  const start = new Date(items.map((item) => item.startOn).toSorted()[0]!);
  start.setUTCDate(start.getUTCDate() - LOOKBACK_DAYS);
  return start.toISOString().slice(0, 10);
}

export interface TravelTransfer {
  id: number;
  date: string;
  description: string;
  taxCode: number;
  taxName: string;
}

export type TravelState =
  | { status: "login" }
  | { status: "otherCompany" }
  | { status: "registered"; returnUrl: string }
  | {
      status: "ready";
      accountItemName: string;
      description: string;
      total: number;
      items: TravelHandoff["items"];
      transfers: TravelTransfer[];
    }
  | { status: "noTransfer"; total: number }
  | { status: "error"; message: string };

interface Plan {
  registeredDealId: number | null;
  accountItemId: number;
  transfers: TravelTransfer[];
}

async function planFor(auth: FreeeAuth, handoff: TravelHandoff): Promise<Plan> {
  const range = {
    startDate: searchStart(handoff.items),
    endDate: formatTokyoDate(),
  };
  const [accountItems, taxCodes, transactions, registeredDealId] = await Promise.all([
    getAccountItems(auth),
    getTaxCodes(auth),
    listAllExpenseTransactions(auth, range),
    findDealIdByRef(auth, { ...range, ref: travelRef(handoff) }),
  ]);
  const accountItem = accountItems.find(
    (item) => item.name === ACCOUNT_ITEM_NAME,
  );
  if (!accountItem) {
    throw new Error(`勘定科目「${ACCOUNT_ITEM_NAME}」がありません`);
  }
  const transfers = findUnregisteredTransfers(transactions, handoff.total).map(
    ({ id, date, description }) => {
      const tax = resolveSelectableTax(
        accountItem.defaultTaxCode,
        taxCodes,
        date,
      );
      if (!tax) throw new Error(`「${ACCOUNT_ITEM_NAME}」の税区分がありません`);
      return { id, date, description, taxCode: tax.code, taxName: tax.name };
    },
  );
  return { registeredDealId, accountItemId: accountItem.id, transfers };
}

async function withHandoff(
  encoded: string,
  failure: string,
  run: (auth: FreeeAuth, handoff: TravelHandoff) => Promise<TravelState>,
): Promise<TravelState> {
  const handoff = parseTravelHandoff(encoded);
  if (!handoff) {
    return {
      status: "error",
      message:
        "受け取った内容を読み取れませんでした。何も登録していません。出張手当ノートから、もう一度開いてください。",
    };
  }
  // 海外出張の日当は、勘定科目の既定の税区分と扱いが違う
  if (handoff.items.some((item) => item.region === "overseas")) {
    return {
      status: "error",
      message:
        "海外出張が含まれているため、この画面では登録できません。税区分が国内と違います。何も登録していません。",
    };
  }
  const auth = await getValidFreeeAuth().catch((error: unknown) => {
    console.error("travel auth", error);
    return null;
  });
  if (!auth) return { status: "login" };
  if (auth.companyId !== TRAVEL_COMPANY_ID) return { status: "otherCompany" };
  try {
    return await run(auth, handoff);
  } catch (error) {
    console.error("travel", error);
    return { status: "error", message: failure };
  }
}

const registered = (handoff: TravelHandoff, dealId: number): TravelState => ({
  status: "registered",
  returnUrl: travelReturnUrl(getTravelNoteOrigin(), handoff.requestId, dealId),
});

export async function loadTravelAction(encoded: string): Promise<TravelState> {
  return withHandoff(
    encoded,
    "freee の明細を確認できませんでした。何も登録していません。時間をおいて、もう一度お試しください。",
    async (auth, handoff) => {
      const plan = await planFor(auth, handoff);
      if (plan.registeredDealId !== null) {
        return registered(handoff, plan.registeredDealId);
      }
      if (plan.transfers.length === 0) {
        return { status: "noTransfer", total: handoff.total };
      }
      return {
        status: "ready",
        accountItemName: ACCOUNT_ITEM_NAME,
        description: travelDescription(handoff),
        total: handoff.total,
        items: handoff.items,
        transfers: plan.transfers,
      };
    },
  );
}

/** 画面で見た後に状況が変わっていることがあるので、登録の直前に読み直して判断する。 */
export async function registerTravelAction(
  encoded: string,
  transferId: number,
): Promise<TravelState> {
  return withHandoff(
    encoded,
    "freee に登録できたか確認できませんでした。もう一度開くと、登録済みかどうかを確かめてから続けます。",
    async (auth, handoff) => {
      const plan = await planFor(auth, handoff);
      if (plan.registeredDealId !== null) {
        return registered(handoff, plan.registeredDealId);
      }
      const transfer = plan.transfers.find(({ id }) => id === transferId);
      if (!transfer) {
        return {
          status: "error",
          message:
            "この振込は、すでに処理されています。何も登録していません。もう一度開いて確認してください。",
        };
      }
      const dealId = await createDealFromTransaction(auth, transfer.id, {
        ref: travelRef(handoff),
        amount: handoff.total,
        accountItemId: plan.accountItemId,
        taxCode: transfer.taxCode,
        description: travelDescription(handoff),
        tagId: await getAppMemoTagId(auth),
      });
      return registered(handoff, dealId);
    },
  );
}
