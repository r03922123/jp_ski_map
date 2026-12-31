import { expect, it } from "vitest";
import { adultTickets } from "@/lib/adult-tickets";

const at = (id: string, date = "2026-12-31") =>
  adultTickets(id, new Date(`${date}T12:00:00+09:00`));
it("leaves unsupported rates unknown, including the partner without its own source", () => {
  for (const id of ["cortina", "jp:niseko-united", "missing", "constructor"])
    expect(at(id)).toBeNull();
  expect(at("norikura")?.joint).toBe("cortina");
  expect(at("norikura", "2027-03-15")?.joint).toBeUndefined();
  expect(at("norikura")?.half).toBeUndefined();
});
it("keeps joint day fares separate from refundable deposits", () => {
  for (const id of ["goryu", "hakuba47"]) {
    const fare = at(id);
    expect(fare?.excludingDeposit).toBe(9500);
    expect(fare?.deposit).toBe(500);
    expect(fare?.joint).toBe(id === "goryu" ? "hakuba47" : "goryu");
    expect(fare?.night).toBe(id === "goryu" ? 6500 : undefined);
  }
});
it("switches periods and expires by Japan date", () => {
  expect(at("happo-one", "2026-12-18")?.day).toBe(6400);
  expect(at("happo-one", "2026-12-19")?.half).toBe(8100);
  expect(at("happo-one", "2027-03-23")?.half).toBeUndefined();
  expect(at("sanosaka", "2027-03-01")?.night).toBeUndefined();
  expect(adultTickets("sanosaka", new Date("2027-03-22T14:59:59Z"))?.day).toBe(
    5700,
  );
  expect(adultTickets("sanosaka", new Date("2027-03-22T15:00:00Z"))).toBeNull();
  expect(at("tsugaike", "2027-05-06")).toBeNull();
  expect(at("iwatake", "2027-12-31")).toBeNull();
  expect(at("kashimayari", "2025-12-31")).toBeNull();
});

it("uses posted window amounts even when the operator includes the deposit", () => {
  expect(at("goryu", "2026-12-15")?.day).toBe(9000);
  expect(at("hakuba47")?.day).toBe(10000);
  expect(at("kashimayari")?.day).toBe(6200);
  expect(at("kashimayari")?.deposit).toBe(1000);
});

it("states the identity and reload requirements in both languages", () => {
  const offer = at("tsugaike")?.online;
  expect(offer?.[0]).toMatch(/My Number.*xID.*eligible.*IC/);
  expect(offer?.[1]).toMatch(/マイナンバーカード.*xID.*対象.*IC/);
});

it("fails closed without a valid clock", () => {
  expect(adultTickets("goryu", new Date(Number.NaN))).toBeNull();
});

it.each([
  ["jigatake", "03-14", 5500, null],
  ["iwatake", "03-14", 7500, null],
  ["kashimayari", "03-22", 6200, null],
  ["sanosaka", "03-22", 5700, null],
  ...["goryu", "hakuba47"].flatMap(
    (id) =>
      [
        [id, "12-15", 9000, 10000],
        [id, "03-14", 10000, null],
      ] as const,
  ),
  ["happo-one", "12-18", 6400, 9800],
  ["happo-one", "03-22", 9800, 6400],
  ["happo-one", "05-05", 6400, null],
  ["tsugaike", "12-11", 8000, 9800],
  ["tsugaike", "03-22", 9800, 8000],
  ["tsugaike", "05-05", 8000, null],
  ["norikura", "12-18", 5500, 6500],
  ["norikura", "03-14", 6500, 5500],
  ["norikura", "04-04", 5500, null],
] as const)("%s at the end of %s JST", (id, day, before, after) => {
  const last = Date.parse(
    `${day.startsWith("12") ? 2026 : 2027}-${day}T23:59:00+09:00`,
  );
  expect(adultTickets(id, new Date(last))?.day ?? null).toBe(before);
  expect(adultTickets(id, new Date(last + 60000))?.day ?? null).toBe(after);
});

it.each([
  ["goryu", "03-07", 6500],
  ["sanosaka", "02-28", 3800],
] as const)("expires %s night separately", (id, day, price) => {
  const last = Date.parse(`2027-${day}T23:59:00+09:00`);
  expect(adultTickets(id, new Date(last))?.night).toBe(price);
  const next = adultTickets(id, new Date(last + 60000));
  expect(next).not.toBeNull();
  expect(next?.night).toBeUndefined();
});

it("records review deadlines independently of published day periods", () => {
  expect(at("jigatake")?.reviewBy).toBe("2027-03-14");
  expect(at("iwatake")?.reviewBy).toBe("2027-03-14");
  for (const id of ["goryu", "hakuba47"]) {
    expect(at(id)?.reviewBy).toBe("2027-03-07");
    expect(at(id, "2027-03-08")?.day).toBe(10000);
  }
});
