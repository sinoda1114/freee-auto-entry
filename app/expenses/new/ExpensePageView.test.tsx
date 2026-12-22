import { HeroUIProvider } from "@heroui/react";
import userEvent from "@testing-library/user-event";
import { act, fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentExpenseRow } from "@/lib/expenses/recent-expense-list";
import {
  ExpensePageView,
  type RecentExpensesLoad,
} from "./ExpensePageView";

const createExpenseActionMock = vi.fn();
const loadRecentExpensesActionMock = vi.fn();

vi.mock("./actions", () => ({
  createExpenseAction: (...args: unknown[]) => createExpenseActionMock(...args),
  ocrReceiptAction: vi.fn(),
}));
vi.mock("./load-recent-expenses", () => ({
  loadRecentExpensesAction: (...args: unknown[]) =>
    loadRecentExpensesActionMock(...args),
}));
vi.mock("@/lib/ui/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

const accountItems = [{ id: 10, name: "消耗品費", defaultTaxCode: 136 }];
const taxCodes = [{ code: 136, name: "課対仕入10%" }];

function recentLimitPicker(): HTMLElement {
  return screen.getByRole("combobox", { name: "表示件数" });
}

function chooseRecentLimit(count: number): void {
  fireEvent.change(recentLimitPicker(), { target: { value: String(count) } });
}

function load(
  rows: RecentExpenseRow[],
  unavailable = false,
): Promise<RecentExpensesLoad> {
  return Promise.resolve({ rows, unavailable });
}

function pageFor(companyId: string, settleWithOfficerFunds: boolean) {
  return (
    <HeroUIProvider>
      <ExpensePageView
        companyId={companyId}
        accountItems={accountItems}
        taxCodes={taxCodes}
        settleWithOfficerFunds={settleWithOfficerFunds}
        recentExpenses={load([])}
      />
    </HeroUIProvider>
  );
}

function registeredResult() {
  return {
    status: "success" as const,
    dealId: 9000,
    message: "役員資金で決済まで登録しました。",
    registeredExpense: {
      id: 9000,
      issueDate: "2020-01-01",
      amount: 880,
      description: "遡及の備品",
      accountItemName: "消耗品費",
    },
  };
}

function deferRegistration() {
  let finish: (result: ReturnType<typeof registeredResult>) => void = () => {};
  createExpenseActionMock.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  return (result: ReturnType<typeof registeredResult>) => {
    finish(result);
  };
}

async function renderPage(
  recentExpenses: RecentExpenseRow[],
  recentExpensesUnavailable = false,
) {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(
      <ExpensePageView
        companyId="11122591"
        accountItems={accountItems}
        taxCodes={taxCodes}
        settleWithOfficerFunds
        recentExpenses={load(recentExpenses, recentExpensesUnavailable)}
      />,
    );
  });
  if (!view) {
    throw new Error("render did not return a view");
  }
  return view;
}

