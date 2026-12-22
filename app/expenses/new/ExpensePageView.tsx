"use client";

import { Suspense, use, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@heroui/react";
import NextLink from "next/link";
import { PageHeader } from "@/app/components/PageHeader";
import { PageShell } from "@/app/components/PageShell";
import type { AccountItem, TaxCode } from "@/lib/freee/accounting";
import { groupDuplicateExpenses } from "@/lib/expenses/duplicate-expense";
import {
  isRecentExpenseLimit,
  mergeRecentExpenses,
  RECENT_EXPENSE_LIMIT,
  RECENT_EXPENSE_LIMITS,
  type RecentExpenseLimit,
  type RecentExpenseRow,
  type RecentExpensesLoad,
} from "@/lib/expenses/recent-expense-list";
import { ExpenseForm } from "./ExpenseForm";
import { loadRecentExpensesAction } from "./load-recent-expenses";

export type { RecentExpensesLoad };

type RecentExpensesStatus = "pending" | "unavailable" | "ready";

interface ExpensePageViewProps {
  companyId: string;
  accountItems: AccountItem[];
  taxCodes: TaxCode[];
  settleWithOfficerFunds: boolean;
  recentExpenses: Promise<RecentExpensesLoad>;
}

function presentRecentExpenses(
  loaded: RecentExpensesLoad | null,
  justRegistered: readonly RecentExpenseRow[],
  limit: RecentExpenseLimit,
): { expenses: RecentExpenseRow[]; status: RecentExpensesStatus } {
  if (loaded === null) {
    const expenses = mergeRecentExpenses([], justRegistered, limit);
    return {
      expenses,
      status: expenses.length > 0 ? "ready" : "pending",
    };
  }

  const expenses = mergeRecentExpenses(
    loaded.unavailable ? [] : loaded.rows,
    justRegistered,
    limit,
  );
  return {
    expenses,
    status:
      loaded.unavailable && expenses.length === 0 ? "unavailable" : "ready",
  };
}

function yen(amount: number): string {
  return `¥${amount.toLocaleString("ja-JP")}`;
}

function RecentExpensesSkeleton() {
  return (
    <div
      role="status"
      aria-label="読み込み中"
      className="mt-2 flex flex-col gap-3"
    >
      {[0, 1, 2].map((row) => (
        <div key={row} className="animate-pulse">
          <div className="flex items-center justify-between gap-3">
            <div className="h-4 w-24 rounded bg-[var(--freee-border)]" />
            <div className="h-4 w-16 rounded bg-[var(--freee-border)]" />
          </div>
          <div className="mt-1 h-3 w-40 rounded bg-[var(--freee-border)]" />
        </div>
      ))}
    </div>
  );
}

function RecentExpenseLimitControl({
  limit,
  onChange,
}: {
  limit: RecentExpenseLimit;
  onChange: (limit: RecentExpenseLimit) => void;
}) {
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--freee-text-muted)]">
      表示件数
      <select
        value={limit}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (!isRecentExpenseLimit(next)) {
            return;
          }
          onChange(next);
        }}
        className="rounded-md border border-[var(--freee-border)] bg-[var(--freee-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--freee-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--freee-blue)] focus-visible:ring-offset-2"
      >
        {RECENT_EXPENSE_LIMITS.map((option) => (
          <option key={option} value={option}>
            {option}件
          </option>
        ))}
      </select>
    </label>
  );
}

function expenseLine(expense: RecentExpenseRow): string {
  return [
    expense.issueDate,
    yen(expense.amount),
    expense.description ?? "摘要なし",
    expense.accountItemName ?? "勘定科目不明",
  ].join(" · ");
}

