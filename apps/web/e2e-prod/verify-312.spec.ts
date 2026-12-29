import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("9d1a0743f80be1fc8bedb8c38e3b28ec10363d86");
});
test('payment terms',async({page},info)=>{
 test.skip(info.project.name==='phone');
 const response=await page.goto('https://www.hakubavalley.com/en/access_en/shuttlebus_en/#shuttle_pay',{waitUntil:'domcontentloaded',timeout:30000});
 console.log('operator',response?.status(),page.url());
 const s=(await page.locator('body').innerText()).replace(/\s+/g,' ');
 console.log('title',s.slice(0,110));
 for (const m of s.matchAll(/cash|credit card|payment|adult|per ride|pass holders|one-way/ig)) console.log('terms',s.slice(Math.max(0,m.index-100),m.index+150));
 console.log('payment media',await page.locator('img').evaluateAll(imgs=>imgs.map(i=>[i.alt,i.src]).filter(a=>/pay|cash|price|fare/.test(a.join(' ')))));
 expect(response?.ok()).toBeTruthy();
});
