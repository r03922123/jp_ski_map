import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("711f31fd697a661a74feb87b3e5925b027efe9e1");
});
for (const [id,url] of [["jigatake","https://jiigatake.com/gelande/"],["kashimayari","https://www.kashimayari.net/snow/fields/#map"],["sanosaka","https://sanosaka.jp/"],["goryu","https://www.hakubagoryu.jp/en/ski-en/gelande/slope-conditions/"],["hakuba47","https://hakuba47.co.jp/en/mountain-report"],["happo-one","https://www.happo-one.jp/en/gelande/lift/"],["iwatake","https://iwatake-mountain-resort.com/course_lift/"],["tsugaike","https://www.tsugaike.gr.jp/blog/4017728/"],["norikura","https://www.hakunori.com/en/"],["cortina","https://www.nori-cor.com/"],["noritrails","https://www.hakunori.com/en/trailguide/?id=gelande_map"],["tsugatrails","https://www.tsugaike.gr.jp/snow/slopes/"],["goryureport","https://www.hakubagoryu.jp/en/mountain-report-and-forecast-en/"],["valley","https://www.hakubavalley.com/en/ski_resort_info_en/"]])test(id,async({page},info)=>{
 test.skip(info.project.name==="phone");
 await page.route("**/*",r=>["document","script","stylesheet","xhr","fetch"].includes(r.request().resourceType())?r.continue():r.abort());
 const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
 console.log('site',id,res?.status(),page.url());
 await page.waitForTimeout(1200);
 const body=(await page.locator("body").innerText()).replace(/\s+/g," ");
 console.log("runs",id,body.match(/.{0,28}(?:[0-9０-９]+\s*(?:\/|of|本|コース|courses|trails|runs|slopes)|[0-9]+月[0-9]+日|open trails|trails open|course status|slope status|open courses|コース状況|滑走可能|滑走可|コースオープン|open slopes|trail status|[○◯×✕]).{0,55}/ig)?.slice(0,12).join(" | "));
 console.log("sample",id,body.slice(0,720));
 console.log("rows",id,(await page.locator("tr").evaluateAll(es=>es.map(e=>[e.innerText,...Array.from(e.querySelectorAll("img")).map(x=>x.alt)].join(" ").replace(/\s+/g," ").slice(0,85)).slice(0,8).join(" | "))));

});
