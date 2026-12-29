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
 console.log("feeds",await page.locator("iframe,[data-video-id],[data-src*='youtu'], img[src*='ytimg']").evaluateAll(es=>es.map(e=>[e.getAttribute("src")||e.getAttribute("data-video-id")||e.getAttribute("data-src"),(e.parentElement?.parentElement?.innerText||"").trim().slice(0,65)]).slice(0,10).map(a=>a.join(" ")).join(" | ").replace(/\s+/g,' ')));
 console.log("ids",(await page.content()).match(/(?:embed\/|videoId.{1,5}|youtu.be\/|watch\?v=|vi\/)[\w-]{11}/g)?.join(" "));
});
