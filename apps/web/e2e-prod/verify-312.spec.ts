import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("01e6dded993346b276a168138923255e43b5f801");
});
for (const [id,url] of [["jigatake","https://jiigatake.com/"],["kashimayari","https://www.kashimayari.net/snow/"],["sanosaka","https://sanosaka.jp/"],["goryu","https://www.hakubaescal.com/winter-en/"],["hakuba47","https://www.hakuba47.co.jp/winter/en/"],["happo-one","https://www.happo-one.jp/en/"],["iwatake","https://iwatake-mountain-resort.com/"],["tsugaike","https://www.tsugaike.gr.jp/"],["norikura","https://www.hakunori.com/en/"],["cortina","https://www.hgp.co.jp/cortina/ski/"]])test(id,async({page},info)=>{
 test.skip(info.project.name==="phone");
 await page.route("**/*",r=>["document","script","stylesheet"].includes(r.request().resourceType())?r.continue():r.abort());
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 console.log('mapsite',id,res?.status(),page.url());
 console.log('trail',id,await page.locator('a').evaluateAll(es=>[...new Set(es.map(e=>e.href+" "+(e.innerText||e.querySelector("img")?.alt||"").trim().replace(/\s+/g," ").slice(0,50)).filter(s=>/trail|map|gelande|course|ゲレンデ|コース|マップ|piste|slope|mountain guide|runs|運行状況|リフト運行|conditions|status|report|滑走/i.test(s)))].join(" | ").slice(0,1550)));
});
