import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("4f76672a00215fc37c2417fad03923bec76bc68c");
});
test('report and weather availability',async({request})=>{
 for(const path of ['brief','weather','snow/resorts']){
  const res=await request.get('/api/'+path);
  const body=await res.json();
  console.log(path,res.status(),res.headers()['cache-control'],body.reporting,body.code,body.source,body.resorts?.filter(r=>r.isOpen!=null).length,body.resorts?.filter(r=>r.weatherCode!=null).length,Boolean(body.radar));
  if(!res.ok()){
   expect(res.status()).toBe(502);
   expect(body.code).toBe('UPSTREAM_UNAVAILABLE');
   expect(res.headers()['cache-control']).toContain('no-store');
  }else expect(body.resorts??body).toHaveLength(10);
 }
});
for(const lang of ['en','ja']) test('morning '+lang,async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto('/today');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 const main=page.locator('main');
 if(lang==="ja") await expect(main).toContainText(/[ぁ-んァ-ン一-龯]/,{timeout:25000});
 await expect(main.locator('[data-brief-resort], [role=alert]').first()).toBeVisible({timeout:30000});
 console.log(lang,(await main.innerText()).slice(0,100));
 if(await main.locator('[role=alert]').count()){
 await expect(main.locator('button').first()).toBeVisible();
 await expect(main.locator('[data-brief-resort]')).toHaveCount(0);
 }else await expect(main.locator('[data-brief-resort]')).toHaveCount(10);
});
