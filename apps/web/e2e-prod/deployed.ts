import { test as base, expect } from "@playwright/test";

export { expect };

/** On a test Vercel's firewall got in the way of. scripts/release_gate.py reads it: no rollback. */
const HELD_UP = "held-up-by-vercel";

/**
 * A test of a deployed site, sent with Vercel's bypass header: a protected preview needs it, and on
 * production it keeps the bot protection from challenging these pages. Only on the deployment's own
 * origin: extraHTTPHeaders would also send the secret to the map tile host.
 */
export const test = base.extend<{ asOurselves: undefined }>({
  asOurselves: [
    async ({ page, baseURL }, use, testInfo) => {
      const origin = new URL(baseURL ?? "").origin;
      const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      if (secret)
        await page.route(`${origin}/**`, (route) =>
          route.continue({
            headers: {
              ...route.request().headers(),
              "x-vercel-protection-bypass": secret,
              "x-vercel-set-bypass-cookie": "true",
            },
          }),
        );
      page.on("response", (response) => {
        const how = response.headers()["x-vercel-mitigated"];
        if (how && response.url().startsWith(`${origin}/`))
          testInfo.annotations.push({
            type: HELD_UP,
            description: `${how}: ${new URL(response.url()).pathname}`,
          });
      });
      await use(undefined);
    },
    { auto: true },
  ],
});
