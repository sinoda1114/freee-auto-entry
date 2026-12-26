"use client";

import { Button, Radio, RadioGroup } from "@heroui/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { switchCompanyAction } from "@/app/company-actions";
import { ProcessingStatus } from "@/app/components/ProcessingStatus";
import { buildLoginHref } from "@/lib/auth/return-to";
import { TRAVEL_HANDOFF_KEY } from "@/lib/travel/config";
import {
  loadTravelAction,
  registerTravelAction,
  type TravelState,
} from "./actions";

type View = TravelState | { status: "loading" } | { status: "empty" };
type Ready = Extract<TravelState, { status: "ready" }>;

const LOST_CONNECTION =
  "通信が途切れました。もう一度開くと、登録済みかどうかを確かめてから続けます。";

const yen = (amount: number): string => `${amount.toLocaleString("ja-JP")}円`;
const day = (iso: string): string => iso.replaceAll("-", "/");
const period = (startOn: string, endOn: string): string =>
  startOn === endOn ? day(startOn) : `${day(startOn)}〜${day(endOn).slice(5)}`;

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-md bg-amber-50 px-3 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {children}
    </p>
  );
}

function Confirm({
  ready,
  noteUrl,
  isRegistering,
  onRegister,
}: {
  ready: Ready;
  noteUrl: string;
  isRegistering: boolean;
  onRegister: (transferId: number) => void;
}) {
  const { transfers } = ready;
  const [selectedId, setSelectedId] = useState(
    transfers.length === 1 ? transfers[0]!.id : null,
  );
  const selected = transfers.find(({ id }) => id === selectedId);
  const rows = [
    ["勘定科目", ready.accountItemName],
    ["税区分", selected?.taxName ?? "—"],
    ["金額", yen(ready.total)],
    ["備考", ready.description],
  ];
  return (
    <>
      <RadioGroup
        label={
          transfers.length === 1
            ? "金額が同じ未処理の振込が1件見つかりました。"
            : `金額が同じ未処理の振込が${transfers.length}件あります。どの振込か選択してください。`
        }
        value={selectedId === null ? "" : String(selectedId)}
        onValueChange={(value) => setSelectedId(Number(value))}
        isDisabled={isRegistering}
      >
        {transfers.map((transfer) => (
          <Radio key={transfer.id} value={String(transfer.id)}>
            {day(transfer.date)}　{transfer.description}　{yen(ready.total)}
          </Radio>
        ))}
      </RadioGroup>
      <dl className="divide-y divide-[var(--freee-border)] text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-4 py-2">
            <dt className="w-20 shrink-0 text-[var(--freee-text-muted)]">
              {label}
            </dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="text-sm">
        <h2 className="text-[var(--freee-text-muted)]">
          内訳（{ready.items.length}件）
        </h2>
        <ul>
          {ready.items.map((item) => (
            <li key={item.no} className="flex justify-between gap-3 py-1">
              <span>
                No.{item.no}　{period(item.startOn, item.endOn)}　{item.place}
              </span>
              <span className="shrink-0">{yen(item.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex justify-end gap-2">
        <Button as="a" href={noteUrl} variant="flat" isDisabled={isRegistering}>
          キャンセル
        </Button>
        <Button
          color="primary"
          isDisabled={!selected}
          isLoading={isRegistering}
          onPress={() => selected && onRegister(selected.id)}
        >
          登録する
        </Button>
      </div>
    </>
  );
}

export function TravelView({
  companyId,
  noteUrl,
}: {
  companyId: string;
  noteUrl: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>({ status: "loading" });
  const [isRegistering, setIsRegistering] = useState(false);

  const show = useCallback((next: View) => {
    setView(next);
    if (next.status === "registered") {
      sessionStorage.removeItem(TRAVEL_HANDOFF_KEY);
      location.replace(next.returnUrl);
    }
  }, []);

  const load = useCallback(async (): Promise<View> => {
    const encoded = sessionStorage.getItem(TRAVEL_HANDOFF_KEY);
    if (!encoded) return { status: "empty" };
    try {
      const state = await loadTravelAction(encoded);
      if (state.status !== "otherCompany") return state;
      const switched = await switchCompanyAction(companyId);
      if (switched.status !== "switched") return { status: "login" };
      router.refresh();
      return await loadTravelAction(encoded);
    } catch {
      return { status: "error", message: LOST_CONNECTION };
    }
  }, [companyId, router]);

  useEffect(() => {
    void load().then(show);
  }, [load, show]);

  const reload = async () => {
    setView({ status: "loading" });
    show(await load());
  };

  const register = async (transferId: number) => {
    const encoded = sessionStorage.getItem(TRAVEL_HANDOFF_KEY);
    if (!encoded) return setView({ status: "empty" });
    setIsRegistering(true);
    try {
      show(await registerTravelAction(encoded, transferId));
    } catch {
      setView({ status: "error", message: LOST_CONNECTION });
    } finally {
      setIsRegistering(false);
    }
  };

  const backToNote = (
    <Button as="a" href={noteUrl} variant="flat">
      出張手当ノートに戻る
    </Button>
  );

  return (
    <div className="panel mt-4 space-y-4 px-4 py-4">
      {view.status === "loading" ? (
        <ProcessingStatus label="freee の振込を確認しています…" />
      ) : null}
      {view.status === "registered" ? (
        <ProcessingStatus label="登録しました。出張手当ノートに戻っています…" />
      ) : null}
      {view.status === "empty" ? (
        <>
          <p className="text-sm">
            出張手当ノートの「freee に登録」から開いてください。
          </p>
          {backToNote}
        </>
      ) : null}
      {view.status === "login" || view.status === "otherCompany" ? (
        <>
          <p className="text-sm">
            株式会社Waalsforceの freee にログインしてください。ログイン後、この画面に戻ります。
          </p>
          <Button
            as="a"
            href={buildLoginHref("/expenses/travel")}
            color="primary"
          >
            freeeと連携する
          </Button>
        </>
      ) : null}
      {view.status === "error" ? (
        <>
          <Notice>{view.message}</Notice>
          <div className="flex gap-2">
            {backToNote}
            <Button color="primary" onPress={() => void reload()}>
              もう一度開く
            </Button>
          </div>
        </>
      ) : null}
      {view.status === "noTransfer" ? (
        <>
          <Notice>
            {yen(view.total)}
            の未処理の振込が、freee に見つかりません。何も登録していません。振込の明細が届いてから、もう一度お試しください。登録が済むまで、出張手当ノートのお知らせを受け取るスマホに、毎朝お知らせします。
          </Notice>
          {backToNote}
        </>
      ) : null}
      {view.status === "ready" ? (
        <Confirm
          ready={view}
          noteUrl={noteUrl}
          isRegistering={isRegistering}
          onRegister={(id) => void register(id)}
        />
      ) : null}
    </div>
  );
}
