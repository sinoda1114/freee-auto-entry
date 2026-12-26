import type { WalletTransaction } from "@/lib/freee/wallet";

const WAITING_FOR_DEAL = 1;

export function findUnregisteredTransfers(
  transactions: readonly WalletTransaction[],
  total: number,
): WalletTransaction[] {
  return transactions.filter(
    (txn) =>
      txn.walletableType === "bank_account" &&
      txn.entrySide === "expense" &&
      txn.description.startsWith("振込") &&
      txn.status === WAITING_FOR_DEAL &&
      Math.abs(txn.amount) === total &&
      Math.abs(txn.dueAmount) === total,
  );
}
