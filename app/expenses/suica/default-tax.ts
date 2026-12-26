import {
  resolveSelectableTax,
  type AccountItem,
  type TaxCode,
} from "@/lib/freee/accounting";
import type { RegistrableDateRange } from "@/lib/freee/company";

/**
 * 1つの税区分を選んだ明細すべてに使うので、登録できる期間のどの日でも同じになるときだけ返す。
 * 期間が分からない、または途中で税率が変わるときは、利用者に選んでもらう。
 */
export function resolveSuicaDefaultTax(
  item: AccountItem,
  taxCodes: TaxCode[],
  dateRange: RegistrableDateRange | null,
): TaxCode | undefined {
  const first = resolveSelectableTax(
    item.defaultTaxCode,
    taxCodes,
    dateRange?.startDate ?? "",
  );
  const last = resolveSelectableTax(
    item.defaultTaxCode,
    taxCodes,
    dateRange?.endDate ?? "",
  );
  return first?.code === last?.code ? first : undefined;
}
