import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("754296e0bac0237e933b7b11311e7a23b0dcef22");
});
for (const lang of ["en","ja"]) test.describe(lang,()=>{
 const ja=lang==="ja";
 test.beforeEach(async({page})=>{
   await page.addInitScript(l=>localStorage.setItem("hakuba:locale",l),lang);
 });
 test("home, hint and hotels",async({page})=>{
   await page.goto("/");
   await expect(page.locator("html")).toHaveAttribute("lang",lang);
   await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:30000});
   const hint=page.locator("input[type=search]:visible").first();
   expect(await hint.evaluate(el=>{const c=document.createElement('canvas').getContext('2d')!; c.fillStyle=getComputedStyle(el,"::placeholder").color;c.fillRect(0,0,1,1);return c.getImageData(0,0,1,1).data[3]})).toBe(255);
   await expect(page.locator("[data-brief-link]").first()).toHaveAttribute("href","/today");
   await page.getByRole("button",{name:ja?"地図レイヤー":"Map layers"}).click();
   const hotels=page.locator("[data-layers-panel]").getByRole("button",{name:ja?"宿泊施設":"Hotels",exact:true});
   await expect(hotels).toHaveAttribute("aria-pressed","true");
   await hotels.click();
   await expect(hotels).toHaveAttribute("aria-pressed","false");
 });
 test("bus rows and payment",async({page})=>{
   await page.goto("/?from=36.69711,137.85393&mode=bus");
   await expect(page.locator("html")).toHaveAttribute("lang",lang);
   await page.getByLabel(ja?"出発時刻":"Leave after").first().fill("2027-01-20T08:00");
   const note=page.locator("[data-fare-note]");
   await expect(note).toContainText(/V1.*V2/);
   await expect(note.locator("a")).toHaveAttribute("href",/#shuttle_pay/);
   await expect(page.locator("[data-board]").first()).toBeVisible({timeout:18000});
   const sections=page.locator("section[aria-label]:has(>h3):has([data-board])");
   expect(await sections.count()).toBeGreaterThan(0);
   for(const section of await sections.all()){
     for(const tag of (ja?["最早着","徒歩少なめ"]:["Earliest","Least walking"])) expect(await section.getByText(tag,{exact:true}).count()).toBeLessThanOrEqual(1);
     expect(await section.getByText("Easiest",{exact:true}).count()).toBe(0);
   }
   expect(await page.locator("[data-board]").first().evaluate(el=>getComputedStyle(el).whiteSpace)).not.toBe("nowrap");
   await page.getByText(/\d\d:\d\d → \d\d:\d\d/).first().click();
   await expect(page.locator("[data-trip-total]").first()).toBeVisible({timeout:18000});
   console.log("trip",await page.locator("[data-trip-total]").first().innerText(),"resorts",await sections.count());
 });
 test("no WebGL",async({page})=>{
   await page.addInitScript(()=>{const orig=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...rest){return kind.startsWith("webgl")?null:Reflect.apply(orig,this,[kind,...rest])}});
   await page.goto("/");
   await expect(page.locator("[data-no-graphics]")).toContainText(ja?"このブラウザでは地図を表示できません。":"This browser can't draw the map.",{timeout:30000});
   await expect(page.locator("input[type=search]:visible").first()).toBeVisible();
 });
 test("parchment line returns to map",async({page})=>{
   await page.goto("/parchment?open=1");
   await expect(page.locator("html")).toHaveAttribute("lang",lang);
   const v2=page.locator("[data-parchment-route=v2]");
   await expect(v2).toHaveCount(1);
   await v2.scrollIntoViewIfNeeded();await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
   await v2.click();await expect(v2).toHaveAttribute("aria-pressed","true");
   const paw=page.locator("[data-footprints=v2] [data-footprint]").first();
   await expect(paw.locator("[data-toe]")).toHaveCount(4);
   await expect(paw.locator("path")).toHaveCount(1);
   await expect.poll(()=>page.locator("[data-footprints=v2] [data-footprint]").evaluateAll(ps=>ps.some(p=>Number(getComputedStyle(p).opacity)>0))).toBe(true);
   await expect.poll(()=>page.locator(".pm-map").evaluate(el=>el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(-1);
 });
});
