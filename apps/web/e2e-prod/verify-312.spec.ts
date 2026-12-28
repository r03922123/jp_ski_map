import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("754296e0bac0237e933b7b11311e7a23b0dcef22");
});
for (const lang of ["en","ja"]) test(lang+" late evening", async({page})=>{
 await page.clock.setFixedTime(new Date("2027-01-20T23:45:00+09:00"));
 await page.addInitScript(l=>localStorage.setItem("hakuba:locale",l),lang);
 await page.goto("/");
 await expect(page.locator("html")).toHaveAttribute("lang",lang);
 const home=page.locator("[data-right-now-departures]");
 await expect(home).toContainText(/First tomorrow|明日の始発/,{timeout:20000});
 console.log("first", (await home.innerText()).split("\n").pop());
 await page.locator("[data-resort-marker=happo-one]").click({timeout:18000});
 const status=page.locator("[data-resort-status]").first();
 await expect(status).toBeVisible({timeout:15000});
 console.log("badge", await status.innerText());
 await expect(status).not.toHaveText(/^(Open|Partly open|営業中|一部営業)$/);
});
