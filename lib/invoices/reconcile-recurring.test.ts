import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/recurring-invoices", () => ({
  hasInvoiceGeneration: vi.fn().mockResolvedValue(false),
  recordInvoiceGeneration: vi.fn(),
  listRecurringInvoiceTemplates: vi.fn().mockResolvedValue([
    { id: "t-1", name: "保守", partnerId: 10, subject: "保守", active: true },
  ]),
}));

import {
  billingDateInMonth,
  findMatchingInvoice,
  reconcileRecurringInvoiceHistory,
  subjectsLikelyMatch,
} from "./reconcile-recurring";
import type { InvoiceSummary } from "@/lib/freee/invoice";

function invoice(
  overrides: Partial<InvoiceSummary> & Pick<InvoiceSummary, "id" | "subject" | "billingDate" | "partnerId">,
): InvoiceSummary {
  return {
    companyId: "1",
    invoiceNumber: "N-1",
    sendingStatus: "sent",
    paymentStatus: "unsettled",
    dealStatus: "unregistered",
    totalAmount: 1000,
    partnerName: "取引先",
    reportUrl: "https://example.com",
    ...overrides,
  };
}

describe("subjectsLikelyMatch", () => {
  it("matches ignoring whitespace", () => {
    expect(
      subjectsLikelyMatch("博報堂プロダクツ 7月分", "博報堂プロダクツ7月分"),
    ).toBe(true);
  });
});

describe("findMatchingInvoice", () => {
  it("picks partner+month+subject match", () => {
    const match = findMatchingInvoice(
      [
        invoice({
          id: 1,
          partnerId: 10,
          billingDate: "2026-06-01",
          subject: "別件",
        }),
        invoice({
          id: 2,
          partnerId: 10,
          billingDate: "2026-07-19",
          subject: "博報堂プロダクツ 7月分 開発案件",
        }),
      ],
      { partnerId: 10, subject: "博報堂プロダクツ 開発案件" },
      "2026-07",
    );
    expect(match?.id).toBe(2);
  });

  it("rejects wrong month", () => {
    expect(billingDateInMonth("2026-07-19", "2026-06")).toBe(false);
  });
});

describe("reconcileRecurringInvoiceHistory", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not mark a month as created from a canceled invoice", async () => {
    const canceled = {
      id: 1,
      company_id: 1,
      invoice_number: "N-1",
      subject: "保守",
      billing_date: "2026-07-31",
      sending_status: "unsent",
      payment_status: "unsettled",
      deal_status: "unregistered",
      total_amount: 1000,
      partner_id: 10,
      partner_name: "取引先",
      report_url: "https://example.com/1",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => ({
          invoices:
            new URL(url).searchParams.get("cancel_status") === "uncanceled"
              ? []
              : [canceled],
        }),
      })),
    );

    const result = await reconcileRecurringInvoiceHistory({
      auth: { accessToken: "token", companyId: "1" },
      db: { execute: vi.fn() },
      targetMonths: ["2026-07"],
    });

    expect(result).toMatchObject({ linked: 0, unmatched: 1 });
  });
});
