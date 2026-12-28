import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OFFICIAL_MAP, StopLines, StopLinesNow } from "@/components/StopLines";
import * as api from "@/lib/api";

afterEach(() => vi.restoreAllMocks());

const line = (over: Partial<api.StopLine>): api.StopLine => ({
  routeId: "e2",
  lineId: "line-e",
  name: "Iwatake",
  kind: "day",
  toward: "Hakuba Iwatake Snow Field",
  rule: "board_only",
  nextTimes: ["08:14", "09:14", "10:14"],
  lastTime: "10:14",
  serviceFrom: "2026-12-19",
  serviceTo: "2027-03-22",
  freeWithPass: true,
  adultJpy: 500,
  sourceUrl: null,
  ...over,
});

it("loads the stop's lines only when opened and says which are drop-off only", async () => {
  const fetch = vi.spyOn(api, "fetchStopLines").mockResolvedValue({
    stopId: "stop-hotel-hakuba",
    name: "Hotel Hakuba",
    basis: "published",
    lines: [
      line({}),
      line({
        toward: "Pension Minamijujisei",
        rule: "alight_only",
        nextTimes: ["14:28"],
      }),
    ],
  });
  const { container } = render(
    <StopLines stopId="stop-hotel-hakuba" at="2027-01-12T08:00:00+09:00" />,
  );
  expect(fetch).not.toHaveBeenCalled();
  const details = container.querySelector("details");
  if (!details) throw new Error("no details");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  await waitFor(() => screen.getByLabelText("Lines at this stop"));
  expect(fetch).toHaveBeenCalledWith(
    "stop-hotel-hakuba",
    "2027-01-12T08:00:00+09:00",
  );
  const items = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(items[0]).toContain("E2 to Hakuba Iwatake Snow Field · boarding only");
  expect(items[0]).toContain("Next 08:14, 09:14, 10:14");
  expect(items[0]).toContain("Last departure 10:14");
  expect(items[0]).toContain("free with a Hakuba Valley pass");
  expect(items[1]).toContain("drop-off only");
  expect(items[1]).toContain("Arrives 14:28");
  expect(
    screen.getByRole("link", { name: /Promotion Board map/ }),
  ).toHaveProperty("href", `${OFFICIAL_MAP}`);
});

it("says when the times are expected from last season, not published", async () => {
  vi.spyOn(api, "fetchStopLines").mockResolvedValue({
    stopId: "stop-happo",
    name: "Happo",
    basis: "expected",
    lines: [line({})],
  });
  render(<StopLinesNow stopId="stop-happo" at="2027-01-12T08:00:00+09:00" />);
  await waitFor(() => screen.getByText(/expected from last season/));
  expect(screen.queryByText(/published timetables/)).toBeNull();
});

it("once the last bus has gone, the stop's card gives tomorrow's first", async () => {
  const answer = (lines: api.StopLine[]) => ({
    stopId: "stop-happo",
    name: "Happo",
    basis: "published" as const,
    lines,
  });
  const fetch = vi
    .spyOn(api, "fetchStopLines")
    .mockResolvedValueOnce(answer([line({ nextTimes: [] })]))
    .mockResolvedValueOnce(
      answer([
        line({ rule: "alight_only", nextTimes: ["06:30"] }),
        line({ nextTimes: ["08:14"] }),
        line({ routeId: "v2", toward: "Cortina", nextTimes: ["07:50"] }),
      ]),
    );
  render(<StopLinesNow stopId="stop-happo" at="2027-01-12T11:00:00.000Z" />);
  expect(
    await screen.findByText("First bus tomorrow: 07:50, V2 to Cortina"),
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(
    "stop-happo",
    "2027-01-13T00:00:00+09:00",
  );
});
