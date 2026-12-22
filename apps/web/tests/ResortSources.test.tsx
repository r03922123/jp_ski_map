import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ResortSources } from "@/components/ResortSources";

const hrefs = () =>
  screen
    .getAllByRole("link", { hidden: true })
    .map((a) => a.getAttribute("href"));

it("stays closed until asked, and links every page the numbers come from", () => {
  render(
    <ResortSources statsSource="https://www.hakubavalley.com/en/info/ (checked 2026-10-29); dayTicketJpy: https://www.happo-one.jp/price/." />,
  );
  expect(screen.getByText("Sources").closest("details")).not.toHaveAttribute(
    "open",
  );
  expect(hrefs()).toEqual([
    "https://www.openstreetmap.org/copyright",
    "https://www.hakubavalley.com/en/weather_en/",
    "https://weathernews.jp/ski/",
    "https://open-meteo.com/",
    "https://www.hakubavalley.com/en/info/",
    "https://www.happo-one.jp/price/",
  ]);
  for (const a of screen.getAllByRole("link", { hidden: true })) {
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  }
});

it("never turns a non-web URL into a link", () => {
  render(<ResortSources statsSource="javascript:alert(1) data:text/html,x" />);
  expect(screen.getByText(/javascript:alert\(1\)/)).toBeInTheDocument();
  expect(hrefs().every((h) => h?.startsWith("https://"))).toBe(true);
});
