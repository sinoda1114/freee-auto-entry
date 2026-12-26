import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { travelRef, type TravelHandoff } from "@/lib/travel/handoff";
import { loadTravelAction, registerTravelAction } from "./actions";

const auth = vi.hoisted(() => ({ current: null as { accessToken: string; companyId: string } | null }));
vi.mock("@/lib/freee/session-client", () => ({
  getValidFreeeAuth: async () => auth.current,
}));

const handoff: TravelHandoff = {
  v: 1,
  requestId: "request-0001",
  total: 45000,
  items: [
    { no: 201, region: "domestic", startOn: "2026-07-06", endOn: "2026-07-07", place: "名古屋", amount: 45000 },
  ],
};
const encoded = Buffer.from(JSON.stringify(handoff)).toString("base64url");

const transfer = {
  id: 11,
  company_id: 11122591,
  date: "2026-07-15",
  amount: 45000,
  due_amount: 45000,
  entry_side: "expense",
  walletable_type: "bank_account",
  walletable_id: 1,
  description: "振込",
  status: 1,
  rule_matched: false,
};

/** freee の代わり。登録すると、明細が消し込まれて取引が一覧に出る。 */
function fakeFreee(
  transactions: Array<Record<string, unknown>>,
  failAfterCreate = false,
) {
  const deals: Array<Record<string, unknown>> = [];
  const created: unknown[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname.replace("/api/1", "");
    const page = (all: Array<Record<string, unknown>>) => {
      const start =
        url.searchParams.get("start_date") ??
        url.searchParams.get("start_issue_date")!;
      const rows = all.filter((row) => String(row.date) >= start);
      const offset = Number(url.searchParams.get("offset"));
      return rows.slice(offset, offset + Number(url.searchParams.get("limit")));
    };
    const createDeal = /^\/wallet_txns\/(\d+)\/create_deal$/.exec(path);
    if (createDeal) {
      const body = JSON.parse(String(init?.body)) as { ref: string };
      created.push({ transactionId: Number(createDeal[1]), ...body });
      const source = transactions.find(
        (row) => row.id === Number(createDeal[1]),
      )!;
      deals.push({ id: 900, ref_number: body.ref, date: source.date });
      Object.assign(source, { status: 2, due_amount: 0 });
      return failAfterCreate
        ? new Response("", { status: 500 })
        : Response.json({ deal_ids: [900] });
    }
    const responses: Record<string, unknown> = {
      "/wallet_txns": { wallet_txns: page(transactions) },
      "/deals": { deals: page(deals) },
      "/account_items": {
        account_items: [{ id: 5, name: "旅費交通費", default_tax_code: 136 }],
      },
      "/taxes/companies/11122591": {
        taxes: [{ code: 136, name_ja: "課対仕入10%", available: true }],
      },
      "/tags": { tags: [{ id: 7, name: "freee-auto-entry" }] },
    };
    return path in responses
      ? Response.json(responses[path])
      : new Response("", { status: 404 });
  });
  return { created };
}

beforeEach(() => {
  auth.current = { accessToken: "test", companyId: "11122591" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("同じ金額で未処理の、銀行からの振込だけを候補にする", async () => {
  const others = [
    { id: 1, amount: 44999, due_amount: 44999 },
    { id: 2, status: 2, due_amount: 0 },
    { id: 3, status: 4, due_amount: 1000 },
    { id: 4, walletable_type: "credit_card" },
    { id: 5, entry_side: "income" },
    { id: 6, description: "ATM 出金" },
  ].map((row) => ({ ...transfer, ...row }));
  fakeFreee([...others, { ...transfer }]);
  const state = await loadTravelAction(encoded);
  expect(state).toMatchObject({
    status: "ready",
    description: "旅費精算（日当） No.201",
    transfers: [{ id: 11, taxName: "課対仕入10%" }],
  });
});

it("101件目以降の明細にある振込も見つける", async () => {
  const others = Array.from({ length: 100 }, (_, i) => ({
    ...transfer,
    id: 1000 + i,
    amount: 500,
    due_amount: 500,
  }));
  fakeFreee([...others, { ...transfer }]);
  expect(await loadTravelAction(encoded)).toMatchObject({
    transfers: [{ id: 11 }],
  });
});

it("振込の明細から旅費交通費として登録し、ノートへの戻り先を返す", async () => {
  const freee = fakeFreee([{ ...transfer }]);
  expect(await registerTravelAction(encoded, 11)).toEqual({
    status: "registered",
    returnUrl:
      "https://syuccho-teate.sinoda.workers.dev/trips#freee=request-0001.900",
  });
  expect(freee.created).toEqual([
    {
      transactionId: 11,
      company_id: 11122591,
      ref: travelRef(handoff),
      deal_lines: [
        {
          amount: 45000,
          account_item_id: 5,
          tax_code: 136,
          description: "旅費精算（日当） No.201",
          tag_ids: [7],
        },
      ],
    },
  ]);
});

it("登録の応答が届かなくても、開き直すと登録済みと分かり、二重に登録しない", async () => {
  const freee = fakeFreee(
    [{ ...transfer }, { ...transfer, id: 12 }],
    true,
  );
  expect(await registerTravelAction(encoded, 11)).toMatchObject({
    status: "error",
  });
  expect(await loadTravelAction(encoded)).toMatchObject({
    status: "registered",
  });
  expect(await registerTravelAction(encoded, 12)).toMatchObject({
    status: "registered",
  });
  expect(freee.created).toHaveLength(1);
});

it("金額の違う明細を指定されても登録しない", async () => {
  const freee = fakeFreee([{ ...transfer, amount: 500, due_amount: 500 }]);
  expect(await registerTravelAction(encoded, 11)).toMatchObject({
    status: "error",
  });
  expect(freee.created).toEqual([]);
});

it("別の事業所のままでは登録しない", async () => {
  auth.current = { accessToken: "test", companyId: "11040830" };
  const freee = fakeFreee([{ ...transfer }]);
  expect(await registerTravelAction(encoded, 11)).toEqual({
    status: "otherCompany",
  });
  expect(freee.created).toEqual([]);
});

it("ログインが切れていたらログインを求める", async () => {
  auth.current = null;
  expect(await loadTravelAction(encoded)).toEqual({ status: "login" });
});

it("海外出張が含まれているときは登録しない", async () => {
  const freee = fakeFreee([{ ...transfer }]);
  const overseas = Buffer.from(
    JSON.stringify({
      ...handoff,
      items: [{ ...handoff.items[0], region: "overseas" }],
    }),
  ).toString("base64url");
  expect(await registerTravelAction(overseas, 11)).toMatchObject({
    status: "error",
    message: expect.stringContaining("海外出張"),
  });
  expect(freee.created).toEqual([]);
});

it("出発前の振込も見つけ、登録後に開き直しても二重に登録しない", async () => {
  const freee = fakeFreee([{ ...transfer, date: "2026-06-20" }]);
  expect(await registerTravelAction(encoded, 11)).toMatchObject({
    status: "registered",
  });
  expect(await loadTravelAction(encoded)).toMatchObject({
    status: "registered",
  });
  expect(freee.created).toHaveLength(1);
});
