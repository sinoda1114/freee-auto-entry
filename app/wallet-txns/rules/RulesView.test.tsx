import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { RulesView } from "./RulesView";

const toggleMock = vi.fn();
const notifyErrorMock = vi.fn();

vi.mock("./actions", () => ({
  toggleMatcherActiveAction: (...args: unknown[]) => toggleMock(...args),
  updateMatcherFieldsAction: vi.fn(),
}));
vi.mock("@/lib/ui/notify", () => ({
  notifySuccess: vi.fn(),
  notifyError: (...args: unknown[]) => notifyErrorMock(...args),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/wallet-txns/rules",
}));

describe("RulesView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("tells the user when freee rejects turning a rule off", async () => {
    toggleMock.mockResolvedValue({
      status: "error",
      message: "freee accounting API request failed: 400",
    });
    render(
      <RulesView
        matchers={[
          {
            id: 9,
            entrySide: "expense",
            description: "サンプル通信",
            condition: 0,
            priority: 1,
            act: 1,
            accountItemName: "通信費",
            taxName: "課対仕入10%",
            active: true,
          },
        ]}
        accountItems={[]}
        taxCodes={[]}
      />,
    );

    const [toggle] = screen.getAllByRole("button", { name: "無効化" });
    await userEvent.click(toggle!);

    await waitFor(() => {
      expect(notifyErrorMock).toHaveBeenCalledWith(
        "ルールの状態を変更できませんでした",
        "freee accounting API request failed: 400",
      );
    });
  });
});
