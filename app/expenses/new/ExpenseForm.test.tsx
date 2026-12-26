import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createExpenseAction } from "./actions";
import { ExpenseForm } from "./ExpenseForm";

const createExpenseActionMock = vi.mocked(createExpenseAction);

const ocrReceiptActionMock = vi.fn();
const prepareMock = vi.fn(async (file: File) => file);
const notifyErrorMock = vi.fn();

vi.mock("./actions", () => ({
  createExpenseAction: vi.fn(),
  ocrReceiptAction: (...args: unknown[]) => ocrReceiptActionMock(...args),
}));

vi.mock("@/lib/receipts/prepare-receipt-file", () => ({
  prepareReceiptFileForUpload: (file: File) => prepareMock(file),
}));

vi.mock("@/lib/ui/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
}));

const accountItems = [{ id: 10, name: "消耗品費", defaultTaxCode: 136 }];
const taxCodes = [{ code: 136, name: "課対仕入10%" }];

function renderForm() {
  return render(
    <ExpenseForm
      companyId="11122591"
      accountItems={accountItems}
      taxCodes={taxCodes}
      settleWithOfficerFunds
    />,
  );
}

function clipboardWith(file: File) {
  return {
    files: [file],
    items: [
      {
        kind: "file",
        type: file.type,
        getAsFile: () => file,
      },
    ],
  };
}

function pasteOn(target: EventTarget, clipboard: ReturnType<typeof clipboardWith> | {
  files: File[];
  items: Array<{ kind: string; type: string; getAsFile: () => File | null }>;
}) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboard });
  target.dispatchEvent(event);
  return event;
}

describe("ExpenseForm clipboard paste", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => "blob:receipt-preview");
    URL.revokeObjectURL = vi.fn();
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 42,
      ocrResult: {
        issueDate: "2026-07-01",
        amount: 1100,
        description: "タクシー利用",
        accountItemName: "消耗品費",
        taxName: "課対仕入10%",
      },
    });
  });

  it("sends a pasted image through the existing upload flow", async () => {
    renderForm();
    const file = new File(["png"], "shot.png", { type: "image/png" });

    pasteOn(document.body, clipboardWith(file));

    expect(await screen.findByAltText("選択した領収書のプレビュー")).toHaveAttribute(
      "src",
      "blob:receipt-preview",
    );
    await waitFor(() => {
      expect(prepareMock).toHaveBeenCalledWith(file);
    });
    await waitFor(() => {
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(1);
    });
    const formData = ocrReceiptActionMock.mock.calls[0]?.[0] as FormData;
    expect(formData.get("file")).toBe(file);
    expect(await screen.findByDisplayValue("1100")).toBeInTheDocument();
    expect(screen.getByDisplayValue("タクシー利用")).toBeInTheDocument();
  });

  it("keeps file selection on the same upload flow", async () => {
    renderForm();
    const file = new File(["png"], "picked.png", { type: "image/png" });
    const input = document.querySelector(
      'input[accept="image/*,application/pdf"]',
    );
    expect(input).toBeInstanceOf(HTMLInputElement);

    fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });

    await waitFor(() => {
      expect(prepareMock).toHaveBeenCalledWith(file);
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(1);
    });
  });

  it("does not intercept paste while a text field is focused", async () => {
    renderForm();
    const description = screen.getByPlaceholderText("空欄でも登録できます");
    const file = new File(["png"], "shot.png", { type: "image/png" });

    pasteOn(description, clipboardWith(file));

    expect(
      screen.queryByAltText("選択した領収書のプレビュー"),
    ).not.toBeInTheDocument();
    expect(prepareMock).not.toHaveBeenCalled();
    expect(description).toHaveValue("");
  });

  it("explains a non-image file paste and ignores plain text", async () => {
    renderForm();
    const textFile = new File(["hello"], "notes.txt", { type: "text/plain" });

    pasteOn(document.body, clipboardWith(textFile));

    expect(
      await screen.findByText("画像またはPDFを貼り付けてください。"),
    ).toBeInTheDocument();
    expect(notifyErrorMock).toHaveBeenCalledWith(
      "このファイルは使えません",
      "画像またはPDFを貼り付けてください。",
    );
    expect(prepareMock).not.toHaveBeenCalled();

    notifyErrorMock.mockClear();
    pasteOn(document.body, {
      files: [],
      items: [{ kind: "string", type: "text/plain", getAsFile: () => null }],
    });

    expect(notifyErrorMock).not.toHaveBeenCalled();
    expect(prepareMock).not.toHaveBeenCalled();
  });
});

