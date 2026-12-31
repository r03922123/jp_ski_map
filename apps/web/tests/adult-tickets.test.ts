import { expect, it } from "vitest";
import { adultTickets } from "@/lib/adult-tickets";

const at = (id: string, date = "2026-12-31") =>
  adultTickets(id, new Date(`${date}T12:00:00+09:00`));
it("leaves unsupported rates unknown, including the partner without its own source", () => {
  for (const id of ["cortina", "jp:niseko-united", "missing", "constructor"])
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
