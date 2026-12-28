import { test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { survivesTheLoss } from "./lose-context";
import { GPU, tableSeen } from "./table-state";

test.use({
  ...GPU,
  // still a desktop's layout, with few pixels to draw on the CPU
  viewport: { width: 800, height: 500 },
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

// a walk still being fetched at the end of a test would fail the run
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test("the table comes back whole when the map's graphics were lost", async ({
  page,
}) => {
  devOnly("loses the map's graphics through window.__hakubaMap");
  await survivesTheLoss(page);
});