describe("ExpenseForm unhappy paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => "blob:receipt-preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("defaults to today in Tokyo before 9:00, when UTC is still yesterday", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-07-31T15:30:00Z") });
    try {
      renderForm();
      expect(screen.getByLabelText("発生日")).toHaveValue("2026-08-01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the stored receipt when reading fails, and sends its id on retry", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "error",
      message: "読み取り失敗",
      receiptId: 42,
    });
    renderForm();
    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );
    expect(await screen.findByText("読み取り失敗")).toBeInTheDocument();
    expect(document.querySelector('input[name="receiptId"]')).toHaveValue("42");

    const retry = screen.getByRole("button", { name: "再読み取り" });
    await waitFor(() => {
      expect(retry).toBeEnabled();
    });
    fireEvent.click(retry);

    await waitFor(() => {
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(2);
    });
    const retried = ocrReceiptActionMock.mock.calls[1]?.[0] as FormData;
    expect(retried.get("receiptId")).toBe("42");
  });

  it("says the result is unknown when the connection drops while registering", async () => {
    createExpenseActionMock.mockRejectedValue(new TypeError("Failed to fetch"));
    renderForm();
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    await waitFor(() => {
      expect(notifyErrorMock).toHaveBeenCalledWith(
        "登録できませんでした",
        expect.stringContaining("登録できたか確認できませんでした"),
      );
    });
  });
});

describe("ExpenseForm account clear", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("clears the selected account from the clear button", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("combobox", { name: "勘定科目" }));
    await user.click(await screen.findByRole("option", { name: "消耗品費" }));

    const accountId = document.querySelector<HTMLInputElement>(
      'input[name="accountItemId"]',
    );
    expect(accountId).toHaveValue("10");
    expect(screen.getByLabelText("税区分")).toHaveValue("136");

    const clear = document.querySelector<HTMLButtonElement>(
      "button[data-visible='true']",
    );
    expect(clear).not.toBeNull();
    await user.click(clear!);

    expect(accountId).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "勘定科目" })).toHaveValue("");
  });
});

