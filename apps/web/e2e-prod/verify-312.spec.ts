import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("d9f5189c27a5f83420d4e1f9960f6958993a9aa8");
});
for(const url of ["https://jiigatake.com/","https://www.happo-one.jp/gelande/livecamera/","https://www.kashimayari.net/snow/fields/","https://www.hakubagoryu.jp/en/live-camera/","https://www.tsugaike.gr.jp/livecamera"])test(url,async({page},info)=>{
 test.skip(info.project.name==='phone');
 const r=await page.goto(url,{waitUntil:"domcontentloaded",timeout:18000});
 console.log("pub",page.url(),r?.status());
 const body=(await page.locator('body').innerText()).replace(/\s+/g," ");
 console.log("camtext",body.match(/.{0,40}(?:標高|\d\s*[ｍm]\b|カメラ|camera|[東西南北]向).{0,50}/gi)?.join(" | ").slice(0,1200));
 console.log("camlinks",await page.locator('a,iframe').evaluateAll(es=>es.map(e=>e.getAttribute('href')||e.getAttribute('src')).filter(u=>/cam|youtu|live/.test(u||'')).join(" ").slice(0,600)));
});
