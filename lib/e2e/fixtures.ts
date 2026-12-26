import type { AccountItem, TaxCode, Walletable } from "@/lib/freee/accounting";
import type { InvoiceSummary } from "@/lib/freee/invoice";
import type { UserMatcher, WalletTransaction } from "@/lib/freee/wallet";

export function isE2ETestMode(): boolean {
  return process.env.E2E_TEST_MODE === "1";
}

/** E2E の個人事業主事業所。Playwright の route mock はサーバー fetch を拾えない。 */
export const E2E_SOLE_PROPRIETOR_COMPANY_ID = "11040830";

export function e2eOrgCodeForCompany(companyId: string): 1 | 2 {
  return companyId === E2E_SOLE_PROPRIETOR_COMPANY_ID ? 2 : 1;
}

export const e2eWalletTransactions: WalletTransaction[] = [
  {
    id: 101,
    companyId: "11122591",
    date: "2026-07-01",
    amount: -260,
    dueAmount: -260,
    entrySide: "expense",
    walletableType: "credit_card",
    walletableId: 20,
    description: "Microsoft 365",
    status: 1,
    ruleMatched: false,
  },
  {
    id: 102,
    companyId: "11122591",
    date: "2026-07-02",
    amount: -980,
    dueAmount: -980,
    entrySide: "expense",
    walletableType: "credit_card",
    walletableId: 20,
    description: "DAZN サブスク",
    status: 1,
    ruleMatched: false,
  },
  {
    id: 103,
    companyId: "11122591",
    date: "2026-07-03",
    amount: 50000,
    dueAmount: 50000,
    entrySide: "income",
    walletableType: "bank_account",
    walletableId: 10,
    description: "振込 カ）ABC",
    status: 1,
    ruleMatched: false,
  },
];

export const e2eUserMatchers: UserMatcher[] = [
  {
    id: 9,
    entrySide: "expense",
    description: "Microsoft 365",
    condition: 3,
    priority: 1,
    act: 1,
    active: true,
    accountItemName: "通信費",
    taxName: "課対仕入10%",
  },
  {
    id: 10,
    entrySide: "expense",
    description: "Amazon",
    condition: 0,
    priority: 2,
    act: 0,
    active: true,
    accountItemName: "消耗品費",
    taxName: "課対仕入10%",
  },
  {
    id: 11,
    entrySide: "income",
    description: "振込 カ）ABC",
    condition: 3,
    priority: 1,
    act: 1,
    active: true,
    accountItemName: "売上高",
    taxName: "課税売上10%",
  },
];

export function mutateE2EUserMatcher(updated: UserMatcher): void {
  const index = e2eUserMatchers.findIndex((m) => m.id === updated.id);
  if (index !== -1) {
    e2eUserMatchers[index] = updated;
  }
}

export const e2eAccountItems: AccountItem[] = [
  { id: 1, name: "通信費", defaultTaxCode: 136 },
  { id: 2, name: "消耗品費", defaultTaxCode: 136 },
  { id: 3, name: "売上高", defaultTaxCode: 129 },
  { id: 4, name: "租税公課", defaultTaxCode: 0 },
  { id: 5, name: "広告宣伝費", defaultTaxCode: 34 },
  { id: 6, name: "旅費交通費", defaultTaxCode: 136 },
];

export const e2eTaxCodes: TaxCode[] = [
  { code: 136, name: "課対仕入10%" },
  { code: 108, name: "課対仕入8%" },
  { code: 129, name: "課税売上10%" },
];

export const e2eWalletables: Walletable[] = [
  { id: 10, name: "メイン口座" },
  { id: 20, name: "法人カード" },
];

export const e2eInvoiceSummaries: InvoiceSummary[] = [
  {
    id: 1001,
    companyId: "11122591",
    invoiceNumber: "2024100001",
    subject: "古い請求（2024）",
    billingDate: "2024-10-31",
    sendingStatus: "sent",
    paymentStatus: "unsettled",
    dealStatus: "unregistered",
    totalAmount: 1210000,
    partnerId: 1,
    partnerName: "旧取引先",
    reportUrl: "https://invoice.freee.co.jp/download/1001",
  },
  {
    id: 2001,
    companyId: "11122591",
    invoiceNumber: "INV-2026-001",
    subject: "7月分 サービス費用",
    billingDate: "2026-07-01",
    sendingStatus: "unsent",
    paymentStatus: "unsettled",
    dealStatus: "unregistered",
    totalAmount: 110000,
    partnerId: 1,
    partnerName: "株式会社サンプル",
    reportUrl: "https://invoice.freee.co.jp/download/2001",
  },
  {
    id: 2002,
    companyId: "11122591",
    invoiceNumber: "2026070023",
    subject: "AWS運用保守 6月分",
    billingDate: "2026-07-07",
    sendingStatus: "sent",
    paymentStatus: "unsettled",
    dealStatus: "unregistered",
    totalAmount: 22000,
    partnerId: 55,
    partnerName: "エヴァワット",
    reportUrl: "https://invoice.freee.co.jp/download/2002",
  },
];

const e2eTravelDeals = new Map<string, number>();

export function e2eTravelTransactions(): WalletTransaction[] {
  const transfer = {
    companyId: "11122591",
    entrySide: "expense",
    walletableType: "bank_account",
    walletableId: 10,
    description: "振込 サンプル タロウ",
    ruleMatched: false,
  } as const;
  return [
    { id: 201, date: "2026-07-15", amount: 45000 },
    { id: 202, date: "2026-07-20", amount: 30000 },
    { id: 203, date: "2026-07-21", amount: 30000 },
  ].map((row) => ({ ...transfer, ...row, dueAmount: row.amount, status: 1 }));
}

export function findE2ETravelDeal(ref: string): number | null {
  return e2eTravelDeals.get(ref) ?? null;
}

export function createE2ETravelDeal(transactionId: number, ref: string): number {
  const dealId = 70000 + transactionId;
  e2eTravelDeals.set(ref, dealId);
  return dealId;
}
