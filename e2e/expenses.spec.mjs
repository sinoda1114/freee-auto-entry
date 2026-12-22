import { expect, test } from "@playwright/test";
import {
  bootstrapE2ESession,
  E2E_COMPANY_ID,
  E2E_NON_EXPENSE_COMPANY_ID,
  E2E_SHINODA_IT_COMPANY_ID,
  registerFreeeApiMocks,
} from "./helpers/freee-api-mocks.mjs";

test.describe("経費（領収書）E2E", () => {
  test.beforeEach(async ({ page }) => {
    await registerFreeeApiMocks(page);
  });

  test("篠田 ITサービス選択時はホームに経費クイックアクションとナビが出る", async ({
    page,
  }) => {
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });

    await page.goto("/");

    await expect(
      page.getByRole("button", { name: "経費を撮影・登録" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "経費", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /経費（領収書OCR）/ }),
    ).toBeVisible();
    const quickBox = await page.getByText("クイックアクション").boundingBox();
    const accountingBox = await page
      .getByRole("heading", { name: "経理" })
      .boundingBox();
    expect(quickBox).not.toBeNull();
    expect(accountingBox).not.toBeNull();
    if (!quickBox || !accountingBox) {
      throw new Error("クイックアクションまたは経理の位置が取れません。");
    }
    expect(quickBox.y).toBeLessThan(accountingBox.y);
    await expect(
      page.getByText("経費は対応事業所選択時のみ"),
    ).toHaveCount(0);
  });

  test("篠田 ITサービス選択時は経費登録ページを開ける", async ({ page }) => {
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });

    await page.goto("/expenses/new");

    await expect(
      page.getByRole("heading", { name: "経費を登録" }),
    ).toBeVisible();
    await expect(
      page.getByText("領収書をカメラ撮影、選択、または貼り付け"),
    ).toBeVisible();
    await expect(
      page.getByText("登録すると、出金元口座は役員資金で決済します。"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "最近登録した経費" }),
    ).toBeVisible();
    await expect(page.getByText("文房具")).toBeVisible();
    await expect(page.getByText("¥1,280")).toBeVisible();
    const formBox = await page.locator("form").boundingBox();
    const recentBox = await page
      .getByRole("heading", { name: "最近登録した経費" })
      .boundingBox();
    expect(formBox).not.toBeNull();
    expect(recentBox).not.toBeNull();
    if (!formBox || !recentBox) {
      throw new Error("フォームまたは最近の経費の位置が取れません。");
    }
    expect(recentBox.y).toBeGreaterThan(formBox.y);
    await expect(page.getByText("経費登録は対応事業所のみ利用できます")).toHaveCount(
      0,
    );
  });

  test("30件は出て、足りない件数は分かり、一覧は折りたためる", async ({
    page,
  }) => {
    const shots = "test-results";
    await page.setViewportSize({ width: 1280, height: 900 });
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });
    await page.goto("/expenses/new");
    await expect(page.getByText("文房具")).toBeVisible();
    await page.screenshot({
      path: `${shots}/recent-expenses-below-desktop.png`,
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `${shots}/recent-expenses-below-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });

    const recentList = page.locator("#recent-expenses-panel");
    const limitPicker = page.getByRole("combobox", { name: "表示件数" });
    await expect(limitPicker).toHaveValue("10");
    await limitPicker.focus();
    await expect(limitPicker).toBeFocused();
    await limitPicker.selectOption("30");
    await expect(recentList.getByRole("listitem")).toHaveCount(30);
    await expect(page.getByText("定例474")).toBeVisible();
    await expect(page.getByText(/件には足りません/)).toHaveCount(0);
    await page.screenshot({
      path: `${shots}/recent-expenses-thirty.png`,
      fullPage: true,
    });

    const toggle = page.getByRole("button", { name: "最近登録した経費" });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText("文房具")).toBeHidden();
    await page.screenshot({
      path: `${shots}/recent-expenses-collapsed.png`,
      fullPage: true,
    });
    await page.keyboard.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("文房具")).toBeVisible();

    await limitPicker.selectOption("40");
    await expect(
      page.getByText("出せた経費は32件です。40件には足りません。"),
    ).toBeVisible();
    await expect(recentList.getByRole("listitem")).toHaveCount(32);
    await page.screenshot({
      path: `${shots}/recent-expenses-shortfall.png`,
      fullPage: true,
    });
  });

  test("件数を変えているあいだはスケルトンが出る", async ({ page }) => {
    const shots = "test-results";
    await page.setViewportSize({ width: 1280, height: 900 });
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });
    await page.goto("/expenses/new");
    await expect(page.getByText("文房具")).toBeVisible();
    await page.route("**/expenses/new**", async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.headers()["next-action"]) {
        await new Promise((resolve) => {
          setTimeout(resolve, 1200);
        });
      }
      await route.continue();
    });

    await page.getByRole("combobox", { name: "表示件数" }).selectOption("30");
    const skeleton = page.getByRole("status", { name: "読み込み中" });
    await expect(skeleton).toBeVisible();
    await skeleton.screenshot({
      path: `${shots}/recent-expenses-skeleton.png`,
    });
    await expect(page.locator("#recent-expenses-panel").getByRole("listitem")).toHaveCount(
      30,
    );
    await expect(skeleton).toHaveCount(0);
  });

  test("株式会社では役員資金の案内が残る", async ({ page }) => {
    await bootstrapE2ESession(page, {
      companyId: E2E_COMPANY_ID,
    });

    await page.goto("/expenses/new");

    await expect(
      page.getByRole("heading", { name: "経費を登録" }),
    ).toBeVisible();
    await expect(
      page.getByText("登録すると、出金元口座は役員資金で決済します。"),
    ).toBeVisible();
  });

  test("非対応事業所では経費がブロックされる", async ({ page }) => {
    await bootstrapE2ESession(page, {
      companyId: E2E_NON_EXPENSE_COMPANY_ID,
    });

    await page.goto("/");

    await expect(
      page.getByText("経費は対応事業所選択時のみ"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "経費を撮影・登録" }),
    ).toHaveCount(0);

    await page.goto("/expenses/new");
    await expect(
      page.getByText(/経費登録は対応事業所のみ利用できます/),
    ).toBeVisible();
  });

  test("画面上の Ctrl+V は画像を読み取り、入力欄の貼り付けは奪わない", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });
    await page.goto("/expenses/new");
    await expect(page.getByRole("heading", { name: "経費を登録" })).toBeVisible();

    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("canvas 2d が使えません。");
      }
      ctx.fillStyle = "#e85d4c";
      ctx.fillRect(0, 0, 16, 16);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error("PNG を作れません。"));
        }, "image/png");
      });
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
    });

    await page.getByRole("heading", { name: "経費を登録" }).click();
    await page.keyboard.press("Control+v");

    await expect(page.getByAltText("選択した領収書のプレビュー")).toBeVisible();
    await expect(page.getByText(/読み取り完了/)).toBeVisible();
    await expect(page.locator('input[name="amount"]')).toHaveValue("1100");

    const description = page.getByPlaceholder("空欄でも登録できます");
    await description.fill("");
    await page.evaluate(async () => {
      await navigator.clipboard.writeText("手入力の摘要");
    });
    await description.click();
    await page.keyboard.press("Control+v");
    await expect(description).toHaveValue("手入力の摘要");
    await expect(page.locator('input[name="amount"]')).toHaveValue("1100");

    await page.getByRole("heading", { name: "経費を登録" }).click();
    await page.keyboard.press("Control+v");
    await expect(page.getByText("画像またはPDFを貼り付けてください。")).toHaveCount(
      0,
    );
    await expect(description).toHaveValue("手入力の摘要");
  });

  test("勘定科目を選ぶと税区分が入り、対応が無い科目は未選択と出る", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "expense.accountItems.recent.11040830",
        JSON.stringify([1, 5, 4]),
      );
    });
    await bootstrapE2ESession(page, {
      companyId: E2E_SHINODA_IT_COMPANY_ID,
    });
    await page.goto("/expenses/new");
    await expect(page.getByRole("heading", { name: "経費を登録" })).toBeVisible();

    const recent = page.getByRole("group", { name: "最近使った" });
    const tax = page.locator('select[name="taxCode"]');
    await page.locator('input[name="issueDate"]').fill("2026-12-02");

    await recent.getByRole("button", { name: "通信費" }).click();
    await expect(tax).toHaveValue("136");
    await expect(page.getByText("税区分が未選択です")).toHaveCount(0);

    await recent.getByRole("button", { name: "広告宣伝費" }).click();
    await expect(tax).toHaveValue("136");
    await page.locator("form").screenshot({
      path: "test-results/tax-auto-selected.png",
    });

    await page.locator('input[name="issueDate"]').fill("2018-05-01");
    await recent.getByRole("button", { name: "広告宣伝費" }).click();
    await expect(tax).toHaveValue("108");

    await page.locator('input[name="issueDate"]').fill("2026-12-02");
    await recent.getByRole("button", { name: "租税公課" }).click();
    await expect(tax).toHaveValue("");
    await expect(
      page.getByText(
        "税区分が未選択です。この勘定科目からは自動で入らないので、選んでください。",
      ),
    ).toBeVisible();
    await page.locator("form").screenshot({
      path: "test-results/tax-unselected.png",
    });
  });
});
