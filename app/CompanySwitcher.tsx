"use client";

import { Button, Select, SelectItem, Spinner, Tooltip } from "@heroui/react";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { companyBackgroundTone } from "@/lib/company-background";
import { switchCompanyAction } from "./company-actions";

export interface CompanyOption {
  companyId: string;
  companyName: string;
}

interface CompanySwitcherProps {
  companies: CompanyOption[];
  activeCompanyId?: string;
}

function setSwitchLock(locked: boolean) {
  for (const selector of [
    "#main-content",
    'a[href="#main-content"]',
    "[data-header-brand]",
    "[data-header-nav]",
    "[data-theme-toggle]",
    "[data-add-company]",
    "[data-ai-consultation]",
  ]) {
    document.querySelector(selector)?.toggleAttribute("inert", locked);
  }
}

export function CompanySwitcher({
  companies,
  activeCompanyId,
}: CompanySwitcherProps) {
  const [, startTransition] = useTransition();
  const [pendingCompanyId, setPendingCompanyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const pendingIsCurrent =
    pendingCompanyId !== null && pendingCompanyId !== activeCompanyId;
  const shownCompanyId = pendingIsCurrent
    ? pendingCompanyId
    : (activeCompanyId ?? "");
  const isSwitching = pendingIsCurrent;

  useEffect(() => {
    document.documentElement.dataset.companyBg =
      companyBackgroundTone(shownCompanyId);
  }, [shownCompanyId, activeCompanyId]);

  useEffect(() => {
    if (isSwitching) {
      document.documentElement.dataset.companySwitching = "true";
    } else {
      delete document.documentElement.dataset.companySwitching;
    }
    setSwitchLock(isSwitching);
  }, [isSwitching]);

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.companySwitching;
      setSwitchLock(false);
    };
  }, []);

  return (
    <div
      className="relative flex items-center gap-1"
      aria-busy={isSwitching}
    >
      <Select
        aria-label="事業所を切り替え"
        size="sm"
        variant="bordered"
        classNames={{
          base: "w-[9.5rem] sm:w-[11rem]",
          trigger:
            "h-8 min-h-8 border-[var(--freee-border)] bg-[var(--freee-surface)] px-2",
          value: "truncate text-xs text-[var(--freee-text)]",
          selectorIcon: "text-[var(--freee-text-muted)]",
        }}
        selectedKeys={shownCompanyId ? [shownCompanyId] : []}
        isDisabled={isSwitching || companies.length <= 1}
        onSelectionChange={(keys) => {
          const companyId = Array.from(keys)[0]?.toString();
          if (!companyId || companyId === shownCompanyId) {
            return;
          }
          const nextCompanyName =
            companies.find((company) => company.companyId === companyId)
              ?.companyName ?? "選択した事業所";
          setPendingCompanyId(companyId);
          setError(null);
          setStatusMessage(`${nextCompanyName}に切り替えています`);
          startTransition(async () => {
            try {
              const result = await switchCompanyAction(companyId);
              if (result.status !== "switched") {
                setPendingCompanyId(null);
                setStatusMessage("");
                setError(
                  "事業所を切り替えられませんでした。再連携してください。",
                );
                return;
              }
              setStatusMessage(`${nextCompanyName}に切り替えました`);
            } catch {
              setPendingCompanyId(null);
              setStatusMessage("");
              setError("事業所を切り替えられませんでした。再試行してください。");
            }
          });
        }}
      >
        {companies.map((company) => (
          <SelectItem key={company.companyId} textValue={company.companyName}>
            {company.companyName}
          </SelectItem>
        ))}
      </Select>
      {isSwitching
        ? createPortal(
            <div
              className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
              aria-hidden="true"
              data-company-switch-overlay=""
            >
              <div className="flex items-center gap-2 rounded-lg border border-[var(--freee-border)] bg-[var(--freee-surface)]/95 px-3 py-2 shadow-sm">
                <Spinner size="sm" color="primary" />
                <span className="text-sm text-[var(--freee-text)]">
                  事業所を切り替えています
                </span>
              </div>
            </div>,
            document.body,
          )
        : null}
      <Tooltip content="別の事業所を追加" size="sm">
        <Button
          as="a"
          href="/api/auth/login"
          isIconOnly
          size="sm"
          variant="light"
          aria-label="別の事業所を追加"
          data-add-company=""
          className="size-8 min-w-8 text-base text-[var(--freee-text-muted)]"
        >
          +
        </Button>
      </Tooltip>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </p>
      {error ? (
        <p
          role="alert"
          className="absolute top-full right-0 z-10 mt-1 max-w-[14rem] rounded-md border border-danger-200 bg-danger-50 px-2 py-1 text-[10px] leading-snug text-danger shadow-sm"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
