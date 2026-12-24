import { HeroUIProvider } from "@heroui/react";
import { render, screen } from "@/test/test-utils";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CompanySwitcher } from "./CompanySwitcher";

const switchCompanyActionMock = vi.fn();

vi.mock("./company-actions", () => ({
  switchCompanyAction: (...args: unknown[]) => switchCompanyActionMock(...args),
}));

const companies = [
  { companyId: "11122591", companyName: "株式会社Waalsforce" },
  { companyId: "11040830", companyName: "篠田 ITサービス" },
];

async function selectCompany(name: string) {
  const user = userEvent.setup();
  const trigger = screen.getByLabelText("事業所を切り替え");
  await user.click(trigger);
  await user.click(await screen.findByRole("option", { name }));
}

describe("CompanySwitcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete document.documentElement.dataset.companyBg;
    delete document.documentElement.dataset.companySwitching;
    if (!document.getElementById("main-content")) {
      const main = document.createElement("main");
      main.id = "main-content";
      document.body.appendChild(main);
    }
    document.getElementById("main-content")?.removeAttribute("inert");
  });

  it("shows the next company immediately and finishes after the active company catches up", async () => {
    let resolveAction: ((value: { status: "switched" }) => void) | undefined;
    switchCompanyActionMock.mockReturnValue(
      new Promise<{ status: "switched" }>((resolve) => {
        resolveAction = resolve;
      }),
    );
    const view = render(
      <CompanySwitcher companies={companies} activeCompanyId="11122591" />,
    );

    const trigger = screen.getByLabelText("事業所を切り替え");
    const selection = selectCompany("篠田 ITサービス");

    await vi.waitFor(() => expect(trigger).toHaveAttribute("data-disabled", "true"));
    expect(document.documentElement.dataset.companyBg).toBe("shinoda");
    expect(document.documentElement.dataset.companySwitching).toBe("true");
    expect(document.getElementById("main-content")).toHaveAttribute("inert");
    expect(screen.getByText("事業所を切り替えています")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "篠田 ITサービスに切り替えています",
    );
    resolveAction?.({ status: "switched" });
    await selection;
    view.rerender(
      <HeroUIProvider>
        <CompanySwitcher companies={companies} activeCompanyId="11040830" />
      </HeroUIProvider>,
    );
    await vi.waitFor(() =>
      expect(trigger).not.toHaveAttribute("data-disabled", "true"),
    );
    expect(document.documentElement.dataset.companySwitching).toBeUndefined();
    expect(document.documentElement.dataset.companyBg).toBe("shinoda");
    expect(document.getElementById("main-content")).not.toHaveAttribute("inert");
    expect(screen.queryByText("事業所を切り替えています")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "篠田 ITサービスに切り替えました",
    );
  });

  it("restores the active company and shows an error when switching fails", async () => {
    switchCompanyActionMock.mockResolvedValue({ status: "not-connected" });
    render(
      <CompanySwitcher companies={companies} activeCompanyId="11122591" />,
    );

    await selectCompany("篠田 ITサービス");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "事業所を切り替えられませんでした",
    );
    expect(screen.getByLabelText("事業所を切り替え")).toHaveTextContent(
      "株式会社Waalsforce",
    );
    expect(document.documentElement.dataset.companyBg).toBe("default");
    expect(document.documentElement.dataset.companySwitching).toBeUndefined();
    expect(screen.queryByText("事業所を切り替えています")).toBeNull();
  });

  it("restores the active company when the switch request throws", async () => {
    switchCompanyActionMock.mockRejectedValue(new Error("network"));
    render(
      <CompanySwitcher companies={companies} activeCompanyId="11122591" />,
    );

    await selectCompany("篠田 ITサービス");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "再試行してください",
    );
    expect(document.documentElement.dataset.companyBg).toBe("default");
    expect(document.documentElement.dataset.companySwitching).toBeUndefined();
    expect(screen.queryByText("事業所を切り替えています")).toBeNull();
  });
});
