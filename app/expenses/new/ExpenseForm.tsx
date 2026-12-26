"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type DragEvent,
} from "react";
import { Autocomplete, AutocompleteItem, Button, Spinner } from "@heroui/react";
import {
  resolveSelectableTax,
  type AccountItem,
  type TaxCode,
} from "@/lib/freee/accounting";
import type { OcrResult } from "@/lib/ai/receipt-ocr";
import { ProcessingStatus } from "@/app/components/ProcessingStatus";
import {
  fileFromClipboard,
  isTextEditingTarget,
  unsupportedReceiptMessage,
  type ReceiptInputSource,
} from "@/lib/receipts/clipboard-receipt";
import { prepareReceiptFileForUpload } from "@/lib/receipts/prepare-receipt-file";
import { isImageFile, isReceiptDropFile } from "@/lib/receipts/receipt-file";
import { notifyError, notifySuccess } from "@/lib/ui/notify";
import {
  createExpenseAction,
  ocrReceiptAction,
  type ExpenseFormState,
} from "./actions";
import {
  loadFavoriteAccountItemIds,
  loadRecentAccountItemIds,
  recordRecentAccountItemId,
  resolveAccountItemsByIds,
  toggleFavoriteAccountItemId,
} from "@/lib/expenses/account-item-prefs";
import { formatTokyoDate } from "@/lib/date";
import type { RecentExpenseRow } from "@/lib/expenses/recent-expense-list";

const initialState: ExpenseFormState = { status: "idle" };

const fieldClassName =
  "rounded border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900";

