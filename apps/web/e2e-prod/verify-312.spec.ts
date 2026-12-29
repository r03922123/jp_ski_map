import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("d9f5189c27a5f83420d4e1f9960f6958993a9aa8");
});
test('real history contract',async({request})=>{
 const response=await request.get('/api/snow/history');
 expect(response.status()).toBe(200);
 const rows=await response.json();
 console.log('historical readings',rows.length);
 expect(rows.length).toBeLessThanOrEqual(50);
 for(const row of rows){expect(row.source).toBe('hakubavalley');expect(row.asOf).toBeTruthy();expect(row.cm).toBeGreaterThanOrEqual(0);}
});
for(const lang of ['en','ja'])test(lang+' strip',async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto('/?from=36.69711,137.85393&mode=walk');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await expect(page.locator('main[data-map-loaded=true]')).toBeAttached({timeout:30000});
 await page.locator('[data-resort-marker=happo-one]').click();
 const card=page.locator('[data-map-card]').first();
 await card.getByRole('button',{name:lang==='ja'?'詳しく見る':'Full report'}).click();
 const strip=card.locator('[data-snow-history]');
 await expect(strip.locator('[data-snow-bar]')).toHaveCount(9);
 await expect(strip.locator('[data-snow-bar=forecast]')).toHaveCount(3);
 for(const key of ['reported','estimate','forecast']){
 await strip.locator('[data-snow-key='+key+']').click();
 await expect(strip.locator('[data-snow-help]')).toBeVisible();
 }
 console.log('strip',lang,(await strip.innerText()).replace(/\s+/g,' '));
 expect(await strip.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
});
