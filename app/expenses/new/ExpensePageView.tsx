"use client";

import { Suspense, use, useRef, useState } from "react";
import { Button } from "@heroui/react";
import NextLink from "next/link";
import { PageHeader } from "@/app/components/PageHeader";
import { PageShell } from "@/app/components/PageShell";
import type { AccountItem, TaxCode } from "@/lib/freee/accounting";
import {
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

function RecentExpenseLimitControl({
  limit,
  onChange,
}: {
  limit: RecentExpenseLimit;
  onChange: (limit: RecentExpenseLimit) => void;
}) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="表示件数">
      {RECENT_EXPENSE_LIMITS.map((option) => {
        const selected = option === limit;
        return (
          <label
            key={option}
            className={
              selected
                ? "rounded-md bg-[var(--freee-blue)] px-2 py-0.5 text-xs font-semibold text-white"
                : "rounded-md px-2 py-0.5 text-xs font-semibold text-[var(--freee-text-muted)]"
            }
          >
            <input
              className="sr-only"
              type="radio"
              name="recent-expense-limit"
              value={option}
              checked={option === limit}
              onChange={() => onChange(option)}
            />
            {option}件
          </label>
        );
      })}
    </div>
  );
}

function RecentExpensesBody({
  expenses,
  status,
}: {
  expenses: RecentExpenseRow[];
  status: RecentExpensesStatus;
}) {
  return (
    <div aria-busy={status === "pending" ? true : undefined}>
      {status === "pending" ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">読み込み中…</p>
      ) : status === "unavailable" ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">
          直近の経費を表示できませんでした。
        </p>
      ) : expenses.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--freee-text-muted)]">
          まだ登録した経費はありません。
        </p>
      ) : (
        <ul className="mt-2 flex max-h-60 flex-col gap-2 overflow-y-auto">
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
      )}
    </div>
  );
}

function RecentExpensesContent({
  loaded,
  justRegistered,
  limit,
}: {
  loaded: RecentExpensesLoad | null;
  justRegistered: readonly RecentExpenseRow[];
  limit: RecentExpenseLimit;
}) {
  const view = presentRecentExpenses(loaded, justRegistered, limit);
  return <RecentExpensesBody expenses={view.expenses} status={view.status} />;
}

function RecentExpensesFromPromise({
  promise,
  justRegistered,
  limit,
}: {
  promise: Promise<RecentExpensesLoad>;
  justRegistered: readonly RecentExpenseRow[];
  limit: RecentExpenseLimit;
}) {
  const loaded = use(promise);
  return (
    <RecentExpensesContent
      loaded={loaded}
      justRegistered={justRegistered}
      limit={limit}
    />
  );
}

export function ExpensePageView({
  companyId,
  accountItems,
  taxCodes,
  recentExpenses,
}: ExpensePageViewProps) {
  const [trackedCompanyId, setTrackedCompanyId] = useState(companyId);
  const [justRegistered, setJustRegistered] = useState<RecentExpenseRow[]>([]);
  const [query, setQuery] = useState<{
    epoch: number;
    limit: RecentExpenseLimit;
    phase: "initial" | "loading" | "ready";
    loaded: RecentExpensesLoad | null;
  }>({
    epoch: 0,
    limit: RECENT_EXPENSE_LIMIT,
    phase: "initial",
    loaded: null,
  });
  const requestSeq = useRef(0);
  if (trackedCompanyId !== companyId) {
    setTrackedCompanyId(companyId);
    setJustRegistered([]);
    setQuery((current) => ({
      epoch: current.epoch + 1,
      limit: RECENT_EXPENSE_LIMIT,
      phase: "initial",
      loaded: null,
    }));
  }

  function changeRecentLimit(next: RecentExpenseLimit) {
    if (next === query.limit) {
      return;
    }
    const token = requestSeq.current + 1;
    requestSeq.current = token;
    const epochAtRequest = query.epoch;
    setQuery({
      epoch: epochAtRequest,
      limit: next,
      phase: "loading",
      loaded: null,
    });
    const apply = (loaded: RecentExpensesLoad) => {
      if (requestSeq.current !== token) {
        return;
      }
      setQuery((current) => {
        if (current.epoch !== epochAtRequest) {
          return current;
        }
        return {
          epoch: epochAtRequest,
          limit: next,
          phase: "ready",
          loaded,
        };
      });
    };
    void loadRecentExpensesAction(companyId, next).then(apply, () =>
      apply({ rows: [], unavailable: true }),
    );
  }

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
        description="領収書をカメラ撮影、選択、または貼り付け（Ctrl+V / ⌘V）すると OCR で自動入力し、freee 会計へ登録します。登録と同時に、出金元口座は役員資金で決済します。"
      />
      <p className="mt-3 text-sm text-[var(--freee-text-muted)]">
        Suica の履歴は{" "}
        <NextLink
          href="/expenses/suica"
          className="text-freee-blue underline-offset-2 hover:underline"
        >
          Suica経費登録
        </NextLink>
        で CSV 取り込み（または Android でかざし）できます。こちらも役員資金で決済します。
      </p>
      <section
        className="panel mt-4 px-4 py-3"
        aria-labelledby="recent-expenses-heading"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="recent-expenses-heading"
            className="text-xs font-semibold text-[var(--freee-text)]"
          >
            最近登録した経費
          </h2>
          <RecentExpenseLimitControl
            limit={query.limit}
            onChange={changeRecentLimit}
          />
        </div>
        {query.phase === "loading" ? (
          <RecentExpensesBody expenses={[]} status="pending" />
        ) : query.phase === "ready" && query.loaded ? (
          <RecentExpensesContent
            loaded={query.loaded}
            justRegistered={justRegistered}
            limit={query.limit}
          />
        ) : (
          <Suspense
            fallback={
              <RecentExpensesContent
                loaded={null}
                justRegistered={justRegistered}
                limit={query.limit}
              />
            }
          >
            <RecentExpensesFromPromise
              promise={recentExpenses}
              justRegistered={justRegistered}
              limit={query.limit}
            />
          </Suspense>
        )}
      </section>
      <div className="panel mt-4 px-4 py-4">
        <ExpenseForm
          companyId={companyId}
          accountItems={accountItems}
          taxCodes={taxCodes}
          onRegistered={(expense) => {
            setJustRegistered((current) => [...current, expense]);
          }}
        />
      </div>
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
