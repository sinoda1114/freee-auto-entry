import { describe, expect, it } from "vitest";
import {
  parseTravelHandoff,
  travelDescription,
  travelRef,
  travelReturnUrl,
  type TravelHandoff,
} from "./handoff";

const handoff: TravelHandoff = {
  v: 1,
  requestId: "0b8f6c1e-6f0c-4a55-9d7e-1f2a3b4c5d6e",
  total: 45000,
  items: [
    { no: 201, region: "domestic", startOn: "2026-07-06", endOn: "2026-07-07", place: "名古屋", amount: 30000 },
    { no: 202, region: "domestic", startOn: "2026-07-09", endOn: "2026-07-09", place: "大阪", amount: 15000 },
  ],
};
const encode = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("parseTravelHandoff", () => {
  it("日本語の行き先を含む内容を読み取り、使わない項目は落とす", () => {
    expect(
      parseTravelHandoff(encode({ ...handoff, settledOn: "2026-07-15" })),
    ).toEqual(handoff);
  });

  it("0円の申請が混ざっていても受け取る", () => {
    const items = [
      ...handoff.items,
      { no: 203, region: "domestic", startOn: "2026-07-10", endOn: "2026-07-10", place: "東京", amount: 0 },
    ];
    expect(parseTravelHandoff(encode({ ...handoff, items }))?.items).toHaveLength(3);
  });

  it.each([
    ["合計が内訳と違う", { ...handoff, total: 45001 }],
    ["番号が重なっている", { ...handoff, total: 60000, items: [handoff.items[0], handoff.items[0]] }],
    ["帰着日が出発日より前", { ...handoff, total: 1, items: [{ ...handoff.items[0], amount: 1, endOn: "2026-07-01" }] }],
    ["存在しない日付", { ...handoff, total: 1, items: [{ ...handoff.items[0], amount: 1, startOn: "2026-02-30" }] }],
    ["内訳が無い", { ...handoff, total: 1, items: [] }],
    ["requestId に使えない文字がある", { ...handoff, requestId: "abcdefgh#x" }],
    ["違うバージョン", { ...handoff, v: 2 }],
  ])("%s ときは受け取らない", (_name, value) => {
    expect(parseTravelHandoff(encode(value))).toBeNull();
  });

  it("壊れた文字列は受け取らない", () => {
    expect(parseTravelHandoff("%%%")).toBeNull();
  });
});

describe("travelRef", () => {
  it("渡し直しても同じで、freee の管理番号の20文字に収まる", () => {
    const again = {
      ...handoff,
      requestId: "another-request",
      items: handoff.items.toReversed(),
    };
    expect(travelRef(again)).toBe(travelRef(handoff));
    expect(travelRef(handoff)).toMatch(/^ST[0-9a-f]{18}$/);
  });

  it("番号と合計が同じでも、日付が違えば別の印になる", () => {
    const [first, second] = handoff.items;
    const reused = {
      ...handoff,
      items: [first!, { ...second!, startOn: "2026-08-09", endOn: "2026-08-09" }],
    };
    expect(travelRef(reused)).not.toBe(travelRef(handoff));
  });
});

describe("travelDescription", () => {
  it.each([
    [[201], "旅費精算（日当） No.201"],
    [[202, 201], "旅費精算（日当） No.201〜202"],
    [[201, 205], "旅費精算（日当） No.201〜205（2件）"],
  ])("%j", (numbers, expected) => {
    const items = numbers.map((no) => ({ ...handoff.items[0]!, no }));
    expect(travelDescription({ ...handoff, items })).toBe(expected);
  });
});

it("ノートが読む形で戻り先を作る", () => {
  expect(travelReturnUrl("https://note.example", "request-1", 99)).toBe(
    "https://note.example/trips#freee=request-1.99",
  );
});