export function ExpenseForm({
  companyId,
  accountItems,
  taxCodes,
  settleWithOfficerFunds,
  onRegistered,
}: {
  companyId: string;
  accountItems: AccountItem[];
  taxCodes: TaxCode[];
  settleWithOfficerFunds: boolean;
  onRegistered?: (expense: RecentExpenseRow) => void;
}) {
  const [state, setState] = useState<ExpenseFormState>(initialState);
  const [isPending, startSubmitTransition] = useTransition();
  const [isOcrPending, startOcrTransition] = useTransition();

  const [issueDate, setIssueDate] = useState(() => formatTokyoDate());
  const [accountItemId, setAccountItemId] = useState("");
  const issueDateRef = useRef(issueDate);
  const accountItemIdRef = useRef(accountItemId);
  const [accountInputValue, setAccountInputValue] = useState("");
  const [taxCode, setTaxCode] = useState("");
  const taxCodeRef = useRef(taxCode);
  useLayoutEffect(() => {
    issueDateRef.current = issueDate;
    accountItemIdRef.current = accountItemId;
    taxCodeRef.current = taxCode;
  }, [issueDate, accountItemId, taxCode]);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [receiptId, setReceiptId] = useState<number | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrDone, setOcrDone] = useState(false);
  const [ocrFilledLabels, setOcrFilledLabels] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lastSuccessDealId, setLastSuccessDealId] = useState<number | null>(
    null,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [recentIds, setRecentIds] = useState<number[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<number[]>([]);
  const accountMenuOpenRef = useRef(false);

  const companyEpochRef = useRef(0);
  const ocrRequestIdRef = useRef(0);
  // 会社切替の commit 後、完了の microtask より前に世代を進める。
  // 一度戻した会社でも、送信時の世代と違えば今の入力は触らない。
  useLayoutEffect(() => {
    companyEpochRef.current += 1;
    ocrRequestIdRef.current += 1;
  }, [companyId]);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const selectedFileRef = useRef<File | null>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function resetFormFields() {
    selectedFileRef.current = null;
    setSelectedFile(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setIssueDate(formatTokyoDate());
    setAccountItemId("");
    setAccountInputValue("");
    setTaxCode("");
    setAmount("");
    setDescription("");
    setReceiptId(null);
    setOcrError(null);
    setOcrDone(false);
    setOcrFilledLabels([]);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  }

  useEffect(() => {
    // SSR と初回 HTML を一致させ、マウント後だけ localStorage を読む。
    // 会社が変わったあとの入力・成功表示は、遅れて返る登録完了では消さない。
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only prefs hydration
    setRecentIds(loadRecentAccountItemIds(companyId));
    setFavoriteIds(loadFavoriteAccountItemIds(companyId));
    setLastSuccessDealId(null);
    setState(initialState);
    resetFormFields();
  }, [companyId]);

  const favoriteItems = resolveAccountItemsByIds(accountItems, favoriteIds);
  const recentItems = resolveAccountItemsByIds(
    accountItems,
    recentIds.filter((id) => !favoriteIds.includes(id)),
  );
  const selectedIsFavorite =
    accountItemId !== "" && favoriteIds.includes(Number(accountItemId));

  function taxCodeForAccount(accountId: string, date: string): string {
    const item = accountItems.find((i) => String(i.id) === accountId);
    if (!item) {
      return "";
    }
    const tax = resolveSelectableTax(item.defaultTaxCode, taxCodes, date);
    return tax ? String(tax.code) : "";
  }

  function handleAccountItemChange(value: string) {
    setAccountItemId(value);
    const item = accountItems.find((i) => String(i.id) === value);
    setAccountInputValue(item?.name ?? "");
    if (!item) {
      return;
    }
    setTaxCode(taxCodeForAccount(value, issueDate));
  }

  function rematchAutoTax(
    accountId: string,
    previousDate: string,
    nextDate: string,
    currentTax: string,
  ) {
    if (accountId === "") {
      return;
    }
    if (currentTax !== taxCodeForAccount(accountId, previousDate)) {
      return;
    }
    setTaxCode(taxCodeForAccount(accountId, nextDate));
  }

  function handleIssueDateChange(value: string) {
    const previousDate = issueDate;
    setIssueDate(value);
    rematchAutoTax(accountItemId, previousDate, value, taxCode);
  }

  function applyOcrResult(ocr: OcrResult) {
    const filled: string[] = [];

    if (ocr.issueDate) {
      setIssueDate(ocr.issueDate);
      filled.push("発生日");
    }
    if (ocr.amount) {
      setAmount(String(ocr.amount));
      filled.push("金額");
    }
    if (ocr.description) {
      setDescription(ocr.description);
      filled.push("摘要");
    }

    const previousDate = issueDateRef.current;
    const currentTax = taxCodeRef.current;
    const currentAccountId = accountItemIdRef.current;
    const matchedAccount =
      ocr.accountItemName != null
        ? accountItems.find((item) => item.name === ocr.accountItemName)
        : undefined;

    if (matchedAccount) {
      setAccountItemId(String(matchedAccount.id));
      setAccountInputValue(matchedAccount.name);
      filled.push("勘定科目");
    }

    const taxIssueDate = ocr.issueDate ?? issueDateRef.current;
    let nextTax =
      ocr.taxName != null
        ? taxCodes.find((tax) => tax.name === ocr.taxName)
        : undefined;

    if (!nextTax && matchedAccount) {
      nextTax = resolveSelectableTax(
        matchedAccount.defaultTaxCode,
        taxCodes,
        taxIssueDate,
      );
    }

    if (nextTax) {
      setTaxCode(String(nextTax.code));
      filled.push("税区分");
    } else if (matchedAccount && String(matchedAccount.id) !== currentAccountId) {
      setTaxCode("");
    } else if (ocr.issueDate && !matchedAccount) {
      rematchAutoTax(currentAccountId, previousDate, ocr.issueDate, currentTax);
    }

    setOcrFilledLabels(filled);
  }

  function runOcr(file: File, storedReceiptId: number | null = null) {
    const requestId = ++ocrRequestIdRef.current;
    setOcrError(null);
    setOcrDone(false);
    setOcrFilledLabels([]);
    setReceiptId(storedReceiptId);

    startOcrTransition(async () => {
      try {
        const uploadFile = await prepareReceiptFileForUpload(file);
        const fd = new FormData();
        fd.append("file", uploadFile);
        fd.append("companyId", companyId);
        if (storedReceiptId !== null) {
          fd.append("receiptId", String(storedReceiptId));
        }
        const result = await ocrReceiptAction(fd);

        if (requestId !== ocrRequestIdRef.current) return;

        if (result.receiptId) setReceiptId(result.receiptId);

        if (result.status === "error") {
          setOcrError(result.message ?? "OCR読み取りに失敗しました。");
          return;
        }

        if (result.ocrResult) applyOcrResult(result.ocrResult);
        setOcrDone(true);
      } catch (error) {
        if (requestId !== ocrRequestIdRef.current) return;
        const message =
          error instanceof Error
            ? error.message
            : "OCR読み取りに失敗しました。ファイルサイズを小さくして再度お試しください。";
        setOcrError(message);
      }
    });
  }

  function handleFileSelected(file: File | undefined) {
    if (!file) return;

    // 新しい領収書で読めない項目に、前の領収書の値を残さない。
    if (selectedFileRef.current) resetFormFields();
    selectedFileRef.current = file;
    setSelectedFile(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return isImageFile(file) ? URL.createObjectURL(file) : null;
    });
    runOcr(file);
  }

  function acceptReceiptFile(
    file: File | undefined,
    source: ReceiptInputSource,
  ) {
    if (!file) return;
    if (!isReceiptDropFile(file)) {
      const message = unsupportedReceiptMessage(source);
      setOcrError(message);
      notifyError("このファイルは使えません", message);
      return;
    }
    handleFileSelected(file);
  }

  const acceptPastedReceipt = useEffectEvent((file: File) => {
    acceptReceiptFile(file, "paste");
  });

  useEffect(() => {
    // 入力欄にフォーカスがある貼り付けは、ブラウザの文字入力に任せる。
    function onPaste(event: ClipboardEvent) {
      if (isTextEditingTarget(event.target)) return;
      const file = fileFromClipboard(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      acceptPastedReceipt(file);
    }

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    acceptReceiptFile(event.dataTransfer.files[0], "drop");
  }

  function handleRetryOcr() {
    const file = selectedFileRef.current;
    if (!file) {
      setOcrError("ファイルを選択してください。");
      return;
    }
    runOcr(file, receiptId);
  }

  function handleSubmit(formData: FormData) {
    const submittedAccountItemId = Number(formData.get("accountItemId"));
    const submittedCompanyId = companyId;
    const submittedEpoch = companyEpochRef.current;
    startSubmitTransition(async () => {
      let result: ExpenseFormState;
      try {
        result = await createExpenseAction(state, formData);
      } catch {
        result = {
          status: "error",
          message:
            "通信が途切れ、登録できたか確認できませんでした。freee の取引一覧で確認してから、もう一度登録してください。",
        };
      }
      const sameCompany = companyEpochRef.current === submittedEpoch;
      if (result.status === "duplicate") {
        if (sameCompany) {
          setState(result);
        }
        return;
      }
      if (!sameCompany) {
        if (result.status === "success" && result.dealId) {
          if (
            Number.isFinite(submittedAccountItemId) &&
            submittedAccountItemId > 0
          ) {
            recordRecentAccountItemId(
              submittedCompanyId,
              submittedAccountItemId,
            );
          }
          notifySuccess(
            "登録しました",
            "事業所を切り替えたため、直前の登録はこの画面の一覧に足していません。",
          );
        } else if (result.status === "error") {
          notifyError("登録できませんでした", result.message);
        }
        return;
      }
      setState(result);
      if (result.status === "success" && result.dealId) {
        if (
          Number.isFinite(submittedAccountItemId) &&
          submittedAccountItemId > 0
        ) {
          setRecentIds(
            recordRecentAccountItemId(
              submittedCompanyId,
              submittedAccountItemId,
            ),
          );
        }
        if (result.registeredExpense) {
          onRegistered?.(result.registeredExpense);
        }
        setLastSuccessDealId(result.dealId);
        notifySuccess(
          "登録しました",
          result.message ??
            (settleWithOfficerFunds
              ? `取引ID: ${result.dealId}。役員資金で決済済みです。`
              : `取引ID: ${result.dealId}`),
        );
        resetFormFields();
        requestAnimationFrame(() => {
          successRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
      } else if (result.status === "error") {
        notifyError("登録できませんでした", result.message);
      }
    });
  }

  function submitDespiteDuplicate() {
    if (isOcrPending) {
      return;
    }
    const form = formRef.current;
    if (!form) {
      return;
    }
    const formData = new FormData(form);
    formData.set("confirmDuplicate", "1");
    handleSubmit(formData);
  }

  function ignoreClosedAccountClear(): boolean {
    return accountItemId !== "" && !accountMenuOpenRef.current;
  }

  const duplicateWarning =
    state.status === "duplicate" &&
    state.duplicates != null &&
    state.duplicates.matches.length > 0 &&
    state.duplicates.issueDate === issueDate &&
    state.duplicates.amount === Number(amount)
      ? state.duplicates
      : null;

  return (
    <form
      ref={formRef}
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit(new FormData(event.currentTarget));
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="companyId" value={companyId} />
      {lastSuccessDealId ? (
        <div
          ref={successRef}
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded border border-green-200 bg-green-50 p-3 dark:border-green-900 dark:bg-green-950/40"
        >
          <p className="text-sm font-semibold text-green-700 dark:text-green-300">
            登録しました（取引ID: {lastSuccessDealId}）。
          </p>
          <p className="text-xs text-green-700/80 dark:text-green-300/80">
            {settleWithOfficerFunds
              ? "役員資金で決済済みです。続けて登録できます。フォームは空に戻しています。"
              : "続けて登録できます。フォームは空に戻しています。"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              color="primary"
              onPress={() => cameraInputRef.current?.click()}
            >
              続けて登録（カメラ）
            </Button>
            <Button
              as="a"
              size="sm"
              variant="bordered"
              href={`https://secure.freee.co.jp/deals#deal_id=${lastSuccessDealId}`}
              target="_blank"
              rel="noreferrer"
            >
              freeeで確認
            </Button>
          </div>
        </div>
      ) : null}

      <div
        className={`flex flex-col gap-3 rounded border border-dashed p-3 ${
          isDragging
            ? "border-[var(--freee-blue)] bg-[color-mix(in_srgb,var(--freee-blue)_12%,transparent)]"
            : "border-zinc-300 dark:border-zinc-700"
        }`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
          領収書・証憑（任意）
        </span>

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            handleFileSelected(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          onChange={(e) => {
            handleFileSelected(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            color="primary"
            isDisabled={isOcrPending}
            isLoading={isOcrPending}
            onPress={() => cameraInputRef.current?.click()}
          >
            カメラで撮影
          </Button>
          <Button
            type="button"
            size="sm"
            variant="bordered"
            isDisabled={isOcrPending}
            className="border-[var(--freee-border)] text-[var(--freee-text)]"
            onPress={() => galleryInputRef.current?.click()}
          >
            写真を選ぶ
          </Button>
        </div>

        {selectedFile ? (
          <div className="flex flex-col gap-2">
            {previewUrl ? (
              <div className="relative inline-block max-w-full">
                {/* eslint-disable-next-line @next/next/no-img-element -- blob preview URL */}
                <img
                  src={previewUrl}
                  alt="選択した領収書のプレビュー"
                  className={`max-h-48 w-auto rounded border border-zinc-200 object-contain dark:border-zinc-700 ${
                    isOcrPending ? "opacity-50" : ""
                  }`}
                />
                {isOcrPending ? (
                  <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded bg-black/45 px-3 text-center"
                    role="status"
                    aria-live="polite"
                  >
                    <Spinner size="md" color="white" />
                    <span className="text-sm font-medium text-white">
                      領収書を読み取り中…
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  {selectedFile.name}
                </p>
                {isOcrPending ? (
                  <ProcessingStatus label="領収書を読み取り中…" />
                ) : null}
              </div>
            )}

            {isOcrPending && previewUrl ? (
              <ProcessingStatus label="勘定科目・金額などを解析しています…" />
            ) : null}

            {ocrDone && !ocrError ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-green-600 dark:text-green-400">
                    {ocrFilledLabels.length > 0
                      ? `読み取り完了。${ocrFilledLabels.join("・")}を入力しました。内容を確認してから登録してください。`
                      : "読み取り完了。入力できる項目が見つかりませんでした。手動で入力してください。"}
                  </p>
                  <button
                    type="button"
                    disabled={isOcrPending}
                    onClick={handleRetryOcr}
                    className="text-sm text-zinc-500 underline hover:text-zinc-700 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-200"
                  >
                    再読み取り
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-zinc-500 dark:text-zinc-500">
              {isDragging
                ? "ここにドロップして読み取ります。"
                : "撮影・選択、Ctrl+V / ⌘V での貼り付け、またはドラッグで読み取ります。大きな写真は自動で圧縮します（目安 3.5MB 以下）。"}
            </p>
          </div>
        )}

        {ocrError ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-red-600 dark:text-red-400">{ocrError}</p>
            {selectedFile ? (
              <button
                type="button"
                disabled={isOcrPending}
                onClick={handleRetryOcr}
                className="w-fit text-sm text-zinc-600 underline hover:text-zinc-800 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                再読み取り
              </button>
            ) : null}
          </div>
        ) : null}

        {receiptId ? (
          <input type="hidden" name="receiptId" value={receiptId} />
        ) : null}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          発生日
        </span>
        <input
          type="date"
          name="issueDate"
          value={issueDate}
          onChange={(e) => handleIssueDateChange(e.target.value)}
          required
          className="rounded border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>

      <div className="flex flex-col gap-2">
        {(
          [
            { label: "よく使う", items: favoriteItems, starred: true },
            { label: "最近使った", items: recentItems, starred: false },
          ] as const
        ).map((section) =>
          section.items.length === 0 ? null : (
            <div key={section.label} className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {section.label}
              </span>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label={section.label}
              >
                {section.items.map((item) => {
                  const selected = accountItemId === String(item.id);
                  return (
                    <button
                      key={`${section.label}-${item.id}`}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleAccountItemChange(String(item.id))}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        selected
                          ? "border-[var(--freee-blue)] bg-[color-mix(in_srgb,var(--freee-blue)_16%,transparent)] text-[var(--freee-text)]"
                          : "border-zinc-300 text-zinc-700 dark:border-zinc-600 dark:text-zinc-200"
                      }`}
                    >
                      {section.starred ? (
                        <>
                          <span aria-hidden="true">★ </span>
                          {item.name}
                        </>
                      ) : (
                        item.name
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ),
        )}

        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <input type="hidden" name="accountItemId" value={accountItemId} />
            <Autocomplete
              label="勘定科目"
              aria-label="勘定科目"
              placeholder="科目名で検索"
              selectedKey={accountItemId || null}
              inputValue={accountInputValue}
              onOpenChange={(open) => {
                accountMenuOpenRef.current = open;
              }}
              onClear={() => {
                handleAccountItemChange("");
              }}
              onInputChange={(value) => {
                if (value === "" && ignoreClosedAccountClear()) {
                  return;
                }
                setAccountInputValue(value);
                if (!value) {
                  setAccountItemId("");
                }
              }}
              onSelectionChange={(key) => {
                if (key == null) {
                  if (ignoreClosedAccountClear()) {
                    return;
                  }
                  handleAccountItemChange("");
                  return;
                }
                handleAccountItemChange(key.toString());
              }}
              isRequired
              size="sm"
              variant="bordered"
              classNames={{
                base: "text-sm",
                listboxWrapper: "max-h-56",
              }}
              inputProps={{
                classNames: {
                  inputWrapper:
                    "border-[var(--freee-border)] bg-[var(--freee-surface)]",
                },
              }}
            >
              {accountItems.map((item) => (
                <AutocompleteItem key={String(item.id)} textValue={item.name}>
                  {item.name}
                </AutocompleteItem>
              ))}
            </Autocomplete>
          </div>
          <Button
            type="button"
            size="sm"
            variant="bordered"
            isDisabled={!accountItemId}
            aria-label={
              selectedIsFavorite
                ? "よく使うから外す"
                : "よく使うに追加"
            }
            className="mb-0.5 shrink-0 border-[var(--freee-border)]"
            onPress={() => {
              const id = Number(accountItemId);
              if (!Number.isFinite(id) || id <= 0) {
                return;
              }
              setFavoriteIds(toggleFavoriteAccountItemId(companyId, id));
            }}
          >
            {selectedIsFavorite ? "★" : "☆"}
          </Button>
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          税区分
        </span>
        <select
          name="taxCode"
          value={taxCode}
          onChange={(e) => setTaxCode(e.target.value)}
          required
          aria-describedby={
            accountItemId !== "" && taxCode === "" ? "tax-code-unset" : undefined
          }
          className={fieldClassName}
        >
          <option value="">選択してください</option>
          {taxCodes.map((tax) => (
            <option key={tax.code} value={tax.code}>
              {tax.name}
            </option>
          ))}
        </select>
      </label>
      {accountItemId !== "" && taxCode === "" ? (
        <p
          id="tax-code-unset"
          role="status"
          className="text-sm text-amber-700 dark:text-amber-400"
        >
          税区分が未選択です。この勘定科目からは自動で入らないので、選んでください。
        </p>
      ) : null}

      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          金額（円）
        </span>
        <input
          type="number"
          name="amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          min={1}
          required
          className="rounded border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          摘要（任意）
        </span>
        <input
          type="text"
          name="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="空欄でも登録できます"
          className="rounded border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
        />
      </label>

      {duplicateWarning ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40"
        >
          <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
            同じ発生日・同じ金額の経費が既にあります
          </p>
          <p className="text-sm text-amber-950 dark:text-amber-100">
            摘要や勘定科目が違っていても、この発生日と金額の登録があります。このまま登録すると、経費がもう1件増えます。
          </p>
          <ul className="list-disc pl-5 text-sm text-amber-950 dark:text-amber-100">
            {duplicateWarning.matches.map((match, index) => (
              <li
                key={`${match.accountItemId}:${match.description ?? ""}:${index}`}
              >
                {match.description ?? "摘要なし"} ·{" "}
                {match.accountItemName ?? "勘定科目不明"}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setState(initialState)}
              className="rounded-full border border-amber-400 px-4 py-2 text-sm text-amber-950 disabled:opacity-50 dark:border-amber-700 dark:text-amber-100"
            >
              やめる
            </button>
            <button
              type="button"
              disabled={isPending || isOcrPending}
              onClick={submitDespiteDuplicate}
              className="rounded-full bg-foreground px-4 py-2 text-sm text-background disabled:opacity-50"
            >
              それでも登録する
            </button>
          </div>
        </div>
      ) : null}
      {settleWithOfficerFunds ? (
        <p className="text-sm font-medium text-[var(--freee-text)]">
          登録すると、出金元口座は役員資金で決済します。
        </p>
      ) : null}
      <button
        type="submit"
        disabled={isPending || isOcrPending}
        className="rounded-full bg-foreground px-5 py-3 text-background disabled:opacity-50"
      >
        {isPending ? "登録中..." : "登録する"}
      </button>

      {state.status === "error" && (
        <p className="text-red-600 dark:text-red-400">{state.message}</p>
      )}
    </form>
  );
}