describe("ExpenseForm duplicate warning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("lists existing descriptions and account names, then hides when the amount or date changes", async () => {
    const user = userEvent.setup();
    createExpenseActionMock.mockResolvedValue({
      status: "duplicate",
      duplicates: {
        issueDate: "2026-04-01",
        amount: 1500,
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

    render(
      <ExpenseForm
        companyId="11122591"
        accountItems={[{ id: 10, name: "消耗品費", defaultTaxCode: 136 }]}
        taxCodes={taxCodes}
        settleWithOfficerFunds
      />,
    );

    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-04-01" },
    });
    await user.click(screen.getByRole("combobox", { name: "勘定科目" }));
    await user.click(await screen.findByRole("option", { name: "消耗品費" }));
    await user.selectOptions(screen.getByLabelText("税区分"), "136");
    await user.type(screen.getByLabelText("金額（円）"), "1500");
    await user.type(screen.getByPlaceholderText("空欄でも登録できます"), "別件");
    await user.click(screen.getByRole("button", { name: "登録する" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("同じ発生日・同じ金額の経費が既にあります");
    expect(screen.getByText("タクシー · 旅費交通費")).toBeInTheDocument();
    expect(screen.getByText("摘要なし · 旧交通費")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "旅費交通費" })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("金額（円）"));
    await user.type(screen.getByLabelText("金額（円）"), "1501");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("金額（円）"));
    await user.type(screen.getByLabelText("金額（円）"), "1500");
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-04-02" },
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("ExpenseForm tax auto select", () => {
  const mixedAccounts = [
    { id: 10, name: "消耗品費", defaultTaxCode: 136 },
    { id: 5, name: "広告宣伝費", defaultTaxCode: 34 },
    { id: 9, name: "租税公課", defaultTaxCode: 0 },
  ];
  const mixedTaxes = [
    { code: 108, name: "課対仕入8%" },
    { code: 136, name: "課対仕入10%" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => "blob:receipt-preview");
    URL.revokeObjectURL = vi.fn();
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 42,
      ocrResult: {
        issueDate: "2018-05-01",
        amount: 1100,
        description: "広告",
        accountItemName: "広告宣伝費",
        taxName: null,
      },
    });
  });

  function renderMixed() {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10, 5, 9]),
    );
    return render(
      <ExpenseForm
        companyId="11122591"
        accountItems={mixedAccounts}
        taxCodes={mixedTaxes}
        settleWithOfficerFunds
      />,
    );
  }

  it("uses the issue date for a rateless code and warns when none fits", async () => {
    renderMixed();
    const issueDate = screen.getByLabelText("発生日");
    const tax = screen.getByLabelText("税区分");

    fireEvent.change(issueDate, { target: { value: "2026-12-02" } });
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    expect(tax).toHaveValue("136");
    expect(screen.queryByText(/税区分が未選択/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "広告宣伝費" }));
    expect(tax).toHaveValue("136");

    fireEvent.change(issueDate, { target: { value: "2018-05-01" } });
    expect(tax).toHaveValue("108");

    fireEvent.change(tax, { target: { value: "136" } });
    fireEvent.change(issueDate, { target: { value: "2014-04-01" } });
    expect(tax).toHaveValue("136");

    fireEvent.click(screen.getByRole("button", { name: "租税公課" }));
    expect(tax).toHaveValue("");
    expect(
      screen.getByText(
        "税区分が未選択です。この勘定科目からは自動で入らないので、選んでください。",
      ),
    ).toBeInTheDocument();
  });

  it("clears today's 10% tax when the date moves to 2018 and 8% is not listed", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([5]),
    );
    render(
      <ExpenseForm
        companyId="11122591"
        accountItems={[{ id: 5, name: "広告宣伝費", defaultTaxCode: 34 }]}
        taxCodes={[{ code: 136, name: "課対仕入10%" }]}
        settleWithOfficerFunds
      />,
    );
    const issueDate = screen.getByLabelText("発生日");
    const tax = screen.getByLabelText("税区分");

    fireEvent.change(issueDate, { target: { value: "2026-12-02" } });
    fireEvent.click(await screen.findByRole("button", { name: "広告宣伝費" }));
    expect(tax).toHaveValue("136");

    fireEvent.change(issueDate, { target: { value: "2018-05-01" } });
    expect(tax).toHaveValue("");
    expect(screen.getByText(/税区分が未選択/)).toBeInTheDocument();

    fireEvent.change(issueDate, { target: { value: "2026-12-02" } });
    expect(tax).toHaveValue("136");
    expect(screen.queryByText(/税区分が未選択/)).not.toBeInTheDocument();
  });

  it("fills the dated tax from OCR when the receipt names no tax", async () => {
    renderMixed();
    const file = new File(["png"], "shot.png", { type: "image/png" });
    pasteOn(document.body, clipboardWith(file));

    expect(await screen.findByDisplayValue("1100")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("108");
    });
    expect(screen.queryByText(/税区分が未選択/)).not.toBeInTheDocument();
  });

  it("uses the form date when OCR has no receipt date", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 7,
      ocrResult: {
        issueDate: null,
        amount: 800,
        description: "広告",
        accountItemName: "広告宣伝費",
        taxName: null,
      },
    });
    renderMixed();
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2018-05-01" },
    });
    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );

    expect(await screen.findByDisplayValue("800")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("108");
    });
    expect(screen.getByLabelText("発生日")).toHaveValue("2018-05-01");
  });

  it("uses the issue date changed while OCR is running", async () => {
    let resolveOcr: (value: unknown) => void = () => {};
    ocrReceiptActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOcr = resolve;
        }),
    );
    renderMixed();
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );
    await waitFor(() => {
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2018-05-01" },
    });
    resolveOcr({
      status: "success",
      receiptId: 11,
      ocrResult: {
        issueDate: null,
        amount: 800,
        description: "広告",
        accountItemName: "広告宣伝費",
        taxName: null,
      },
    });

    expect(await screen.findByDisplayValue("800")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("108");
    });
    expect(screen.getByLabelText("発生日")).toHaveValue("2018-05-01");
  });

  it("compares the OCR account with the account chosen while OCR is running", async () => {
    let resolveOcr: (value: unknown) => void = () => {};
    ocrReceiptActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOcr = resolve;
        }),
    );
    renderMixed();
    fireEvent.click(await screen.findByRole("button", { name: "租税公課" }));
    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );
    await waitFor(() => {
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "消耗品費" }));
    expect(screen.getByLabelText("税区分")).toHaveValue("136");
    resolveOcr({
      status: "success",
      receiptId: 12,
      ocrResult: {
        issueDate: null,
        amount: 500,
        description: "印紙",
        accountItemName: "租税公課",
        taxName: null,
      },
    });

    expect(await screen.findByDisplayValue("500")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("");
    });
    expect(screen.getByText(/税区分が未選択/)).toBeInTheDocument();
  });

  it("rematches the selected account when OCR returns only a date", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 13,
      ocrResult: {
        issueDate: "2018-05-01",
        amount: null,
        description: null,
        accountItemName: null,
        taxName: null,
      },
    });
    renderMixed();
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "広告宣伝費" }));
    expect(screen.getByLabelText("税区分")).toHaveValue("136");

    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );

    await waitFor(() => {
      expect(screen.getByLabelText("発生日")).toHaveValue("2018-05-01");
      expect(screen.getByLabelText("税区分")).toHaveValue("108");
    });
  });

  it("keeps a manual tax when OCR returns only a date", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([5]),
    );
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 14,
      ocrResult: {
        issueDate: "2018-05-01",
        amount: null,
        description: null,
        accountItemName: null,
        taxName: null,
      },
    });
    render(
      <ExpenseForm
        companyId="11122591"
        accountItems={[{ id: 5, name: "広告宣伝費", defaultTaxCode: 34 }]}
        taxCodes={[
          { code: 108, name: "課対仕入8%" },
          { code: 136, name: "課対仕入10%" },
          { code: 129, name: "課税売上10%" },
        ]}
        settleWithOfficerFunds
      />,
    );
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "広告宣伝費" }));
    fireEvent.change(screen.getByLabelText("税区分"), {
      target: { value: "129" },
    });

    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );

    await waitFor(() => {
      expect(screen.getByLabelText("発生日")).toHaveValue("2018-05-01");
    });
    expect(screen.getByLabelText("税区分")).toHaveValue("129");
  });

  it("keeps a manually chosen tax when OCR reads the same account", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 8,
      ocrResult: {
        issueDate: null,
        amount: 500,
        description: "印紙",
        accountItemName: "租税公課",
        taxName: null,
      },
    });
    renderMixed();
    fireEvent.click(await screen.findByRole("button", { name: "租税公課" }));
    fireEvent.change(screen.getByLabelText("税区分"), {
      target: { value: "136" },
    });

    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );

    expect(await screen.findByDisplayValue("500")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("136");
    });
    expect(screen.queryByText(/税区分が未選択/)).not.toBeInTheDocument();
  });

  it("clears the tax when OCR switches to an account with no tax", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 9,
      ocrResult: {
        issueDate: null,
        amount: 500,
        description: "印紙",
        accountItemName: "租税公課",
        taxName: null,
      },
    });
    renderMixed();
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    expect(screen.getByLabelText("税区分")).toHaveValue("136");

    pasteOn(
      document.body,
      clipboardWith(new File(["png"], "shot.png", { type: "image/png" })),
    );

    expect(await screen.findByDisplayValue("500")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("税区分")).toHaveValue("");
    });
    expect(screen.getByText(/税区分が未選択/)).toBeInTheDocument();
  });
});

