import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("66baab6e2ae98934fb4fdcf9a8558b5aaeb17c9c");
});
test("naive Hakuba time matches JST and UTC",async({request})=>{
 const times=[];
 for(const at of ["2027-01-15T08:00","2027-01-15T08:00+09:00","2027-01-14T23:00Z"]){
 const res=await request.get("/api/bus/journeys",{params:{from:"36.697108,137.8539256",to:"36.68456,137.82773",at}});
 expect(res.status()).toBe(200);
 const rows=(await res.json()).journeys.map(j=>j.rides[0].departs.at);
 console.log("departures",at,rows);
 expect(rows.length).toBeGreaterThan(0);
 expect(rows[0]).toMatch(/^2027-01-15T0[89]:/);
 times.push(rows);
 }
 expect(times[0]).toEqual(times[1]); expect(times[1]).toEqual(times[2]);
});
