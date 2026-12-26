import {
  e2eAccountItems,
  e2eTaxCodes,
  e2eWalletables,
  isE2ETestMode,
} from "@/lib/e2e/fixtures";

const ACCOUNTING_API_BASE = "https://api.freee.co.jp/api/1";

export interface FreeeAuth {
  accessToken: string;
  companyId: string;
}

export interface AccountItem {
  id: number;
  name: string;
  defaultTaxCode: number;
}

export interface TaxCode {
  code: number;
  name: string;
}

export interface Walletable {
  id: number;
  name: string;
}

export interface Partner {
  id: number;
  name: string;
}

export interface CreatedDeal {
  id: number;
}

export interface CreateDealInput {
  issueDate: string;
  accountItemId: number;
  taxCode: number;
  amount: number;
  /** freee API では任意。空なら送らない。 */
  description?: string;
  memoTagIds?: number[];
  receiptIds?: number[];
  /** 同じリクエストで決済する。省略時は未決済のまま。 */
  payment?: {
    date: string;
    fromWalletableType:
      | "bank_account"
      | "credit_card"
      | "wallet"
      | "private_account_item";
    fromWalletableId: number;
    amount: number;
  };
}

async function freeeFetch(auth: FreeeAuth, path: string, init: RequestInit = {}) {
  const res = await fetch(`${ACCOUNTING_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`freee accounting API request failed: ${res.status} ${text}`);
  }

  return res.json();
}

function readPositiveInt(value: unknown): number | null {
  if (typeof value === "boolean" || value == null || value === "") {
    return null;
  }
  const code = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(code) || code <= 0) {
    return null;
  }
  return code;
}

function readAccountDefaultTaxCode(item: Record<string, unknown>): number {
  if (
    "default_tax_code" in item &&
    item.default_tax_code != null &&
    item.default_tax_code !== ""
  ) {
    return readPositiveInt(item.default_tax_code) ?? 0;
  }
  return readPositiveInt(item.tax_code) ?? 0;
}

export async function getAccountItems(
  auth: FreeeAuth,
  options?: { includeUnavailable?: boolean },
): Promise<AccountItem[]> {
  if (isE2ETestMode()) {
    return e2eAccountItems;
  }
  const data = await freeeFetch(
    auth,
    `/account_items?company_id=${auth.companyId}`,
  );
  return (data.account_items as Array<Record<string, unknown>>)
    .filter(
      (item) =>
        options?.includeUnavailable === true || item.available !== false,
    )
    .map((item) => ({
      id: Number(item.id),
      name: String(item.name),
      defaultTaxCode: readAccountDefaultTaxCode(item),
    }));
}

export function resolveTaxNameForAccountItem(
  accountItemName: string,
  accountItems: AccountItem[],
  taxCodes: TaxCode[],
): string | undefined {
  const accountItem = accountItems.find((item) => item.name === accountItemName);
  if (!accountItem) {
    return undefined;
  }
  return taxCodes.find((tax) => tax.code === accountItem.defaultTaxCode)?.name;
}

// freee の税率なしコード。34=課対仕入、21=課税売上。取引日で 8% / 10% に対応する。
const RATELESS_TAX_TO_DATED = {
  34: { from20140401: 108, from20191001: 136 },
  21: { from20140401: 101, from20191001: 129 },
} as const;

export function resolveSelectableTax(
  defaultTaxCode: number,
  taxCodes: TaxCode[],
  issueDate: string,
): TaxCode | undefined {
  if (!Number.isInteger(defaultTaxCode) || defaultTaxCode <= 0) {
    return undefined;
  }
  const exact = taxCodes.find((tax) => tax.code === defaultTaxCode);
  if (exact) {
    return exact;
  }
  const dated =
    defaultTaxCode === 34
      ? RATELESS_TAX_TO_DATED[34]
      : defaultTaxCode === 21
        ? RATELESS_TAX_TO_DATED[21]
        : undefined;
  if (!dated || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    return undefined;
  }
  const code =
    issueDate >= "2019-10-01"
      ? dated.from20191001
      : issueDate >= "2014-04-01"
        ? dated.from20140401
        : defaultTaxCode;
  if (code === defaultTaxCode) {
    return undefined;
  }
  return taxCodes.find((tax) => tax.code === code);
}

interface RawTaxCode {
  code: number;
  name_ja: string;
  available: boolean;
}

export async function getTaxCodes(auth: FreeeAuth): Promise<TaxCode[]> {
  if (isE2ETestMode()) {
    return e2eTaxCodes;
  }
  const data = await freeeFetch(auth, `/taxes/companies/${auth.companyId}`);
  return (data.taxes as RawTaxCode[])
    .filter((tax) => tax.available)
    .map((tax) => ({ code: Number(tax.code), name: tax.name_ja }))
    .filter((tax) => Number.isInteger(tax.code));
}

export async function getWalletables(auth: FreeeAuth): Promise<Walletable[]> {
  if (isE2ETestMode()) {
    return e2eWalletables;
  }
  const data = await freeeFetch(
    auth,
    `/walletables?company_id=${auth.companyId}`,
  );
  return data.walletables;
}

// 指定しないと freee は50件しか返さない。3000 は freee の上限。
const PARTNERS_PAGE_LIMIT = 3000;

export async function getPartners(auth: FreeeAuth): Promise<Partner[]> {
  const partners: Partner[] = [];
  while (true) {
    const data = (await freeeFetch(
      auth,
      `/partners?company_id=${auth.companyId}&limit=${PARTNERS_PAGE_LIMIT}&offset=${partners.length}`,
    )) as { partners: Partner[] };
    partners.push(...data.partners);
    if (data.partners.length < PARTNERS_PAGE_LIMIT) {
      return partners;
    }
  }
}

export async function createDeal(
  auth: FreeeAuth,
  input: CreateDealInput,
): Promise<CreatedDeal> {
  const data = await freeeFetch(auth, "/deals", {
    method: "POST",
    body: JSON.stringify({
      company_id: Number(auth.companyId),
      issue_date: input.issueDate,
      type: "expense",
      details: [
        {
          account_item_id: input.accountItemId,
          tax_code: input.taxCode,
          amount: input.amount,
          ...(input.description?.trim()
            ? { description: input.description.trim() }
            : {}),
          ...(input.memoTagIds ? { tag_ids: input.memoTagIds } : {}),
        },
      ],
      ...(input.receiptIds ? { receipt_ids: input.receiptIds } : {}),
      ...(input.payment
        ? {
            payments: [
              {
                date: input.payment.date,
                from_walletable_type: input.payment.fromWalletableType,
                from_walletable_id: input.payment.fromWalletableId,
                amount: input.payment.amount,
              },
            ],
          }
        : {}),
    }),
  });
  return data.deal;
}
