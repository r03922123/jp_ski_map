import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ja } from "@/lib/i18n/ja";
import { shownName, startName } from "@/lib/place-name";

const sanosaka = {
  name: "White Resort HAKUBA SANOSAKA",
  nameJa: "ホワイトリゾート白馬さのさか",
};

describe("shownName", () => {
  it("takes the Japanese name on the Japanese page only", () => {
    expect(shownName(sanosaka, "ja", ja)).toBe(sanosaka.nameJa);
    expect(shownName(sanosaka, "en", en)).toBe(sanosaka.name);
  });

  it("keeps the name of a place that has no Japanese one", () => {
    expect(shownName({ name: "Woody", nameJa: null }, "ja", ja)).toBe("Woody");
    expect(shownName({ name: "Woody" }, "ja", ja)).toBe("Woody");
  });

  it("words a place without a name in the page's language", () => {
    expect(shownName({ name: "Dropped pin" }, "ja", ja)).toBe(ja.droppedPin);
    expect(shownName({ name: "Chosen place" }, "ja", ja)).toBe(ja.chosenPlace);
    expect(shownName({ name: "Chosen place" }, "en", en)).toBe("Chosen place");
  });
});

describe("startName", () => {
  it("names the start, and My hotel as such", () => {
    expect(startName(sanosaka.name, sanosaka, "ja", ja)).toBe(sanosaka.nameJa);
    expect(startName(null, sanosaka, "ja", ja)).toBe(sanosaka.nameJa);
    const hotel = `My hotel · ${sanosaka.name}`;
    expect(startName(hotel, sanosaka, "en", en)).toBe(hotel);
    expect(startName(hotel, sanosaka, "ja", ja)).toBe(
      `${ja.chipMyHotel} · ${sanosaka.nameJa}`,
    );
  });

  it("is empty without a start", () => {
    expect(startName(null, null, "en", en)).toBeNull();
  });
});
