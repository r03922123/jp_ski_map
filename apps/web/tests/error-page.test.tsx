import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import { I18nProvider } from "@/lib/i18n";

describe("error page", () => {
  it("replaces a blank screen with a message and a retry", () => {
    const reset = vi.fn();
    render(<ErrorPage error={new Error("boom")} reset={reset} />);
    expect(
      screen.getByRole("heading", { name: "Something went wrong" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalled();
  });

  it("has no English in Japanese", () => {
    localStorage.setItem("hakuba:locale", "ja");
    const error = Object.assign(new Error("boom"), { digest: "123" });
    const { container } = render(
      <I18nProvider>
        <ErrorPage error={error} reset={() => {}} />
      </I18nProvider>,
    );
    localStorage.clear();
    expect(container).toHaveTextContent("問題が発生しました");
    expect(container).toHaveTextContent("エラー番号: 123");
    expect(container.textContent).not.toMatch(/[A-Za-z]/);
  });
});
