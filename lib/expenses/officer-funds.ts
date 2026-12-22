import type { AccountItem, CreateDealInput } from "@/lib/freee/accounting";
import type { CompanyOrgCode } from "@/lib/freee/company";

/** freee の決済画面に出る「役員資金」。API では勘定科目「役員借入金」を private_account_item で渡す。 */
export const OFFICER_BORROWING_ACCOUNT_ITEM_NAME = "役員借入金";

export const OFFICER_FUNDS_MISSING_MESSAGE =
  "freeeに勘定科目「役員借入金」がないため、登録を止めています。役員資金での決済にこの科目を使います。";

type DealPayment = NonNullable<CreateDealInput["payment"]>;

export type OfficerFundsPaymentResult =
  | { ok: true; payment: DealPayment }
  | { ok: false; message: string };

export type CompanyExpensePaymentResult =
  | { ok: true; settleWithOfficerFunds: false }
  | { ok: true; settleWithOfficerFunds: true; payment: DealPayment }
  | { ok: false; message: string };

export function usesOfficerFundsSettlement(orgCode: CompanyOrgCode): boolean {
  switch (orgCode) {
    case 1:
      return true;
    case 2:
      return false;
    default: {
      const exhaustive: never = orgCode;
      return exhaustive;
    }
  }
}

export function resolveOfficerFundsPayment(
  accountItems: AccountItem[],
  date: string,
  amount: number,
): OfficerFundsPaymentResult {
  const found = accountItems.find(
    (item) => item.name.trim() === OFFICER_BORROWING_ACCOUNT_ITEM_NAME,
  );
  if (!found) {
    return { ok: false, message: OFFICER_FUNDS_MISSING_MESSAGE };
  }
  return {
    ok: true,
    payment: {
      date,
      amount,
      fromWalletableType: "private_account_item",
      fromWalletableId: found.id,
    },
  };
}

export function resolveCompanyExpensePayment(
  orgCode: CompanyOrgCode,
  accountItems: AccountItem[],
  date: string,
  amount: number,
): CompanyExpensePaymentResult {
  if (!usesOfficerFundsSettlement(orgCode)) {
    return { ok: true, settleWithOfficerFunds: false };
  }
  const officerFunds = resolveOfficerFundsPayment(accountItems, date, amount);
  if (!officerFunds.ok) {
    return officerFunds;
  }
  return {
    ok: true,
    settleWithOfficerFunds: true,
    payment: officerFunds.payment,
  };
}
