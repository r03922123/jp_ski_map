import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("19feca5a170d13aea17171269cb8f615cec30e0f");
});
for(const lang of ['en','ja'])test(lang+' directory',async({page})=>{
 await page.addInitScript(l=>localStorage.setItem("hakuba:locale",l),lang);
 let loads=0;
 await page.route('https://www.youtube-nocookie.com/embed/**',route=>{loads++;return route.fulfill({contentType:'text/html',body:'stand-in stream'})});
 await page.goto('/cameras');
 await expect(page.getByRole('heading',{name:lang==='en'?'Cameras':'ライブカメラ',exact:true})).toBeVisible();
 const all=page.locator('[data-camera-resort]');
 await expect(all).toHaveCount(10);
 expect(loads).toBe(0);
 await expect(page.locator('iframe')).toHaveCount(0);
 console.log("feeds",lang,await all.locator("button").count(),await all.locator("a").count());
 await expect(page.locator('main [data-camera-resort=happo-one]')).toContainText('1,391');
 expect(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 const buttons=page.locator('[data-camera-resort=goryu] button');
 await buttons.first().click();
 await expect.poll(()=>loads).toBe(1);
 await buttons.nth(1).click();
 await expect.poll(()=>loads).toBe(2);
 await expect(page.locator('iframe')).toHaveCount(1);
 await buttons.nth(1).click();
 await expect(page.locator('iframe')).toHaveCount(0);
});