describe("ExpenseForm receipt replacement", () => {
  const firstReceipt = {
    status: "success",
    receiptId: 1,
    ocrResult: {
      issueDate: "2026-07-01",
      amount: 1100,
      description: "領収書A",
      accountItemName: "消耗品費",
      taxName: "課対仕入10%",
    },
  };

  function pasteReceipt(name: string) {
    pasteOn(
      document.body,
      clipboardWith(new File([name], name, { type: "image/png" })),
    );
  }

  function formValues() {
    const form = document.querySelector("form");
    return Object.fromEntries(new FormData(form as HTMLFormElement));
  }

  beforeEach(() => {
    vi.resetAllMocks();
    prepareMock.mockImplementation(async (file: File) => file);
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => "blob:receipt-preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("does not keep the previous amount when the new receipt has no readable amount", async () => {
    ocrReceiptActionMock.mockResolvedValueOnce(firstReceipt).mockResolvedValueOnce({
      status: "success",
      receiptId: 2,
      ocrResult: {
        issueDate: "2026-07-05",
        amount: null,
        description: "領収書B",
        accountItemName: null,
        taxName: null,
      },
    });
    renderForm();
    pasteReceipt("a.png");
    expect(await screen.findByDisplayValue("1100")).toBeInTheDocument();

    pasteReceipt("b.png");
    expect(await screen.findByDisplayValue("領収書B")).toBeInTheDocument();

    expect(formValues()).toMatchObject({
      receiptId: "2",
      issueDate: "2026-07-05",
      amount: "",
      accountItemId: "",
      taxCode: "",
    });
  });

  it("does not keep the previous values when the new receipt fails to read", async () => {
    ocrReceiptActionMock
      .mockResolvedValueOnce(firstReceipt)
      .mockResolvedValueOnce({ status: "error", message: "読み取り失敗" });
    renderForm();
    pasteReceipt("a.png");
    expect(await screen.findByDisplayValue("1100")).toBeInTheDocument();

    pasteReceipt("b.png");
    expect(await screen.findByText("読み取り失敗")).toBeInTheDocument();

    expect(formValues()).toMatchObject({
      amount: "",
      description: "",
      accountItemId: "",
      taxCode: "",
    });
    expect(screen.getByLabelText("発生日")).not.toHaveValue("2026-07-01");
  });

  it("keeps typed values for the first receipt and when the same receipt is read again", async () => {
    ocrReceiptActionMock.mockResolvedValue({
      status: "success",
      receiptId: 3,
      ocrResult: {
        issueDate: null,
        amount: null,
        description: "領収書C",
        accountItemName: null,
        taxName: null,
      },
    });
    renderForm();
    const amount = screen.getByLabelText("金額（円）");
    fireEvent.change(amount, { target: { value: "700" } });

    pasteReceipt("c.png");
    expect(await screen.findByDisplayValue("領収書C")).toBeInTheDocument();
    expect(amount).toHaveValue(700);

    fireEvent.change(amount, { target: { value: "800" } });
    fireEvent.click(await screen.findByRole("button", { name: "再読み取り" }));
    await waitFor(() => {
      expect(ocrReceiptActionMock).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText(/読み取り完了/)).toBeInTheDocument();
    expect(amount).toHaveValue(800);
  });
});
