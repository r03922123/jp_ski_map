import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("d88cda9e47eefa4a703d2b5626b8b5b29aee4c7c");
});

for (const locale of ["en","ja"]) {
  test(locale+" route error boundary",async ({page})=>{
    const ja=locale==="ja";
    await page.addInitScript(lang => localStorage.setItem("hakuba:locale", lang),ja?"en":"ja");
    await page.goto("/changelog");
    await expect(page.locator("html")).toHaveAttribute("lang",ja?"en":"ja");
    await expect(page.locator("time").first()).toBeVisible();
    // Simulate a formatter failure in this isolated browser only.
    await page.evaluate(()=>{
      Intl.DateTimeFormat=new Proxy(Intl.DateTimeFormat,{
        construct(target,args) {
          if(args[1]?.month==="long") throw new Error("simulated date formatter failure");
          return Reflect.construct(target,args);
        }
      });
    });
    await page.locator("[data-lang-toggle] button[aria-pressed=false]").click();
    await expect(page.getByRole("heading",{name:ja?"問題が発生しました":"Something went wrong"})).toBeVisible();
    await expect(page.getByRole("button",{name:ja?"もう一度":"Try again"})).toBeVisible();
    console.log(await page.locator("main").innerText());
  });
}
