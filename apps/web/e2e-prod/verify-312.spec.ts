import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("01e6dded993346b276a168138923255e43b5f801");
});
for (const [id,url] of [["north","https://www.nori-cor.com/"],["valley","https://www.hakubavalley.com/en/ski_resort_info_en/#detail_cortina_en"]])test(id,async({page},info)=>{
 test.skip(info.project.name==="phone");
 await page.route("**/*",r=>["document","script","stylesheet","xhr","fetch"].includes(r.request().resourceType())?r.continue():r.abort());
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 console.log('site',id,res?.status(),page.url());
 console.log("maps",id,await page.locator("a,img,iframe").evaluateAll((es,id)=>[...new Set(es.map(e=>[(e.href||e.src||e.dataset.src||"").split('?')[0],(e.alt||e.innerText||"").trim().slice(0,32)].join(" ")).filter(s=>/map|マップ|\.pdf|ゲレンデガイド|コースガイド|ski area|trail/i.test(s)||(id==="cortina"&&/ski\//.test(s))))].join(" | ").replace(/\s+/g," ").slice(0,1100),id));
console.log("titles",id,(await page.locator("h1,h2,h3").allTextContents()).join(" ").replace(/\s+/g," ").slice(0,230)); console.log('last',id,await page.locator('a').evaluateAll(es=>es.filter(e=>/TRAIL MAP|マップ|MAP/.test(e.innerText)).map(e=>e.href).slice(-2)));
});
