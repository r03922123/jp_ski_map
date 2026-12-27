import { devices } from "@playwright/test";
import smoke from "./playwright.config";

// Production itself, once a deploy is complete (SPEC-deploy, "Release gate"): the smoke suite and
// after-deploy.spec.ts on a phone and a laptop. A failure here rolls production back.
// Chromium only: WebKit and a real device are checked by hand.
export default {
  ...smoke,
  testIgnore: [],
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
      // waits for a search from the laptop's map centre, which a phone doesn't have
      grepInvert: /whole valley in view/,
    },
    {
      name: "laptop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
};
