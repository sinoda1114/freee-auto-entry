import { describe, expect, it } from "vitest";
import { resolveSuicaDefaultTax } from "./default-tax";

const taxCodes = [
  { code: 108, name: "課対仕入8%" },
  { code: 136, name: "課対仕入10%" },
];
const item = { id: 1, name: "旅費交通費", defaultTaxCode: 34 };

describe("resolveSuicaDefaultTax", () => {
  it("期間の中で税率が変わらなければ、その税区分を返す", () => {
    const range = { startDate: "2026-04-01", endDate: "2027-03-31" };
    expect(resolveSuicaDefaultTax(item, taxCodes, range)?.code).toBe(136);
  });

  it("期間の途中で税率が変わるなら選ばない", () => {
    const range = { startDate: "2019-04-01", endDate: "2020-03-31" };
    expect(resolveSuicaDefaultTax(item, taxCodes, range)).toBeUndefined();
  });

  it("期間が分からないときは、そのまま選べる税区分だけを返す", () => {
    expect(resolveSuicaDefaultTax(item, taxCodes, null)).toBeUndefined();
    expect(
      resolveSuicaDefaultTax({ ...item, defaultTaxCode: 136 }, taxCodes, null)?.code,
    ).toBe(136);
  });
});