function RecentExpensesBody({
  expenses,
  status,
  limit,
  busy = false,
}: {
  expenses: RecentExpenseRow[];
  status: RecentExpensesStatus;
  limit: RecentExpenseLimit;
  busy?: boolean;
}) {
  const idsKey = expenses.map((expense) => String(expense.id)).join(",");
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  if (checkedKey !== null && (busy || checkedKey !== idsKey)) {
    setCheckedKey(null);
  }
  const pending = busy || status === "pending";
  const canCheck = status === "ready" && !busy;
  const shown = checkedKey === idsKey && !busy;
  const groups = shown ? groupDuplicateExpenses(expenses) : [];
  const showRows = expenses.length > 0 && (busy || status === "ready");
  const fewerThanSelected =
    !pending &&
    status === "ready" &&
    expenses.length > 0 &&
    expenses.length < limit;
  return (
    <div aria-busy={pending ? true : undefined}>
      <button
        type="button"
        disabled={!canCheck}
        onClick={() => {
          setCheckedKey(idsKey);
        }}
        className="mt-2 w-fit rounded-md border border-[var(--freee-border)] px-2 py-0.5 text-xs font-semibold text-[var(--freee-text)] disabled:opacity-50"
      >
        重複チェック
      </button>
      <div
        role="status"
        className={shown ? "mt-2 flex flex-col gap-1" : undefined}
      >
        {shown ? (
          <>
            <p className="text-sm font-semibold text-[var(--freee-text)]">
              {groups.length === 0
                ? `${expenses.length}件を確認、重複なし`
                : `重複の可能性 ${groups.length}組`}
            </p>
            <p className="text-xs text-[var(--freee-text-muted)]">
              確認したのは、この一覧に出ている経費だけです。
            </p>
          </>
        ) : null}
      </div>
      {shown && groups.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-2">
          {groups.map((group) => (
            <li
              key={group.map((expense) => expense.id).join(":")}
              className="border-t border-[var(--freee-border)] pt-2 first:border-t-0 first:pt-0"
            >
              <ul className="flex flex-col gap-1">
                {group.map((expense) => (
                  <li
                    key={expense.id}
                    className="text-xs text-[var(--freee-text)]"
                  >
                    {expenseLine(expense)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
      {pending ? <RecentExpensesSkeleton /> : null}
      {!busy && status === "unavailable" ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">
          直近の経費を表示できませんでした。
        </p>
      ) : !busy && !pending && expenses.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">
          まだ登録した経費はありません。
        </p>
      ) : showRows ? (
        <ul
          aria-labelledby="recent-expenses-heading"
          className="mt-2 flex flex-col gap-2"
        >
          {expenses.map((expense) => {
            const detail = [
              expense.accountItemName,
              expense.description ?? "摘要なし",
            ]
              .filter((part): part is string => Boolean(part))
              .join(" · ");
            return (
              <li
                key={expense.id}
                className="border-t border-[var(--freee-border)] pt-2 first:border-t-0 first:pt-0"
              >
                <p className="flex items-baseline justify-between gap-3 text-sm text-[var(--freee-text)]">
                  <span>{expense.issueDate}</span>
                  <span className="font-semibold">{yen(expense.amount)}</span>
                </p>
                <p className="truncate text-xs text-[var(--freee-text-muted)]">
                  {detail}
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}
      {fewerThanSelected ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">
          出せた経費は{expenses.length}件です。{limit}件には足りません。
        </p>
      ) : null}
    </div>
  );
}

function RecentExpensesContent({
  loaded,
  justRegistered,
  limit,
  busy = false,
}: {
  loaded: RecentExpensesLoad | null;
  justRegistered: readonly RecentExpenseRow[];
  limit: RecentExpenseLimit;
  busy?: boolean;
}) {
  const view = presentRecentExpenses(loaded, justRegistered, limit);
  return (
    <RecentExpensesBody
      expenses={view.expenses}
      status={view.status}
      limit={limit}
      busy={busy}
    />
  );
}

function RecentExpensesFromPromise({
  promise,
  justRegistered,
  limit,
  busy = false,
}: {
  promise: Promise<RecentExpensesLoad>;
  justRegistered: readonly RecentExpenseRow[];
  limit: RecentExpenseLimit;
  busy?: boolean;
}) {
  const loaded = use(promise);
  return (
    <RecentExpensesContent
      loaded={loaded}
      justRegistered={justRegistered}
      limit={limit}
      busy={busy}
    />
  );
}

export function ExpensePageView({
  companyId,
  accountItems,
  taxCodes,
  settleWithOfficerFunds,
  recentExpenses,
}: ExpensePageViewProps) {
  const [trackedCompanyId, setTrackedCompanyId] = useState(companyId);
  const [justRegistered, setJustRegistered] = useState<RecentExpenseRow[]>([]);
  const [listOpen, setListOpen] = useState(true);
  const [query, setQuery] = useState<{
    epoch: number;
    limit: RecentExpenseLimit;
    phase: "initial" | "loading" | "ready";
    loaded: RecentExpensesLoad | null;
    loadedLimit: RecentExpenseLimit | null;
  }>({
    epoch: 0,
    limit: RECENT_EXPENSE_LIMIT,
    phase: "initial",
    loaded: null,
    loadedLimit: null,
  });
  const requestSeq = useRef(0);
  const queryRef = useRef(query);
  // 登録完了の microtask は passive effect より先に走る。
  // 件数変更の commit 後、その完了が古い件数を見ないようにする。
  useLayoutEffect(() => {
    queryRef.current = query;
  }, [query]);
  if (trackedCompanyId !== companyId) {
    setTrackedCompanyId(companyId);
    setJustRegistered([]);
    setQuery((current) => ({
      epoch: current.epoch + 1,
      limit: RECENT_EXPENSE_LIMIT,
      phase: "initial",
      loaded: null,
      loadedLimit: null,
    }));
  }

  function requestRecentExpenses(
    next: RecentExpenseLimit,
    epochAtRequest: number,
    markLoading: boolean,
  ) {
    const token = requestSeq.current + 1;
    requestSeq.current = token;
    if (markLoading) {
      setQuery((current) => ({
        epoch: epochAtRequest,
        limit: next,
        phase: "loading",
        loaded: current.loaded,
        loadedLimit: current.loadedLimit,
      }));
    }
    const apply = (loaded: RecentExpensesLoad) => {
      if (requestSeq.current !== token) {
        return;
      }
      setQuery((current) => {
        if (current.epoch !== epochAtRequest || current.limit !== next) {
          return current;
        }
        if (
          loaded.unavailable &&
          current.loaded &&
          !current.loaded.unavailable
        ) {
          return {
            ...current,
            limit: current.loadedLimit ?? current.limit,
            phase: "ready",
          };
        }
        if (loaded.unavailable) {
          return {
            epoch: current.epoch,
            limit: RECENT_EXPENSE_LIMIT,
            phase: "initial",
            loaded: null,
            loadedLimit: null,
          };
        }
        return {
          epoch: epochAtRequest,
          limit: next,
          phase: "ready",
          loaded,
          loadedLimit: next,
        };
      });
    };
    void loadRecentExpensesAction(companyId, next).then(apply, () =>
      apply({ rows: [], unavailable: true }),
    );
  }

  function changeRecentLimit(next: RecentExpenseLimit) {
    if (next === query.limit) {
      return;
    }
    setListOpen(true);
    requestRecentExpenses(next, query.epoch, true);
  }

  const listCollapsible = query.limit > RECENT_EXPENSE_LIMIT;

  return (
    <PageShell width="md">
      <Button
        as={NextLink}
        href="/"
        variant="light"
        size="sm"
        className="mb-4 w-fit"
      >
        ← トップに戻る
      </Button>
      <PageHeader
        title="経費を登録"
        description={
          settleWithOfficerFunds
            ? "領収書をカメラ撮影、選択、または貼り付け（Ctrl+V / ⌘V）すると OCR で自動入力し、freee 会計へ登録します。登録と同時に、出金元口座は役員資金で決済します。"
            : "領収書をカメラ撮影、選択、または貼り付け（Ctrl+V / ⌘V）すると OCR で自動入力し、freee 会計へ登録します。"
        }
      />
      <p className="mt-3 text-sm text-[var(--freee-text-muted)]">
        Suica の履歴は{" "}
        <NextLink
          href="/expenses/suica"
          className="text-freee-blue underline-offset-2 hover:underline"
        >
          Suica経費登録
        </NextLink>
        で CSV 取り込み（または Android でかざし）できます。
        {settleWithOfficerFunds ? "こちらも役員資金で決済します。" : ""}
      </p>
      <div className="panel mt-4 px-4 py-4">
        <ExpenseForm
          companyId={companyId}
          accountItems={accountItems}
          taxCodes={taxCodes}
          settleWithOfficerFunds={settleWithOfficerFunds}
          onRegistered={(expense) => {
            const shown = queryRef.current;
            setJustRegistered((current) => [...current, expense]);
            if (shown.phase !== "ready") {
              return;
            }
            requestRecentExpenses(shown.limit, shown.epoch, false);
          }}
        />
      </div>
      <section
        className="panel mt-4 px-4 py-3"
        aria-labelledby="recent-expenses-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="recent-expenses-heading"
            className="text-xs font-semibold text-[var(--freee-text)]"
          >
            {listCollapsible ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--freee-blue)] focus-visible:ring-offset-2"
                aria-expanded={listOpen}
                aria-controls="recent-expenses-panel"
                onClick={() => setListOpen((open) => !open)}
              >
                最近登録した経費
                <span aria-hidden="true">{listOpen ? "▾" : "▸"}</span>
              </button>
            ) : (
              "最近登録した経費"
            )}
          </h2>
          <RecentExpenseLimitControl
            limit={query.limit}
            onChange={changeRecentLimit}
          />
        </div>
        <div
          id="recent-expenses-panel"
          hidden={listCollapsible && !listOpen}
        >
          {query.phase !== "initial" && query.loaded ? (
            <RecentExpensesContent
              loaded={query.loaded}
              justRegistered={justRegistered}
              limit={query.limit}
              busy={query.phase === "loading"}
            />
          ) : (
            <Suspense
              fallback={
                <RecentExpensesContent
                  loaded={null}
                  justRegistered={justRegistered}
                  limit={query.limit}
                  busy={query.phase === "loading"}
                />
              }
            >
              <RecentExpensesFromPromise
                promise={recentExpenses}
                justRegistered={justRegistered}
                limit={query.limit}
                busy={query.phase === "loading"}
              />
            </Suspense>
          )}
        </div>
      </section>
    </PageShell>
  );
}

interface ExpenseBlockedViewProps {
  expenseCompanyName?: string;
}

export function ExpenseBlockedView({
  expenseCompanyName,
}: ExpenseBlockedViewProps) {
  return (
    <PageShell width="md">
      <Button
        as={NextLink}
        href="/"
        variant="light"
        size="sm"
        className="mb-4 w-fit"
      >
        ← トップに戻る
      </Button>
      <PageHeader title="経費を登録" />
      <p className="mt-4 text-[var(--freee-text-muted)]">
        経費登録は対応事業所のみ利用できます
        {expenseCompanyName ? `（例: 「${expenseCompanyName}」）` : ""}
        。ヘッダーで事業所を切り替えてから再度お試しください。
      </p>
    </PageShell>
  );
}
