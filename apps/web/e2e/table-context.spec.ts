import { test } from "@playwright/test";
import { devOnly } from "./dev-only";
import { survivesTheLoss } from "./lose-context";
import { GPU, tableSeen } from "./table-state";

test.use({
  ...GPU,
  viewport: { width: 1000, height: 640 },
  contextOptions: { reducedMotion: "reduce" },
  storageState: ({ baseURL }, use) =>
    use(tableSeen(new URL(baseURL ?? "").origin, "full")),
});

test("the table comes back whole when the map's graphics were lost", async ({
  page,
}) => {
  devOnly("loses the map's graphics through window.__hakubaMap");
  await survivesTheLoss(page);
});
