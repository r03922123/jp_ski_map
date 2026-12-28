import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

/** Width and height from a PNG's header, read from apps/web. */
function pngSize(path: string): string {
  const png = readFileSync(join(process.cwd(), path));
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

describe("web app manifest (SPEC-web-app v1.16)", () => {
  it("opens from the home screen as its own window", () => {
    const m = manifest();

    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
  });

  it("lists a 192 and a 512 PNG icon, and a maskable one for Android launchers", () => {
    const icons = manifest().icons ?? [];

    expect(icons.map((i) => [i.sizes, i.purpose])).toEqual([
      ["192x192", undefined],
      ["512x512", undefined],
      ["512x512", "maskable"],
    ]);
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      expect(pngSize(`public${icon.src}`)).toBe(icon.sizes);
    }
  });

  it("gives iOS a 180 px home-screen icon", () => {
    expect(pngSize("src/app/apple-icon.png")).toBe("180x180");
  });
});
