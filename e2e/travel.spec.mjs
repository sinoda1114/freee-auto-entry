import { expect, test } from "@playwright/test";
import {
  bootstrapE2ESession,
  E2E_SHINODA_IT_COMPANY_ID,
} from "./helpers/freee-api-mocks.mjs";

/** 模擬の登録結果はサーバーに残るので、再試行でも新しい申請になるよう番号を毎回変える。 */
const BASE_NO = Date.now() % 1_000_000_000;
const NOTE = "http://note.test";

/**
 * ノートと同じように、別のサイトからフォームで渡す。
 * @param {import('@playwright/test').Page} page @param {number} total @param {number} no
 */
async function openFromNote(page, total, no) {
  const handoff = {
    v: 1,
    requestId: `request-${no}`,
    total,
    items: [
      { no, region: "domestic", startOn: "2026-07-06", endOn: "2026-07-07", place: "名古屋", amount: total },
    ],
  };
  const p = Buffer.from(JSON.stringify(handoff)).toString("base64url");
  const action = new URL("/expenses/travel/receive", test.info().project.use.baseURL).href;
  await page.goto(`${NOTE}/trips`);
  await page.evaluate(
    ([action, p]) => {
      const form = document.createElement("form");
      form.method = "post";
      form.action = action;
      const input = document.createElement("input");
      input.name = "p";
      input.value = p;
      form.append(input);
      document.body.append(form);
      form.submit();
    },
    [action, p],
  );
}

test.beforeEach(async ({ page }) => {
  await page.route(`${NOTE}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>note</h1>" }),
  );
});

test("ノートから開き、確認して登録すると、ノートに戻る", async ({ page }) => {
  await bootstrapE2ESession(page);
  await openFromNote(page, 45000, BASE_NO + 1);
  await expect(page).toHaveURL(/\/expenses\/travel$/);
  await expect(page.getByText(`旅費精算（日当） No.${BASE_NO + 1}`)).toBeVisible();
  await expect(page.getByText("名古屋")).toBeVisible();
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page).toHaveURL(`${NOTE}/trips#freee=request-${BASE_NO + 1}.70201`);

  await openFromNote(page, 45000, BASE_NO + 1);
  await expect(page).toHaveURL(`${NOTE}/trips#freee=request-${BASE_NO + 1}.70201`);
});

test("同じ金額の振込が2件あるときは、選択するまで登録できない", async ({ page }) => {
  await bootstrapE2ESession(page);
  await openFromNote(page, 30000, BASE_NO + 2);
  const register = page.getByRole("button", { name: "登録する" });
  await expect(register).toBeDisabled();
  await page.getByRole("radio", { name: /2026\/07\/21/ }).check({ force: true });
  await register.click();
  await expect(page).toHaveURL(`${NOTE}/trips#freee=request-${BASE_NO + 2}.70203`);
});

test("振込が無いときは登録できず、ノートに戻れる", async ({ page }) => {
  await bootstrapE2ESession(page);
  await openFromNote(page, 12345, BASE_NO + 3);
  await expect(page.getByText("何も登録していません")).toBeVisible();
  await expect(page.getByText("毎朝お知らせします")).toBeVisible();
  await expect(page.getByRole("button", { name: "登録する" })).toHaveCount(0);
  await page.getByRole("button", { name: "出張手当ノートに戻る" }).click();
  await expect(page).toHaveURL(`${NOTE}/trips`);
});

test("ログインを挟んでも内容が残る", async ({ page }) => {
  await openFromNote(page, 12345, BASE_NO + 4);
  await expect(page.getByRole("button", { name: "freeeと連携する" })).toBeVisible();
  await bootstrapE2ESession(page);
  await page.goto("/expenses/travel");
  await expect(page.getByText("12,345円")).toBeVisible();
});

test("別の事業所だけでログインしているときは、ログインを求める", async ({ page }) => {
  await bootstrapE2ESession(page, { companyId: E2E_SHINODA_IT_COMPANY_ID });
  await openFromNote(page, 12345, BASE_NO + 5);
  await expect(page.getByRole("button", { name: "freeeと連携する" })).toBeVisible();
});
