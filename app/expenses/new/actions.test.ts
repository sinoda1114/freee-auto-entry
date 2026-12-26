import { beforeEach, describe, expect, it, vi } from "vitest";

const getValidFreeeAuthMock = vi.fn();
const getAppMemoTagIdMock = vi.fn();
const getAccountItemsMock = vi.fn();
const getCompanyOrgCodeMock = vi.fn();
const createDealMock = vi.fn();
const revalidatePathMock = vi.fn();
const listExpenseIdentitiesOnDateMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));
vi.mock("@/lib/freee/session-client", () => ({
  getValidFreeeAuth: () => getValidFreeeAuthMock(),
}));
vi.mock("@/lib/freee/memo-tag", () => ({
  getAppMemoTagId: () => getAppMemoTagIdMock(),
}));
vi.mock("@/lib/freee/accounting", () => ({
  getAccountItems: (...args: unknown[]) => getAccountItemsMock(...args),
  getTaxCodes: vi.fn(),
  createDeal: (...args: unknown[]) => createDealMock(...args),
}));
vi.mock("@/lib/freee/company", async () => {
  const actual = await vi.importActual<typeof import("@/lib/freee/company")>(
    "@/lib/freee/company",
  );
  return {
    ...actual,
    getCompanyOrgCode: (...args: unknown[]) => getCompanyOrgCodeMock(...args),
  };
});
vi.mock("@/lib/freee/expense-duplicates", () => ({
  listExpenseIdentitiesOnDate: (...args: unknown[]) =>
    listExpenseIdentitiesOnDateMock(...args),
}));
vi.mock("@/lib/freee/receipts", () => ({
  uploadReceipt: vi.fn(),
}));
vi.mock("@/lib/ai/receipt-ocr", () => ({
  extractReceiptOcr: vi.fn(),
}));

import { createExpenseAction, ocrReceiptAction } from "./actions";
import { extractReceiptOcr } from "@/lib/ai/receipt-ocr";
import { uploadReceipt } from "@/lib/freee/receipts";
import { CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE } from "@/lib/receipts/receipt-ocr-media";

const accountItems = [
  { id: 10, name: "消耗品費", defaultTaxCode: 136 },
  { id: 99, name: "役員借入金", defaultTaxCode: 0 },
];

function expenseFormData() {
  const formData = new FormData();
  formData.set("companyId", "11122591");
  formData.set("issueDate", "2020-01-01");
  formData.set("accountItemId", "10");
  formData.set("taxCode", "136");
  formData.set("amount", "880");
  formData.set("description", "  遡及の備品  ");
  return formData;
}

