import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("01e6dded993346b276a168138923255e43b5f801");
});
for (const [id,url] of [["cortina","https://www.hgp.co.jp/cortina/ski/"],["norikura","https://www.hakunori.com/en/trailguide/?id=gelande_map"],["valley","https://www.hakubavalley.com/en/ski_resort_info_en/"],["cortinavalley","https://www.hakubavalley.com/en/ski_resort_info_en/hakubacortina_en/"]])test(id,async({page},info)=>{
 test.skip(info.project.name==="phone");
 await page.route("**/*",r=>["document","script","stylesheet","xhr","fetch"].includes(r.request().resourceType())?r.continue():r.abort());
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 console.log('site',id,res?.status(),page.url());
 console.log("links",id,await page.locator("a").evaluateAll((es,id)=>[...new Set(es.map(e=>[e.href,e.innerText.trim().slice(0,35)].join(" ")).filter(s=>id==="cortina"||/cortina|コルチナ|map|マップ/i.test(s)))].join(" | ").slice(0,1600),id));console.log("words",id,(await page.locator('body').innerText()).replace(/\s+/g," ").match(/.{0,40}(?:Cortina|コルチナ|メンテナンス|trail map).{0,90}/ig)?.join(" | ").slice(0,450))
});
