import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("158a4bb3068a3bddd1567c8eedcdd246993b97d2");
});
