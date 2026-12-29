import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("9d1a0743f80be1fc8bedb8c38e3b28ec10363d86");
});
for (const lang of ['en','ja']) for(const change of [false,true]) test(lang+(change?' transfer':' direct'),async({page})=>{
 const ja=lang==='ja';
 await page.clock.setFixedTime(new Date('2027-01-12T07:00:00+09:00'));
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto(change?'/?from=36.77721,137.88832&mode=bus&resort=jigatake':'/?from=36.69711,137.85393&mode=bus');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await page.getByLabel(ja?'出発時刻':'Leave after').first().fill(change?'2027-01-12T08:00':'2027-01-20T08:00');
 if(!change) await page.getByText(/\d\d:\d\d → \d\d:\d\d/).first().click({timeout:20000});
 const leave=page.locator('[data-leave-by]').first();
 await expect(leave).toContainText(ja?'出発の目安':'Leave by',{timeout:20000});
 await expect(leave.locator('time')).toHaveCSS('font-size','36px');
 await leave.scrollIntoViewIfNeeded();
 await expect(leave).toBeInViewport();
 const journey=page.locator('ol[aria-label]').filter({hasText:/🚶/}).first();
 await expect(journey).toContainText(ja?'徒歩':'Walk');
 const words=await journey.innerText();
 const bus=words.match(/(\d{2}):(\d{2})/)!;
 const walk=words.match(ja?/徒歩(\d+)分/:/Walk <?(\d+) min/)!;
 const by=await leave.locator('time').innerText();
 console.log(lang,change,by,words.slice(0,95));
 const minutes=Number(bus[1])*60+Number(bus[2])-Number(walk[1]);
 if(!/1分未満|<1 min/.test(words.split('\n')[0]))expect(by.replace('≈','')).toBe(String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'));
 expect(await leave.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
});
