import { expect, it } from "vitest";
import { adultTickets } from "@/lib/adult-tickets";

const at = (id: string, date = "2026-12-31") =>
  adultTickets(id, new Date(`${date}T12:00:00+09:00`));
it("leaves unsupported rates unknown, including the partner without its own source", () => {
  for (const id of ["cortina", "jp:unlisted", "missing", "constructor"])
    expect(at(id)).toBeNull();
  expect(at("norikura")?.joint).toBe("cortina");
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

it("switches joint window and Goryu night fares at midnight JST", () => {
  const before = new Date("2027-03-07T14:59:59Z");
  expect(adultTickets("goryu", before)?.night).toBe(6500);
  expect(adultTickets("goryu", new Date("2027-03-07T15:00:00Z"))?.night).toBe(
    2500,
  );
  for (const id of ["goryu", "hakuba47"]) {
    expect(adultTickets(id, new Date("2027-03-14T14:59:59Z"))?.day).toBe(10000);
    const spring = adultTickets(id, new Date("2027-03-14T15:00:00Z"));
    expect(spring).toMatchObject({
      day: 9000,
      deposit: 500,
      period: "spring",
      joint: id === "goryu" ? "hakuba47" : "goryu",
    });
    expect(spring?.online).toBeUndefined();
    expect(spring?.night).toBeUndefined();
    expect(
      adultTickets(id, new Date("2027-03-09T14:59:59Z"))?.online,
    ).toBeDefined();
    expect(
      adultTickets(id, new Date("2027-03-09T15:00:00Z"))?.online,
    ).toBeUndefined();
    expect(adultTickets(id, new Date("2027-03-31T14:59:59Z"))?.day).toBe(9000);
    expect(adultTickets(id, new Date("2027-03-31T15:00:00Z"))).toBeNull();
  }
  for (const id of ["jigatake", "iwatake"])
    expect(at(id, "2027-03-15")).toBeNull();
});
it("separates all mountain peak from Moiwa and leaves gaps unknown", () => {
  const united = "jp:niseko-united",
    moiwa = "jp:niseko-moiwa-ski-resort";
  expect(at(united)?.day).toBe(13500);
  expect(at(united, "2027-03-01")?.day).toBe(12600);
  expect(at(united, "2026-11-28")?.buy).toBeUndefined();
  expect(at(united, "2026-11-28")?.day).toBe(8800);
  expect(at(moiwa)?.day).toBe(13000);
  expect(at(moiwa, "2027-03-01")).toBeNull();
  expect(at(moiwa, "2027-03-02")).toBeNull();
  expect(at(moiwa, "2027-03-03")?.day).toBe(8400);
});
