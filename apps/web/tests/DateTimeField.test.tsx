import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { DateTimeField } from "@/components/DateTimeField";
import { I18nProvider } from "@/lib/i18n";

beforeEach(() => localStorage.clear());

const field = () =>
  render(
    <I18nProvider>
      <DateTimeField
        aria-label="time"
        value="2026-12-22T18:21"
        onChange={() => {}}
      />
    </I18nProvider>,
  );

// The browser writes a datetime-local value in its own language, whatever the page's is
it("in Japanese, covers the browser's format until the box is being edited", () => {
  localStorage.setItem("hakuba:locale", "ja");
  field();
  const input = screen.getByLabelText("time");
  expect(screen.getByText("2026/12/22(火) 18:21")).toBeInTheDocument();
  expect(input).toHaveValue("2026-12-22T18:21");
  fireEvent.focus(input);
  expect(screen.queryByText("2026/12/22(火) 18:21")).toBeNull();
  fireEvent.blur(input);
  expect(screen.getByText("2026/12/22(火) 18:21")).toBeInTheDocument();
});

it("in English, leaves the browser's own format alone", () => {
  const { container } = field();
  expect(container.textContent).toBe("");
});
