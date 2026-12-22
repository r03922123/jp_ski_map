import { expect, type Page } from "@playwright/test";

/** The browser's memory of the 3D table (src/lib/table.ts), for a test to start from. */
export const tableSeen = (
  origin: string,
  look: "full" | "flat" | null,
  seen = true,
) => ({
  cookies: [],
  origins: [
    {
      origin,
      localStorage: [
        ...(look ? [{ name: "hakuba:table-look", value: look }] : []),
        ...(seen ? [{ name: "hakuba:table-seen", value: "1" }] : []),
      ],
    },
  ],
});

/** The Mac's own graphics in headless Chrome, which otherwise draws WebGL on the CPU. */
export const GPU =
  process.platform === "darwin"
    ? {
        launchOptions: {
          args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
        },
      }
    : {};

/** Waits for the light over the table (SPEC-hakuba-table T6), which loads the heights first. */
export const tableLit = (page: Page) =>
  expect(page.locator("canvas[data-table-light]")).toHaveAttribute(
    "data-lit",
    "all",
    { timeout: 20_000 },
  );
