import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("b745d03dae182a1a77f0bf4f7f92b3c87ae69ed5");
});
// Production observations
for(const lang of ["en","ja"]){
 for(const look of ["flat"]){
 test(lang+" "+look,async({page})=>{
 test.setTimeout(120000);
 await page.addInitScript(({lang,look})=>{localStorage.setItem("hakuba:locale",lang);localStorage.setItem("hakuba:table-look",look)},{lang,look});
 await page.goto("/", {waitUntil:"domcontentloaded"});
 await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:35000});
 await expect(page.locator("[data-resort-marker]")).toHaveCount(10);
 const sample=async(stage:string)=>{
 await page.waitForTimeout(3500);
 console.log(lang,look,stage,await page.evaluate(()=>{
 const labels=Array.from(document.querySelectorAll<HTMLElement>("[data-resort-marker]")).filter(el=>el.checkVisibility({checkOpacity:true,visibilityProperty:true})).map(el=>({id:el.dataset.resortMarker,...el.getBoundingClientRect().toJSON()})).filter(r=>r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight);
 const hits=labels.flatMap((a,i)=>labels.slice(i+1).filter(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1).map(b=>a.id+"+"+b.id));
 if(hits.length || labels.length < 2) throw Error("visible labels: "+labels.length+" overlap: "+hits);
 return JSON.stringify({labels:labels.length,debug:Array.from(document.querySelectorAll<HTMLElement>("[data-resort-marker]")).slice(-2).map(el=>[el.dataset.resortMarker,el.parentElement?.getBoundingClientRect().bottom,el.getBoundingClientRect().bottom,el.style.cssText,el.offsetHeight]),hits,light:document.querySelector("[data-table-light]")?.getAttribute("data-lit")??"absent",mode:document.querySelector("main")?.dataset.tableLook});
 }));
 };
 await sample("start");
 if(look==="flat"){
 for(let i=1;i<3;i++){
 const minus=page.locator(".maplibregl-ctrl-zoom-out");
 if(await minus.isVisible()&&await minus.isEnabled())await minus.click();
 else {await page.mouse.move(page.viewportSize()!.width*0.68,300);await page.mouse.wheel(0,450)}
 await sample("out"+i);
 }
 }else{
 for(const id of ["snow","lifts","snow"]){
 await page.getByRole("button",{name:lang==="ja"?"地図レイヤー":"Map layers"}).click({timeout:12000});
 await page.locator("button[data-projection="+id+"]").click({timeout:10000});
 await expect(page.locator("[data-projection-legend="+id+"]")).toBeVisible();
 await sample(id);
 }
 }
 });
 }
}
for(const lang of ["en","ja"]){
 for(const look of ["full"]){
 test(lang+" "+look,async({page})=>{
 test.setTimeout(150000);
 await page.addInitScript(({lang,look})=>{localStorage.setItem("hakuba:locale",lang);localStorage.setItem("hakuba:table-look",look)},{lang,look});
 page.on("pageerror",e=>console.log(e.message.slice(0,120)));
 await page.goto("/");
 await expect(page.locator("[data-resort-marker]")).toHaveCount(10,{timeout:30000});
 const sample=async(stage:string)=>{
 await page.waitForTimeout(3000);
 console.log(lang,look,stage,await page.evaluate(()=>{
 const labels=Array.from(document.querySelectorAll<HTMLElement>("[data-resort-marker]")).filter(el=>el.checkVisibility({checkOpacity:true})).map(el=>({id:el.dataset.resortMarker,...el.getBoundingClientRect().toJSON()})).filter(r=>r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight);
 const hits=labels.flatMap((a,i)=>labels.slice(i+1).filter(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1).map(b=>a.id+"+"+b.id));
 return JSON.stringify({labels:labels.length,hits,light:document.querySelector("[data-table-light]")?.getAttribute("data-lit")??"absent",mode:document.querySelector("main")?.dataset.tableLook});
 }));
 };
 await sample("start");
 if(look==="flat"){
 for(let i=1;i<3;i++){
 const minus=page.locator(".maplibregl-ctrl-zoom-out");
 if(await minus.isVisible()&&await minus.isEnabled())await minus.click();
 else {await page.mouse.move(page.viewportSize()!.width*0.68,300);await page.mouse.wheel(0,450)}
 await sample("out"+i);
 }
 }else{
 for(const id of ["air","snow"]){
 await page.getByRole("button",{name:lang==="ja"?"地図レイヤー":"Map layers"}).press("Enter",{timeout:35000});
 await page.locator("button[data-projection="+id+"]").press("Enter",{timeout:25000});
 await expect(page.locator("[data-projection-legend="+id+"]")).toBeVisible();
 await sample(id);
 if(id==="snow"){await page.waitForTimeout(15000); await sample("rest");}
 }
 }
 });
 }
}
