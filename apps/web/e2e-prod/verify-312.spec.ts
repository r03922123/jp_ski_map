import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("526cf0ed79b7dffcf97360d803ad1d14b50c732d");
});
for(const lang of ['en','ja']){
test(lang+' valley',async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto('/?from=36.69711,137.85393&mode=walk');
 await expect(page.locator('main[data-map-loaded=true]')).toBeAttached({timeout:30000});
 await expect(page.locator('[data-resort-marker]')).toHaveCount(10);
 await page.waitForTimeout(900);
 for(let i=0;i<7;i++){await page.locator('.maplibregl-ctrl-zoom-out').evaluate((el:HTMLElement)=>el.click());await page.waitForTimeout(450);}
 const valley=page.locator('[data-valley-marker]');
 await expect(valley).toBeVisible();
 await expect(page.locator('[data-resort-marker]')).toHaveCount(0);
 console.log('valley',lang,await valley.innerText(),await valley.boundingBox());
 await valley.click({timeout:5000});
 await expect(page.locator('[data-resort-marker]')).toHaveCount(10);
 await expect(valley).toHaveCount(0);
});
test(lang+' area',async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto('/parchment?open=1&resort=kashimayari');
 const sheet=page.locator('section.pm-sheet[data-level]');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await expect(sheet).toHaveAttribute('data-settled','true');
 await expect(sheet).toHaveAttribute("data-level","resort"); await page.locator('[data-go-level=area]').click();
 await expect(sheet).toHaveAttribute('data-level','area');
 await expect(sheet).toHaveAttribute('data-settled','true');
 await page.evaluate(()=>document.fonts.ready);
 const check=async()=>sheet.evaluate(el=>{
 const frame=el.getBoundingClientRect();
 return Array.from(el.querySelectorAll<HTMLElement>('[data-parchment-resort]')).filter(b=>getComputedStyle(b).visibility!=="hidden").map(b=>[b.dataset.parchmentResort,Math.round(b.getBoundingClientRect().left-frame.left),Math.round(frame.right-b.getBoundingClientRect().right)]);
 });
 let boxes=await check();
 console.log('bounds',lang,JSON.stringify(boxes));
 expect(boxes.some(([s])=>s==="kashimayari")).toBeTruthy();expect(boxes.length).toBeGreaterThan(0);
 expect(boxes.every(([,l,r])=>Number(l)>=5&&Number(r)>=5)).toBeTruthy();
 const margins=[];
 for(let i=0;i<6;i++){
   await sheet.press('ArrowRight');
   await page.waitForTimeout(350);
   await expect(sheet).toHaveAttribute('data-settled','true');
   const current=await check();
   expect(current.every(([,l,r])=>Number(l)>=5&&Number(r)>=5)).toBeTruthy();
   const k=current.find(([id])=>id==="kashimayari");
   if(!k)break;
   margins.push(k[1]);
 }
 console.log("pan",lang,JSON.stringify(margins));
 expect(margins.length).toBeGreaterThan(0);
});
}
