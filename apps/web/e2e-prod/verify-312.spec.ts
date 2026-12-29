import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("711f31fd697a661a74feb87b3e5925b027efe9e1");
});
for (const [id,url] of [["happo","https://gelandemap.com/v/happo-one?theme=english"],["jigatake","https://gelandemap.com/v/jiigatake"]])test(id,async({page},info)=>{
 test.skip(info.project.name==="phone");
 await page.route("**/*",r=>["document","script","stylesheet","xhr","fetch"].includes(r.request().resourceType())?r.continue():r.abort());
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 console.log('site',id,res?.status(),page.url());
 await page.waitForTimeout(6000);
 const body=(await page.locator("body").innerText()).replace(/\s+/g," ");
 console.log("runs",id,body.match(/.{0,28}(?:[0-9０-９]+\s*(?:\/|of|本|コース|courses|trails|runs|slopes)|[0-9]+月[0-9]+日|open trails|trails open|course status|slope status|open courses|コース状況|滑走可能|滑走可|コースオープン|open slopes|trail status|[○◯×✕]).{0,55}/ig)?.slice(0,12).join(" | "));
 console.log("sample",id,body.slice(0,720));
 console.log("rows",id,(await page.locator("tr").evaluateAll(es=>es.map(e=>[e.innerText,...Array.from(e.querySelectorAll("img")).map(x=>x.alt)].join(" ").replace(/\s+/g," ").slice(0,85)).slice(0,8).join(" | "))));

});
