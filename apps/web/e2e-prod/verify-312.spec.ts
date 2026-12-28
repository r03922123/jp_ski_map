import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("6bcf1970dc2ce02240d6236d273c766984373eff");
});
test('live place lookup and coordinate link',async({request})=>{
 const s=await request.get('/api/places/suggest',{params:{q:'Hakuba Happo-One'}});
 expect(s.ok()).toBeTruthy();
 const place=(await s.json()).find(r=>r.kind==='resort'&&r.name.includes('Happo'));
 expect(place).toBeTruthy();
 const r=await request.get('/api/places/resolve',{params:{id:place.id}});
 expect((await r.json()).id).toBe(place.id);
 const u=await request.get('/api/places/suggest',{params:{q:'https://www.google.com/maps/place/Hakuba/@36.7016,137.8467,16z'}});
 expect((await u.json())[0].source).toBe('gmaps-link');
});
for(const lang of ['en','ja']) test(lang+' no results vs failure',async({page})=>{
 await page.addInitScript(l=>localStorage.setItem('hakuba:locale',l),lang);
 await page.route('**/api/places/suggest**',async route=>{
 const q=new URL(route.request().url()).searchParams.get('q');
 if(q==='Zyxgrok Diner') return route.fulfill({status:502,json:{error:'upstream_unavailable',code:'UPSTREAM_UNAVAILABLE',source:'photon'}});
 return route.continue();
 });
 await page.goto('/');
 await expect(page.locator('html')).toHaveAttribute('lang',lang);
 await expect(page.locator("main[data-map-loaded=true]")).toBeAttached({timeout:30000});
 const input=page.locator('input[type=search]:visible').first();
 await input.fill('Zyxgrok Diner');
 const alert=page.getByRole('alert').filter({hasText:lang==='ja'?'現在検索できません':'Search is unavailable'});
 await expect(alert).toBeVisible();
 await input.fill(lang==='ja'?'八方':'Happo');
 await expect(alert).toBeHidden();
 await expect(page.getByRole('option').first()).toBeVisible({timeout:15000});
});
