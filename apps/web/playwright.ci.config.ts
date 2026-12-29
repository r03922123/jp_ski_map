import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

/**
 * The e2e suite on GitHub's runners (docs/specs/SPEC-e2e-ci.md). A new spec runs here unless it
 * is named below. The API gets the route tiles and no way out: a pull request must not read the
 * resorts' pages, nor turn red when one of them is down.
 */

// They draw the 3D table on the CPU, which takes a machine to itself: a job with one worker
const ON_THE_TABLE = [
  "3d-toggle.spec.ts",
  "loading-and-edges.spec.ts",
  "table-context.spec.ts",
  "table-lines.spec.ts",
  "table-slow.spec.ts",
  "whole-valley.spec.ts",
];
const ON_AN_IPHONE = [
  "four-maps-phone.spec.ts",
  "iphone.spec.ts",
  "live-cams-phone.spec.ts",
  "parchment-phone.spec.ts",
  "share-phone.spec.ts",
  "table-phone.spec.ts",
]; // a check of its own, to say which width is green
const NOT_HERE = [
  "table.spec.ts", // times the camera and the frames: 5 of 16 miss their limits without a GPU
  "map-look.spec.ts", // these three compare with pictures taken on macOS
  "table-look.spec.ts",
  "visual.spec.ts",
  "demo-video.spec.ts", // makes a film, tests nothing
  "share-card.spec.ts", // holds the pictures against the live reports
  "today.spec.ts", // so does the brief: the server reads it, so a test can't bring its own
];

const API_PORT = 8010;
const NOWHERE = "http://127.0.0.1:9";

export default defineConfig({
  ...base,
  forbidOnly: true,
  retries: 1, // a second try that passes is listed as flaky, not hidden
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["github"]],
  projects: [
    {
      name: "flows",
      testIgnore: [...NOT_HERE, ...ON_THE_TABLE, ...ON_AN_IPHONE],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "table",
      testMatch: ON_THE_TABLE,
      timeout: 120_000,
      use: { ...devices["Desktop Chrome"] },
    },
    // the specs bring the iPhone's profile itself; the engine is Chromium's, not Safari's
    {
      name: "iphone",
      testMatch: ON_AN_IPHONE,
      timeout: 120_000,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  use: {
    ...base.use,
    trace: "off",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ],
    },
  },
  webServer: [
    {
      command: `uv run --no-sync --project ../../services/api uvicorn hakuba_api.main:app --port ${API_PORT} --host 127.0.0.1`,
      url: `http://127.0.0.1:${API_PORT}/api/readyz`,
      timeout: 60_000,
      env: {
        VALHALLA_TILES: resolve(
          "../../infra/valhalla/custom_files/hakuba/valhalla_tiles.tar",
        ),
        HTTP_PROXY: NOWHERE,
        HTTPS_PROXY: NOWHERE,
        NO_PROXY: "127.0.0.1,localhost",
      },
    },
    {
      command: "pnpm dev --port 3000 --hostname 127.0.0.1",
      url: "http://127.0.0.1:3000",
      timeout: 120_000,
    },
  ],
});
