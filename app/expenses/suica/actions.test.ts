import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  encodeSuicaHandoffPayload,
  type SuicaTransitItem,
} from "@/lib/suica/history";

const createDealMock = vi.fn();
const getAccountItemsMock = vi.fn();

vi.mock("@/lib/freee/session-client", () => ({
  getValidFreeeAuth: async () => ({ accessToken: "token", companyId: "1" }),
}));
vi.mock("@/lib/freee/memo-tag", () => ({ getAppMemoTagId: async () => 7 }));
vi.mock("@/lib/freee/suica-existing", () => ({
  listExistingSuicaFingerprints: async () => new Set<string>(),
}));
vi.mock("@/lib/freee/accounting", () => ({
  createDeal: (...args: unknown[]) => createDealMock(...args),
  getAccountItems: () => getAccountItemsMock(),
}));
vi.mock("@/lib/freee/company", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/freee/company")>()),
  getCompanyDetail: async () => ({ orgCode: 2, fiscalYears: [] }),
}));

import { createSuicaExpensesAction } from "./actions";

function item(date: string, amount: number): SuicaTransitItem {
  return {
    date,
    amount,
    balance: 1000,
    processType: 1,
    entranceCode: 1,
    exitCode: 2,
    region: 0,
    sequence: 1,
    description: "Suica 電車",
  };
}

function form(selectedIndexes: string, companyId = "1"): FormData {
  const formData = new FormData();
  formData.set("companyId", companyId);
  formData.set(
    "encodedItems",
    encodeSuicaHandoffPayload({
      v: 1,
      items: [item("2026-07-01", 200), item("2026-07-02", 300)],
    }),
  );
  formData.set("accountItemId", "10");
  formData.set("taxCode", "136");
  formData.set("selectedIndexes", selectedIndexes);
  return formData;
}

describe("createSuicaExpensesAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDealMock.mockResolvedValue({ id: 1 });
    getAccountItemsMock.mockResolvedValue([]);
  });

  it("registers only the selected rows", async () => {
    const result = await createSuicaExpensesAction({ status: "idle" }, form("1"));

    expect(result).toMatchObject({ status: "success", registeredCount: 1 });
    expect(createDealMock).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ issueDate: "2026-07-02", amount: 300 }),
    );
  });

  it.each(["", "9", "abc", "0,9"])(
    "registers nothing when the selection is invalid: %j",
    async (selectedIndexes) => {
      const result = await createSuicaExpensesAction(
        { status: "idle" },
        form(selectedIndexes),
      );

      expect(result.status).toBe("error");
      expect(createDealMock).not.toHaveBeenCalled();
    },
  );

  it("does not register into another company after a switch in another tab", async () => {
    const result = await createSuicaExpensesAction(
      { status: "idle" },
      form("0", "2"),
    );

    expect(result.status).toBe("error");
    expect(createDealMock).not.toHaveBeenCalled();
  });
});
