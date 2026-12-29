import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("01e6dded993346b276a168138923255e43b5f801");
});
for(const fixture of [true,false])
for(const lang of ['en','ja'])test(lang+' model '+fixture,async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 if(fixture) await page.route("**/api/snow/ski-days",route=>route.fulfill({json:[{resortId:"happo-one",days:[],hours:[],profileForecast:{source:"Open-Meteo model estimate",asOf:new Date().toISOString(),hours:[1100,1400,2400,null].map((freezingM,i)=>({at:new Date(Date.now()+i*3600000).toISOString(),freezingM,rainLikely:i===1}))}}]}));
 await page.goto('/?from=36.69711,137.85393&mode=walk');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await expect(page.locator('main[data-map-loaded=true]')).toBeAttached({timeout:30000});
 await page.locator('[data-resort-marker=happo-one]').click();
 const card=page.locator('[data-map-card]').first();
 await card.getByRole('button',{name:lang==='ja'?'詳しく見る':'Full report'}).click();

 const section=card.locator('[data-freezing-profile]');
 await expect(section).toBeVisible({timeout:20000});
 await expect(section).toContainText('Open-Meteo');
 await expect(section.locator('time')).toHaveCount(1);
 const slider=section.locator('input');
 const line=card.locator('[data-freezing-line]');
 const a=await section.innerText();
 console.log('level',lang,fixture,a.replace(/\s+/g," "));
 expect(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 const y=fixture?await line.getAttribute("y1"):null;
 await slider.press('ArrowRight');
 await expect(section).not.toHaveText(a);
 console.log('next',lang,fixture,(await section.innerText()).replace(/\s+/g," "));
 if(fixture){
 await expect(section.locator('[data-rain-likely]')).toBeVisible();
 expect(Number(await line.getAttribute("y1"))).toBeLessThan(Number(y));
 await slider.press("ArrowRight");
 await expect(line).toHaveCount(0);
 await slider.press("ArrowRight");
 await expect(section).toContainText("—");
 }
});
