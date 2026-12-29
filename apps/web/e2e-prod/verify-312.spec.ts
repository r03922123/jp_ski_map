import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("3107c330f4f913ba02d62d260f37cafa389cd787");
});
for(const lang of ['en','ja'])for(const change of [true,false])test(lang+(change?' change':' direct'),async({page})=>{
 const ja=lang==='ja';
 await page.clock.setFixedTime(new Date('2027-01-12T07:00:00+09:00'));
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.goto(change?'/?from=36.77721,137.88832&mode=bus&resort=jigatake':'/?from=36.69711,137.85393&mode=bus');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await page.getByLabel(ja?'出発時刻':'Leave after').first().fill('2027-01-12T08:00');
 const section=change?page.getByRole('region',{name:ja?'乗り換えあり':'With a change of bus'}):page.locator('main');
 const prices=section.locator('[data-bus-fare]');
 const paid=prices.filter({hasText:ja?'大人 ¥1,000':'Adult ¥1,000'});
 await expect(paid.first()).toBeVisible({timeout:20000});
 await expect(paid.first()).toContainText(ja?'リフト券':'pass');
 if(change){
 await expect(paid).toHaveCount(2);
 await expect(section).toContainText(ja?'1時間以内':'within one hour');
 await expect(section).not.toContainText('¥2,000');
 }else{
 await expect(prices.filter({hasText:ja?'無料シャトル':'Free shuttle'}).first()).toBeVisible({timeout:10000});
 }
 console.log(lang,change,await prices.count(),await paid.first().innerText());
 await expect(page.locator('[data-fare-note]')).toContainText(ja?'現金不可':'No cash');
 expect(await prices.evaluateAll(rows=>rows.every(el=>el.scrollWidth<=el.clientWidth+1))).toBeTruthy();
});
