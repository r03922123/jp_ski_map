import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("2d19172d727429dbd53f2a360c3dbb9b13716057");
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
test("registry consumers and snow provenance",async({request})=>{
 const get=async(path:string)=>{
 const response=await request.get("/api/"+path);
 console.log(path,response.status(),response.headers()["cache-control"]);
 expect(response.status()).toBe(200);
 return response.json();
 };
 expect((await get("health")).snapshotVersion).toBeNull();
 const rows=await get("snow/resorts");
 expect(rows).toHaveLength(10);
 for(const row of rows){
 expect(row.source && row.asOf).toBeTruthy();
 if(row.reportedDepthCm!=null){
 expect(row.depthSource).toBe("reported");
 expect(row.baseDepthCm).toBeNull();expect(row.summitDepthCm).toBeNull();
 }
 if(row.newSnowCm!=null) expect(row.newSnowSource&&row.newSnowAsOf).toBeTruthy();
 if(row.temperatureC!=null) expect(row.temperatureSource&&row.temperatureAsOf).toBeTruthy();
 }
 console.log("reported depth count",rows.filter(r=>r.reportedDepthCm!=null).length);
 expect((await get("weather")).resorts).toHaveLength(10);
 await get("brief");
 expect((await get("resorts")).length).toBe(10);
 expect((await get("places/suggest?q=Hotel%20Hakuba")).length).toBeGreaterThan(0);
});
