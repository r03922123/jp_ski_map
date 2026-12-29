import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("711f31fd697a661a74feb87b3e5925b027efe9e1");
});
for(const lang of ['en','ja']){
test(lang+' saved and map',async({page})=>{
 await page.addInitScript(l=>{
 localStorage.setItem('hakuba:locale',l);
 localStorage.setItem('hakuba:saved',JSON.stringify({version:1,lists:[],places:[{kind:'resort',id:'jigatake',name:'Jigatake',coord:{lat:36.55807,lng:137.80286},lists:['starred'],savedAt:new Date().toISOString()}]}))
 },lang);
 await page.goto('/');
 await expect(page.locator('[data-snow-row]').first()).toHaveAttribute('data-snow-row','jigatake',{timeout:30000});
 await expect(page.locator('[data-starred-resort]').first()).toBeAttached();
 await page.goto('/?from=36.69711,137.85393&mode=walk');
 await expect(page.locator('main[data-map-loaded=true]')).toBeAttached({timeout:30000});
 await page.locator('[data-resort-marker=happo-one]').click();
 const card=page.locator('[data-map-card]').first();
 await card.getByRole('button',{name:lang==='ja'?'詳しく見る':'Full report'}).click();
 const link=card.locator('[data-trail-map]');
 await link.scrollIntoViewIfNeeded();
 await expect(link).toBeVisible();
 await expect(link).toHaveAttribute('href',/happo-one.jp.*gelande/);
 console.log('official',lang,await link.innerText());
});
test(lang+' terrain',async({page,context})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto('/?from=36.69711,137.85393&mode=walk');
 await expect(page.locator('main[data-map-loaded=true]')).toBeAttached({timeout:30000});
 const w=page.viewportSize()!.width;
 const cdp=await context.newCDPSession(page);
 const details=page.locator('[data-pin-details]').first();
 for(const [dx,y] of [[40,300],[-55,360],[60,400],[15,260],[-10,340]]){
 const x=Math.round(w<500?w/2:w*0.65)+dx;
 if(!await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.classList.contains('maplibregl-canvas'),[x,y]))continue;
 if(w<500){
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
 await page.waitForTimeout(800);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }else await page.mouse.click(x,y);
 if(await details.waitFor({state:'visible',timeout:2200}).then(()=>true,()=>false))break;
 }
 await expect(details).toBeVisible();
 await expect(details).toContainText(/≈ \d+ m/);
 await expect(details).toContainText(lang==='ja'?'出発地':'from start');
 console.log('pin',lang,(await details.innerText()).replace(/\s+/g,' '));
});
}