describe("createExpenseAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getValidFreeeAuthMock.mockResolvedValue({
      accessToken: "token",
      companyId: "11122591",
    });
    getAppMemoTagIdMock.mockResolvedValue(7);
    getAccountItemsMock.mockResolvedValue(accountItems);
    getCompanyOrgCodeMock.mockResolvedValue(1);
    createDealMock.mockResolvedValue({ id: 9000 });
    listExpenseIdentitiesOnDateMock.mockResolvedValue([]);
  });

  it("revalidates the expense page after a successful registration", async () => {
    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result).toMatchObject({
      status: "success",
      dealId: 9000,
      registeredExpense: {
        id: 9000,
        issueDate: "2020-01-01",
        amount: 880,
        description: "遡及の備品",
        accountItemName: "消耗品費",
      },
    });
    expect(revalidatePathMock).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).toHaveBeenCalledWith("/expenses/new");
    expect(createDealMock).toHaveBeenCalledWith(
      { accessToken: "token", companyId: "11122591" },
      expect.objectContaining({
        payment: {
          date: "2020-01-01",
          amount: 880,
          fromWalletableType: "private_account_item",
          fromWalletableId: 99,
        },
      }),
    );
  });

  it("does not revalidate when registration fails", async () => {
    getAccountItemsMock.mockResolvedValue([accountItems[0]]);

    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result.status).toBe("error");
    expect(createDealMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("registers a sole-proprietor expense without the officer borrowing account", async () => {
    getValidFreeeAuthMock.mockResolvedValue({
      accessToken: "token",
      companyId: "11040830",
    });
    getCompanyOrgCodeMock.mockResolvedValue(2);
    getAccountItemsMock.mockResolvedValue([accountItems[0]]);

    const formData = expenseFormData();
    formData.set("companyId", "11040830");
    const result = await createExpenseAction({ status: "idle" }, formData);

    expect(result).toMatchObject({
      status: "success",
      dealId: 9000,
      message: "経費を登録しました。",
    });
    expect(createDealMock).toHaveBeenCalledWith(
      { accessToken: "token", companyId: "11040830" },
      expect.not.objectContaining({ payment: expect.anything() }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/expenses/new");
  });

  it("warns without creating a deal when the date and amount already exist", async () => {
    getAccountItemsMock.mockResolvedValue([
      { id: 20, name: "旅費交通費", defaultTaxCode: 136 },
      { id: 30, name: "旧交通費", defaultTaxCode: 136 },
    ]);
    listExpenseIdentitiesOnDateMock.mockResolvedValue([
      {
        issueDate: "2020-01-01",
        amount: 880,
        accountItemId: 20,
        description: "タクシー",
      },
      {
        issueDate: "2020-01-01",
        amount: 880,
        accountItemId: 30,
        description: null,
      },
    ]);

    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result).toEqual({
      status: "duplicate",
      duplicates: {
        issueDate: "2020-01-01",
        amount: 880,
        matches: [
          {
            accountItemId: 20,
            accountItemName: "旅費交通費",
            description: "タクシー",
          },
          {
            accountItemId: 30,
            accountItemName: "旧交通費",
            description: null,
          },
        ],
      },
    });
    expect(getAccountItemsMock).toHaveBeenCalledWith(
      { accessToken: "token", companyId: "11122591" },
      { includeUnavailable: true },
    );
    expect(createDealMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it("still warns when the account name lookup fails", async () => {
    getAccountItemsMock.mockRejectedValue(new Error("account items failed"));
    listExpenseIdentitiesOnDateMock.mockResolvedValue([
      {
        issueDate: "2020-01-01",
        amount: 880,
        accountItemId: 20,
        description: "タクシー",
      },
    ]);

    const result = await createExpenseAction(
      { status: "idle" },
      expenseFormData(),
    );

    expect(result).toEqual({
      status: "duplicate",
      duplicates: {
        issueDate: "2020-01-01",
        amount: 880,
        matches: [
          {
            accountItemId: 20,
            accountItemName: null,
            description: "タクシー",
          },
        ],
      },
    });
    expect(createDealMock).not.toHaveBeenCalled();
  });

  it("creates the deal when the amount differs from existing expenses", async () => {
    listExpenseIdentitiesOnDateMock.mockResolvedValue([
      {
        issueDate: "2020-01-01",
        amount: 881,
        accountItemId: 10,
        description: "遡及の備品",
      },
    ]);

    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result.status).toBe("success");
    expect(createDealMock).toHaveBeenCalledTimes(1);
  });

  it("creates the deal when the issue date differs from existing expenses", async () => {
    listExpenseIdentitiesOnDateMock.mockResolvedValue([
      {
        issueDate: "2020-01-02",
        amount: 880,
        accountItemId: 10,
        description: "遡及の備品",
      },
    ]);

    const result = await createExpenseAction(
      { status: "idle" },
      expenseFormData(),
    );

    expect(result.status).toBe("success");
    expect(createDealMock).toHaveBeenCalledTimes(1);
  });

  it("creates the deal when the user confirms a suspected duplicate", async () => {
    listExpenseIdentitiesOnDateMock.mockResolvedValue([
      {
        issueDate: "2020-01-01",
        amount: 880,
        accountItemId: 10,
        description: "遡及の備品",
      },
    ]);
    const formData = expenseFormData();
    formData.set("confirmDuplicate", "1");

    const result = await createExpenseAction({ status: "idle" }, formData);

    expect(result.status).toBe("success");
    expect(listExpenseIdentitiesOnDateMock).not.toHaveBeenCalled();
    expect(createDealMock).toHaveBeenCalledTimes(1);
  });

  it("still creates the deal when the duplicate lookup fails", async () => {
    listExpenseIdentitiesOnDateMock.mockRejectedValue(new Error("lookup failed"));

    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result.status).toBe("success");
    expect(createDealMock).toHaveBeenCalledTimes(1);
  });
});

describe("createExpenseAction company check", () => {
  it("does not register into another company after a switch in another tab", async () => {
    vi.clearAllMocks();
    getValidFreeeAuthMock.mockResolvedValue({
      accessToken: "token",
      companyId: "11040830",
    });

    const result = await createExpenseAction({ status: "idle" }, expenseFormData());

    expect(result).toMatchObject({
      status: "error",
      message: expect.stringContaining("事業所が切り替わりました"),
    });
    expect(createDealMock).not.toHaveBeenCalled();
  });
});

describe("ocrReceiptAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getValidFreeeAuthMock.mockResolvedValue({
      accessToken: "token",
      companyId: "11122591",
    });
  });

  it("rejects HEIC before uploading the receipt to freee", async () => {
    const formData = new FormData();
    formData.set("companyId", "11122591");
    formData.set(
      "file",
      new File(["heic"], "receipt.heic", { type: "image/heic" }),
    );

    const result = await ocrReceiptAction(formData);

    expect(result).toEqual({
      status: "error",
      message: CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE,
    });
    expect(uploadReceipt).not.toHaveBeenCalled();
  });

  it("returns the uploaded receipt when reading fails and does not upload it again on retry", async () => {
    getAccountItemsMock.mockResolvedValue(accountItems);
    vi.mocked(uploadReceipt).mockResolvedValue({ id: 42 });
    vi.mocked(extractReceiptOcr).mockRejectedValue(new Error("読み取り失敗"));
    const formData = new FormData();
    formData.set("companyId", "11122591");
    formData.set("file", new File(["png"], "receipt.png", { type: "image/png" }));

    const failed = await ocrReceiptAction(formData);
    expect(failed).toMatchObject({ status: "error", receiptId: 42 });

    formData.set("receiptId", String(failed.receiptId));
    const retried = await ocrReceiptAction(formData);

    expect(retried).toMatchObject({ status: "error", receiptId: 42 });
    expect(uploadReceipt).toHaveBeenCalledTimes(1);
  });

  it("does not upload the receipt when the company was switched in another tab", async () => {
    const formData = new FormData();
    formData.set("companyId", "11040830");
    formData.set("file", new File(["png"], "receipt.png", { type: "image/png" }));

    const result = await ocrReceiptAction(formData);

    expect(result).toMatchObject({
      status: "error",
      message: "事業所が切り替わりました。画面を更新してください。",
    });
    expect(uploadReceipt).not.toHaveBeenCalled();
  });
});
