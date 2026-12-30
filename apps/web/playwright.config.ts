import { defineConfig, devices } from "@playwright/test";
import { GPU, tableSeen } from "./e2e/table-state";

const PORT = 3000;
const API_PORT = 8010;
// Next allows one dev server per folder: while `pnpm dev:https` serves a phone, run the
// suite against it with E2E_BASE_URL=https://127.0.0.1:3443 (its self-signed cert is
// accepted for tests) instead of starting `pnpm dev`.
const BASE_URL = process.env.E2E_BASE_URL || undefined; // "" counts as unset

// The suite's flows run on the flat map, which every trip gets anyway: headless Chrome draws
// WebGL on the CPU, where the 3D table is slow enough for its frame guard to step in at some
// point of a test. E2E_TABLE=1 runs them on the 3D table instead, on the Mac's GPU.
// table.spec.ts tests the table itself.
const ON_TABLE = process.env.E2E_TABLE === "1";
const ORIGIN = new URL(BASE_URL ?? `http://127.0.0.1:${PORT}`).origin;

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: BASE_URL ?? `http://127.0.0.1:${PORT}`,
    ignoreHTTPSErrors: BASE_URL !== undefined,
    storageState: tableSeen(ORIGIN, ON_TABLE ? "full" : "flat"),
    ...(ON_TABLE && GPU),
    // a failure that shows only under load (Task 88) leaves a full trace to read
    trace: "retain-on-failure",
    // page.route never sees a request the service worker makes, so a mocked failure would
    // silently reach the real API
    serviceWorkers: "block",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // iPhones run WebKit, which sizes form controls its own way (it ignores min-height on a
    // <select>), so the touch-target check runs there too
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testMatch: [
        "saved-fallback.spec.ts",
        "touch-targets.spec.ts",
        "share-phone.spec.ts",
      ],
    },
  ],
  webServer: [
    {
      command: `uv run --project ../../services/api uvicorn hakuba_api.main:app --port ${API_PORT} --host 127.0.0.1`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    ...(BASE_URL
      ? []
      : [
          {
            command: `pnpm dev --port ${PORT} --hostname 127.0.0.1`,
            url: `http://127.0.0.1:${PORT}`,
            reuseExistingServer: true,
            timeout: 120_000,
          },
        ]),
  ],
});