describe("ExpensePageView recent expenses", () => {
  beforeEach(() => {
    loadRecentExpensesActionMock.mockReset();
    createExpenseActionMock.mockReset();
    vi.clearAllMocks();
    localStorage.clear();
    Element.prototype.scrollIntoView = () => {};
  });

  it("reports no duplicates for an empty list without reloading", async () => {
    await renderPage([]);

    const status = screen.getByRole("status");
    expect(status).not.toHaveTextContent("重複なし");
    fireEvent.click(screen.getByRole("button", { name: "重複チェック" }));

    expect(status).toHaveTextContent("0件を確認、重複なし");
    expect(
      screen.getByText("確認したのは、この一覧に出ている経費だけです。"),
    ).toBeInTheDocument();
    expect(loadRecentExpensesActionMock).not.toHaveBeenCalled();
  });

  it("reports no duplicates when the visible dates or amounts differ", async () => {
    await renderPage([
      {
        id: 2,
        issueDate: "2026-04-01",
        amount: 1500,
        description: "サンプル文具",
        accountItemName: "消耗品費",
      },
      {
        id: 1,
        issueDate: "2026-04-02",
        amount: 1500,
        description: "タクシー",
        accountItemName: "旅費交通費",
      },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "重複チェック" }));

    expect(screen.getByRole("status")).toHaveTextContent(
      "2件を確認、重複なし",
    );
    expect(screen.queryByText(/重複の可能性/)).not.toBeInTheDocument();
  });

  it("lists one group when two visible expenses share a date and amount", async () => {
    await renderPage([
      {
        id: 2,
        issueDate: "2026-04-01",
        amount: 1500,
        description: "サンプル文具",
        accountItemName: "消耗品費",
      },
      {
        id: 1,
        issueDate: "2026-04-01",
        amount: 1500,
        description: "タクシー",
        accountItemName: "通信費",
      },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "重複チェック" }));

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("重複の可能性 1組");
    expect(status).not.toHaveTextContent("サンプル文具");
    expect(
      screen.getByText("2026-04-01 · ¥1,500 · サンプル文具 · 消耗品費"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("2026-04-01 · ¥1,500 · タクシー · 通信費"),
    ).toBeInTheDocument();
  });

  it("does not report a clear result when the recent list failed to load", async () => {
    await renderPage([], true);

    expect(screen.getByRole("button", { name: "重複チェック" })).toBeDisabled();
    expect(screen.queryByText(/重複なし/)).not.toBeInTheDocument();
  });

  it("shows an empty message when nothing has been registered", async () => {
    await renderPage([]);

    expect(
      screen.getByRole("heading", { name: "最近登録した経費" }),
    ).toBeInTheDocument();
    expect(screen.getByText("まだ登録した経費はありません。")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "経費を登録" })).toBeInTheDocument();
    expect(
      screen.getByText("登録すると、出金元口座は役員資金で決済します。"),
    ).toBeInTheDocument();
    const register = screen.getByRole("button", { name: "登録する" });
    const recent = screen.getByRole("heading", { name: "最近登録した経費" });
    expect(
      register.compareDocumentPosition(recent) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("hides officer-funds copy for a sole proprietor company", async () => {
    await act(async () => {
      render(pageFor("11040830", false));
    });

    expect(screen.getByRole("heading", { name: "経費を登録" })).toBeInTheDocument();
    expect(
      screen.queryByText("登録すると、出金元口座は役員資金で決済します。"),
    ).not.toBeInTheDocument();
  });

  it("shows fewer than five registered expenses with date, amount, account, and description", async () => {
    await renderPage([
      {
        id: 3,
        issueDate: "2026-10-08",
        amount: 1280,
        description: "文房具",
        accountItemName: "消耗品費",
      },
      {
        id: 2,
        issueDate: "2026-10-02",
        amount: 540,
        description: null,
        accountItemName: "旅費交通費",
      },
    ]);

    expect(screen.getByText("2026-10-08")).toBeInTheDocument();
    expect(screen.getByText("¥1,280")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 文房具")).toBeInTheDocument();
    expect(screen.getByText("2026-10-02")).toBeInTheDocument();
    expect(screen.getByText("¥540")).toBeInTheDocument();
    expect(screen.getByText("旅費交通費 · 摘要なし")).toBeInTheDocument();
    expect(screen.queryByText("まだ登録した経費はありません。")).not.toBeInTheDocument();
    expect(
      screen.getByText("出せた経費は2件です。10件には足りません。"),
    ).toBeInTheDocument();
  });

  it("shows a short failure message without hiding the registration form", async () => {
    await renderPage([], true);

    expect(screen.getByText("直近の経費を表示できませんでした。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "登録する" })).toBeInTheDocument();
  });

  it("shows a just-registered expense before the server list refreshes", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2020-01-01",
        amount: 880,
        description: "遡及の備品",
        accountItemName: "消耗品費",
      },
    });
    await renderPage([]);

    const accountChip = await screen.findByRole("button", { name: "消耗品費" });
    fireEvent.click(accountChip);
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2020-01-01" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.change(screen.getByLabelText("摘要（任意）"), {
      target: { value: "遡及の備品" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(await screen.findByText("2020-01-01")).toBeInTheDocument();
    expect(screen.getByText("¥880")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 遡及の備品")).toBeInTheDocument();
    expect(
      screen.queryByText("まだ登録した経費はありません。"),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(createExpenseActionMock).toHaveBeenCalledTimes(1);
    });
    expect(loadRecentExpensesActionMock).not.toHaveBeenCalled();
  });

  it("drops a just-registered row when the company changes", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2020-01-01",
        amount: 880,
        description: "遡及の備品",
        accountItemName: "消耗品費",
      },
    });
    const view = await renderPage([]);
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2020-01-01" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));
    expect(await screen.findByText("遡及の備品", { exact: false })).toBeInTheDocument();

    await act(async () => {
      view.rerender(
        <HeroUIProvider>
          <ExpensePageView
            companyId="11040830"
            accountItems={accountItems}
            taxCodes={taxCodes}
            settleWithOfficerFunds={false}
            recentExpenses={load([])}
          />
        </HeroUIProvider>,
      );
    });

    expect(screen.queryByText("2020-01-01")).not.toBeInTheDocument();
    expect(screen.getByText("まだ登録した経費はありません。")).toBeInTheDocument();
  });

  it("does not list a registration that finishes after the company changes", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    const finishRegistration = deferRegistration();
    const view = await renderPage([]);
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2020-01-01" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));
    await waitFor(() => {
      expect(createExpenseActionMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      view.rerender(pageFor("11040830", false));
    });
    await act(async () => {
      finishRegistration(registeredResult());
    });

    expect(screen.queryByText("2020-01-01")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "最近使った" }),
    ).not.toBeInTheDocument();
    expect(localStorage.getItem("expense.accountItems.recent.11122591")).toBe(
      JSON.stringify([10]),
    );
    expect(
      localStorage.getItem("expense.accountItems.recent.11040830"),
    ).toBeNull();
  });

  it("shows the registration form while the recent list is still loading", async () => {
    let resolveList: (value: RecentExpensesLoad) => void = () => {};
    const promise = new Promise<RecentExpensesLoad>((resolve) => {
      resolveList = resolve;
    });
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2020-01-01",
        amount: 880,
        description: "遡及の備品",
        accountItemName: "消耗品費",
      },
    });

    render(
      <ExpensePageView
        companyId="11122591"
        accountItems={accountItems}
        taxCodes={taxCodes}
        settleWithOfficerFunds
        recentExpenses={promise}
      />,
    );

    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "登録する" })).toBeInTheDocument();
    expect(
      screen.queryByText("まだ登録した経費はありません。"),
    ).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2020-01-01" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(
      await screen.findByText("消耗品費 · 遡及の備品"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "読み込み中" }),
    ).not.toBeInTheDocument();

    await act(async () => {
      resolveList({
        rows: [
          {
            id: 3,
            issueDate: "2026-10-08",
            amount: 1280,
            description: "文房具",
            accountItemName: "消耗品費",
          },
        ],
        unavailable: false,
      });
    });

    expect(await screen.findByText("消耗品費 · 文房具")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 遡及の備品")).toBeInTheDocument();
  });

  it("shows ten expenses by default and fetches the selected count", async () => {
    const initial = Array.from({ length: 12 }, (_, index) => {
      const id = 12 - index;
      return {
        id,
        issueDate: "2026-10-01",
        amount: id * 100,
        description: `初期${id}`,
        accountItemName: "消耗品費",
      };
    });
    loadRecentExpensesActionMock.mockImplementation(
      async (_companyId: string, count: number) => {
      if (count === 50) {
        return {
          rows: [
            {
              id: 50,
              issueDate: "2026-11-01",
              amount: 5000,
              description: "50件で取得",
              accountItemName: "消耗品費",
            },
            ...initial.slice(0, 2),
          ],
          unavailable: false,
        };
      }
      return {
        rows: [
          {
            id: 15,
            issueDate: "2026-10-15",
            amount: 1500,
            description: "10件で再取得",
            accountItemName: "消耗品費",
          },
          ...initial.slice(0, 4),
        ],
        unavailable: false,
      };
    },
    );

    await renderPage(initial);

    expect(recentLimitPicker()).toHaveValue("10");
    expect(recentLimitPicker()).toHaveClass("focus-visible:ring-2");
    expect(
      screen.queryByRole("radiogroup", { name: "表示件数" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByText("消耗品費 · 初期12")).toBeInTheDocument();
    expect(screen.queryByText("消耗品費 · 初期1")).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).not.toHaveBeenCalled();

    chooseRecentLimit(50);

    expect(await screen.findByText("消耗品費 · 50件で取得")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 初期12")).toBeInTheDocument();
    expect(screen.queryByText("消耗品費 · 初期4")).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(1);
    expect(loadRecentExpensesActionMock).toHaveBeenCalledWith("11122591", 50);
    expect(recentLimitPicker()).toHaveValue("50");

    chooseRecentLimit(10);

    expect(await screen.findByText("消耗品費 · 10件で再取得")).toBeInTheDocument();
    expect(screen.queryByText("消耗品費 · 50件で取得")).not.toBeInTheDocument();
    expect(screen.queryByText("消耗品費 · 初期1")).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenLastCalledWith(
      "11122591",
      10,
    );
  });

  it("resets the display count when the company changes", async () => {
    loadRecentExpensesActionMock.mockResolvedValue({
      rows: [
        {
          id: 80,
          issueDate: "2026-12-01",
          amount: 800,
          description: "別件数",
          accountItemName: "消耗品費",
        },
      ],
      unavailable: false,
    });
    const view = await renderPage([]);
    chooseRecentLimit(100);
    expect(await screen.findByText("消耗品費 · 別件数")).toBeInTheDocument();

    await act(async () => {
      view.rerender(
        <HeroUIProvider>
          <ExpensePageView
            companyId="11040830"
            accountItems={accountItems}
            taxCodes={taxCodes}
            settleWithOfficerFunds={false}
            recentExpenses={load([])}
          />
        </HeroUIProvider>,
      );
    });

    expect(screen.queryByText("消耗品費 · 別件数")).not.toBeInTheDocument();
    expect(screen.getByText("まだ登録した経費はありません。")).toBeInTheDocument();
    expect(recentLimitPicker()).toHaveValue("10");
  });

  it("ignores a count fetch that returns after the company changes", async () => {
    let resolveLoad: (value: RecentExpensesLoad) => void = () => {};
    loadRecentExpensesActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const view = await renderPage([]);
    chooseRecentLimit(50);
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();

    await act(async () => {
      view.rerender(
        <HeroUIProvider>
          <ExpensePageView
            companyId="11040830"
            accountItems={accountItems}
            taxCodes={taxCodes}
            settleWithOfficerFunds={false}
            recentExpenses={load([])}
          />
        </HeroUIProvider>,
      );
    });
    await act(async () => {
      resolveLoad({
        rows: [
          {
            id: 80,
            issueDate: "2026-12-01",
            amount: 800,
            description: "遅れて届いた",
            accountItemName: "消耗品費",
          },
        ],
        unavailable: false,
      });
    });

    expect(screen.queryByText("消耗品費 · 遅れて届いた")).not.toBeInTheDocument();
    expect(screen.getByText("まだ登録した経費はありません。")).toBeInTheDocument();
    expect(recentLimitPicker()).toHaveValue("10");
  });

  it("refetches the selected count after registration and replaces the cached list", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    const existing = {
      id: 1,
      issueDate: "2026-10-01",
      amount: 100,
      description: "既存",
      accountItemName: "消耗品費",
    };
    let resolveRefresh: (value: RecentExpensesLoad) => void = () => {};
    loadRecentExpensesActionMock.mockResolvedValue({
      rows: [existing],
      unavailable: false,
    });
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2026-12-02",
        amount: 880,
        description: "自分が登録",
        accountItemName: "消耗品費",
      },
    });

    await renderPage([existing]);
    chooseRecentLimit(50);
    await waitFor(() => {
      expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
      expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(1);
    });

    loadRecentExpensesActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.change(screen.getByLabelText("摘要（任意）"), {
      target: { value: "自分が登録" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(await screen.findByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
    expect(screen.queryByText("消耗品費 · 同僚")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(2);
    });
    expect(loadRecentExpensesActionMock).toHaveBeenLastCalledWith(
      "11122591",
      50,
    );

    await act(async () => {
      resolveRefresh({
        rows: [
          {
            id: 9000,
            issueDate: "2026-12-02",
            amount: 880,
            description: "自分が登録",
            accountItemName: "消耗品費",
          },
          {
            id: 8000,
            issueDate: "2026-12-01",
            amount: 1200,
            description: "同僚",
            accountItemName: "消耗品費",
          },
          existing,
        ],
        unavailable: false,
      });
    });

    expect(await screen.findByText("消耗品費 · 同僚")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
  });

  it("keeps the cached list when the refresh after registration fails", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    const existing = {
      id: 1,
      issueDate: "2026-10-01",
      amount: 100,
      description: "既存",
      accountItemName: "消耗品費",
    };
    loadRecentExpensesActionMock.mockResolvedValueOnce({
      rows: [existing],
      unavailable: false,
    });
    loadRecentExpensesActionMock.mockResolvedValueOnce({
      rows: [],
      unavailable: true,
    });
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2026-12-02",
        amount: 880,
        description: "自分が登録",
        accountItemName: "消耗品費",
      },
    });

    await renderPage([existing]);
    chooseRecentLimit(50);
    await waitFor(() => {
      expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
    });

    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(await screen.findByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    await waitFor(() => {
      expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
    expect(
      screen.queryByText("直近の経費を表示できませんでした。"),
    ).not.toBeInTheDocument();
  });

  it("keeps the visible rows and shows loading while a new count is fetched", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    const existing = {
      id: 1,
      issueDate: "2026-10-01",
      amount: 100,
      description: "既存",
      accountItemName: "消耗品費",
    };
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2026-12-02",
        amount: 880,
        description: "自分が登録",
        accountItemName: "消耗品費",
      },
    });
    let resolveCount: (value: RecentExpensesLoad) => void = () => {};
    loadRecentExpensesActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCount = resolve;
        }),
    );

    await renderPage([existing]);
    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));
    expect(await screen.findByText("消耗品費 · 自分が登録")).toBeInTheDocument();

    chooseRecentLimit(50);

    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCount({
        rows: [
          {
            id: 9000,
            issueDate: "2026-12-02",
            amount: 880,
            description: "自分が登録",
            accountItemName: "消耗品費",
          },
          {
            id: 8000,
            issueDate: "2026-12-01",
            amount: 1200,
            description: "同僚",
            accountItemName: "消耗品費",
          },
          existing,
        ],
        unavailable: false,
      });
    });

    expect(await screen.findByText("消耗品費 · 同僚")).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "読み込み中" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 既存")).toBeInTheDocument();
  });

  it("does not cancel an in-flight count fetch when registration finishes", async () => {
    localStorage.setItem(
      "expense.accountItems.recent.11122591",
      JSON.stringify([10]),
    );
    let resolveCount: (value: RecentExpensesLoad) => void = () => {};
    loadRecentExpensesActionMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCount = resolve;
        }),
    );
    createExpenseActionMock.mockResolvedValue({
      status: "success",
      dealId: 9000,
      message: "役員資金で決済まで登録しました。",
      registeredExpense: {
        id: 9000,
        issueDate: "2026-12-02",
        amount: 880,
        description: "自分が登録",
        accountItemName: "消耗品費",
      },
    });

    await renderPage([]);
    chooseRecentLimit(50);
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "消耗品費" }));
    fireEvent.change(screen.getByLabelText("発生日"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.change(screen.getByLabelText("金額（円）"), {
      target: { value: "880" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登録する" }));

    expect(await screen.findByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
    await waitFor(() => {
      expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      resolveCount({
        rows: [
          {
            id: 50,
            issueDate: "2026-11-01",
            amount: 5000,
            description: "50件で取得",
            accountItemName: "消耗品費",
          },
        ],
        unavailable: false,
      });
    });

    expect(await screen.findByText("消耗品費 · 50件で取得")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 自分が登録")).toBeInTheDocument();
    expect(
      screen.queryByText("直近の経費を表示できませんでした。"),
    ).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenCalledTimes(1);
  });

  it("shows fifty and one hundred expenses when that many exist", async () => {
    loadRecentExpensesActionMock.mockImplementation(
      async (_companyId: string, count: number) => ({
        rows: Array.from({ length: count }, (_, index) => {
          const id = count - index;
          return {
            id,
            issueDate: "2026-11-01",
            amount: 100,
            description: `行${id}`,
            accountItemName: "消耗品費",
          };
        }),
        unavailable: false,
      }),
    );

    await renderPage([]);
    chooseRecentLimit(50);

    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(50);
    });
    expect(screen.getByText("消耗品費 · 行50")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 行1")).toBeInTheDocument();
    expect(screen.queryByText(/件には足りません/)).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenLastCalledWith(
      "11122591",
      50,
    );
    expect(screen.getByRole("list").className).not.toContain("max-h-");
    expect(screen.getByRole("list").className).not.toContain("overflow-y-auto");

    chooseRecentLimit(100);

    await waitFor(() => {
      expect(screen.getAllByRole("listitem")).toHaveLength(100);
    });
    expect(screen.getByText("消耗品費 · 行100")).toBeInTheDocument();
    expect(screen.getByText("消耗品費 · 行1")).toBeInTheDocument();
    expect(screen.queryByText(/件には足りません/)).not.toBeInTheDocument();
    expect(loadRecentExpensesActionMock).toHaveBeenLastCalledWith(
      "11122591",
      100,
    );
  });

  it("says how many expenses exist when the selection is larger", async () => {
    loadRecentExpensesActionMock.mockResolvedValue({
      rows: [3, 2, 1].map((id) => ({
        id,
        issueDate: "2026-11-01",
        amount: 100,
        description: `少ない${id}`,
        accountItemName: "消耗品費",
      })),
      unavailable: false,
    });

    await renderPage([]);
    chooseRecentLimit(50);

    expect(
      await screen.findByText("出せた経費は3件です。50件には足りません。"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(recentLimitPicker()).toHaveValue("50");
  });

  it("folds the longer list from the keyboard", async () => {
    const user = userEvent.setup();
    loadRecentExpensesActionMock.mockResolvedValue({
      rows: Array.from({ length: 12 }, (_, index) => {
        const id = 12 - index;
        return {
          id,
          issueDate: "2026-11-01",
          amount: 100,
          description: `行${id}`,
          accountItemName: "消耗品費",
        };
      }),
      unavailable: false,
    });

    await renderPage([]);
    expect(
      screen.queryByRole("button", { name: "最近登録した経費" }),
    ).not.toBeInTheDocument();

    await user.selectOptions(recentLimitPicker(), "20");
    expect(await screen.findByText("消耗品費 · 行12")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "最近登録した経費" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "recent-expenses-panel");

    toggle.focus();
    await user.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();

    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(screen.getByText("消耗品費 · 行12")).toBeInTheDocument();
  });
});
