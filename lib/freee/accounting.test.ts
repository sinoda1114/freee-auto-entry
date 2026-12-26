import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDeal,
  getAccountItems,
  getPartners,
  getTaxCodes,
  getWalletables,
  resolveSelectableTax,
  resolveTaxNameForAccountItem,
} from "./accounting";

const auth = { accessToken: "token-abc", companyId: "999" };

describe("accounting API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getAccountItems fetches account items for the company", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        account_items: [
          { id: 1, name: "消耗品費", default_tax_code: 136, available: true },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await getAccountItems(auth);

    expect(items).toEqual([{ id: 1, name: "消耗品費", defaultTaxCode: 136 }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/1/account_items");
    expect(url).toContain("company_id=999");
    expect(init.headers.Authorization).toBe("Bearer token-abc");
  });

  it("keeps unavailable account items only when the caller asks for them", async () => {
    vi.stubEnv("E2E_TEST_MODE", "");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        account_items: [
          { id: 1, name: "消耗品費", default_tax_code: 136, available: true },
          { id: 2, name: "旧科目", default_tax_code: 136, available: false },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAccountItems(auth)).resolves.toEqual([
      { id: 1, name: "消耗品費", defaultTaxCode: 136 },
    ]);
    await expect(
      getAccountItems(auth, { includeUnavailable: true }),
    ).resolves.toEqual([
      { id: 1, name: "消耗品費", defaultTaxCode: 136 },
      { id: 2, name: "旧科目", defaultTaxCode: 136 },
    ]);
  });

  it("getAccountItems uses tax_code when default_tax_code is missing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          account_items: [
            { id: 2, name: "広告宣伝費", tax_code: 34, available: true },
            { id: 3, name: "租税公課", default_tax_code: null, available: true },
            {
              id: 5,
              name: "支払利息",
              default_tax_code: 0,
              tax_code: 34,
              available: true,
            },
            {
              id: 4,
              name: "通信費",
              default_tax_code: "136",
              tax_code: 34,
              available: true,
            },
          ],
        }),
      }),
    );

    const items = await getAccountItems(auth);

    expect(items).toEqual([
      { id: 2, name: "広告宣伝費", defaultTaxCode: 34 },
      { id: 3, name: "租税公課", defaultTaxCode: 0 },
      { id: 5, name: "支払利息", defaultTaxCode: 0 },
      { id: 4, name: "通信費", defaultTaxCode: 136 },
    ]);
  });

  it("resolveTaxNameForAccountItem maps default tax code to the Japanese label", () => {
    const items = [{ id: 1, name: "通信費", defaultTaxCode: 136 }];
    const taxes = [{ code: 136, name: "課対仕入10%" }];

    expect(resolveTaxNameForAccountItem("通信費", items, taxes)).toBe(
      "課対仕入10%",
    );
  });

  it("resolveSelectableTax keeps a code that is already selectable", () => {
    const taxes = [
      { code: 34, name: "課対仕入" },
      { code: 136, name: "課対仕入10%" },
    ];
    expect(resolveSelectableTax(34, taxes, "2026-12-02")?.code).toBe(34);
    expect(resolveSelectableTax(136, taxes, "2026-12-02")?.code).toBe(136);
  });

  it("resolveSelectableTax maps a rateless purchase code using the issue date", () => {
    const taxes = [
      { code: 108, name: "課対仕入8%" },
      { code: 136, name: "課対仕入10%" },
    ];
    expect(resolveSelectableTax(34, taxes, "2018-05-01")?.code).toBe(108);
    expect(resolveSelectableTax(34, taxes, "2026-12-02")?.code).toBe(136);
    expect(resolveSelectableTax(21, taxes, "2026-12-02")).toBeUndefined();
  });

  it("resolveSelectableTax does not invent a tax code", () => {
    const taxes = [{ code: 136, name: "課対仕入10%" }];
    expect(resolveSelectableTax(0, taxes, "2026-12-02")).toBeUndefined();
    expect(resolveSelectableTax(Number.NaN, taxes, "2026-12-02")).toBeUndefined();
    expect(resolveSelectableTax(189, taxes, "2026-12-02")).toBeUndefined();
    expect(resolveSelectableTax(34, taxes, "2013-01-01")).toBeUndefined();
    expect(resolveSelectableTax(34, taxes, "not-a-date")).toBeUndefined();
  });

  it("resolveSelectableTax does not use today's 10% code for a 2018 date", () => {
    const purchase = [{ code: 136, name: "課対仕入10%" }];
    const sales = [{ code: 129, name: "課税売上10%" }];

    expect(resolveSelectableTax(34, purchase, "2018-05-01")).toBeUndefined();
    expect(resolveSelectableTax(21, sales, "2018-05-01")).toBeUndefined();
  });

  it("getTaxCodes returns only available tax codes with the Japanese label", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        taxes: [
          {
            code: 136,
            name: "purchase_with_tax_10",
            name_ja: "課対仕入10%",
            available: true,
          },
          {
            code: 1,
            name: "taxable",
            name_ja: "課税",
            available: false,
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await getTaxCodes(auth);

    expect(items).toEqual([{ code: 136, name: "課対仕入10%" }]);
    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/1/taxes/companies/999");
  });

  it("getTaxCodes accepts numeric tax codes sent as strings", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          taxes: [
            { code: "136", name_ja: "課対仕入10%", available: true },
            { code: "nope", name_ja: "不正", available: true },
          ],
        }),
      }),
    );

    await expect(getTaxCodes(auth)).resolves.toEqual([
      { code: 136, name: "課対仕入10%" },
    ]);
  });

  it("getWalletables fetches wallet accounts for the company", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ walletables: [{ id: 1, name: "普通預金" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await getWalletables(auth);

    expect(items).toEqual([{ id: 1, name: "普通預金" }]);
    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/1/walletables");
    expect(url).toContain("company_id=999");
  });

  it("getPartners fetches business partners for the company", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ partners: [{ id: 1, name: "株式会社サンプル" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await getPartners(auth);

    expect(items).toEqual([{ id: 1, name: "株式会社サンプル" }]);
    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/1/partners");
    expect(url).toContain("company_id=999");
  });

  it("getPartners は freee の既定の50件で打ち切らず、全件を返す", async () => {
    const all = Array.from({ length: 3001 }, (_, i) => ({ id: i + 1, name: `取引先${i + 1}` }));
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const query = new URL(url).searchParams;
      const offset = Number(query.get("offset") ?? 0);
      const limit = Number(query.get("limit") ?? 50);
      return { ok: true, json: async () => ({ partners: all.slice(offset, offset + limit) }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    expect(await getPartners(auth)).toHaveLength(3001);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("createDeal posts a deal with freee-mcp memo tag omitted when not provided", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deal: { id: 42 } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createDeal(auth, {
      issueDate: "2026-07-11",
      accountItemId: 10,
      taxCode: 1,
      amount: 5000,
      description: "テスト経費",
    });

    expect(result).toEqual({ id: 42 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/1/deals");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body.company_id).toBe(999);
    expect(body.type).toBe("expense");
    expect(body.issue_date).toBe("2026-07-11");
    expect(body.details).toEqual([
      {
        account_item_id: 10,
        tax_code: 1,
        amount: 5000,
        description: "テスト経費",
      },
    ]);
    expect(body.payments).toBeUndefined();
  });

  it("createDeal settles from the given walletable in the same request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deal: { id: 44 } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await createDeal(auth, {
      issueDate: "2026-09-18",
      accountItemId: 10,
      taxCode: 1,
      amount: 14280,
      payment: {
        date: "2026-09-18",
        amount: 14280,
        fromWalletableType: "private_account_item",
        fromWalletableId: 88,
      },
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.payments).toEqual([
      {
        date: "2026-09-18",
        from_walletable_type: "private_account_item",
        from_walletable_id: 88,
        amount: 14280,
      },
    ]);
  });

  it("createDeal omits description when empty", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deal: { id: 43 } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await createDeal(auth, {
      issueDate: "2026-07-11",
      accountItemId: 10,
      taxCode: 1,
      amount: 5000,
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.details[0].description).toBeUndefined();
  });

  it("throws when the API responds with an error status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => "invalid params",
      }),
    );

    await expect(getAccountItems(auth)).rejects.toThrow(/422/);
  });
});
