import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("158a4bb3068a3bddd1567c8eedcdd246993b97d2");
});
test("seven public tools and labelled resort snow", async ({request}) => {
 const rpc=async (id:number,method:string,params={})=>{
 const res=await request.post("/mcp",{headers:{Accept:"application/json, text/event-stream"},data:{jsonrpc:"2.0",id,method,params}});
 expect(res.status()).toBe(200);
 const body=await res.json();
 expect(body.error).toBeUndefined();
 return body.result;
 };
 expect((await rpc(1,"initialize",{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"smoke",version:"1"}})).serverInfo.name).toBe("hakuba");
 const names=(await rpc(2,"tools/list")).tools.map(t=>t.name).sort();
 console.log("MCP names",names.join(","));
 expect(names).toEqual(["line_stops","next_buses","rank_resorts","route","search_place","snow_conditions","stop_lines"]);
 const snow=await rpc(3,"tools/call",{name:"snow_conditions",arguments:{}});
 expect(snow.isError).not.toBe(true);
 const rows=snow.structuredContent?.result ?? snow.content.map(c=>JSON.parse(c.text)).flat();
 expect(rows).toHaveLength(10);
 for(const row of rows) for(const v of [row.depthCm,row.newSnowCm]){
 expect(v.provenance).toBe("reported");
 if(v.value!=null) expect(v.source&&(v.asOf||v.fetchedAt)).toBeTruthy();
 expect(v).toHaveProperty("stale");
 }
 console.log("snow rows",rows.length);
});
