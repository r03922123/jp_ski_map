// :3001 is the app on :3000, with the page's clock starting at 09:40 in Hakuba on 29 Dec 2026
// (it runs on from there), so that the timetable's answer is the plan's example.
import http from "node:http";
const SHIM = `<script>(()=>{const D=Date,off=D.parse("2026-12-29T09:40:00+09:00")-D.now();
class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}}
window.Date=F})()</script>`;
http.createServer((q, r) => {
  const headers = { ...q.headers, "accept-encoding": "identity" };
  q.pipe(http.request({ port: 3000, host: "127.0.0.1", method: q.method, path: q.url, headers }, (a) => {
    if (!/text\/html/.test(a.headers["content-type"] ?? "")) { r.writeHead(a.statusCode, a.headers); return void a.pipe(r); }
    let s = ""; a.setEncoding("utf8"); a.on("data", (d) => (s += d));
    a.on("end", () => { const h = { ...a.headers }; delete h["content-length"]; delete h["transfer-encoding"];
      r.writeHead(a.statusCode, h); r.end(s.replace(/<head[^>]*>/, (m) => m + SHIM)); });
  }).on("error", () => r.destroy()));
}).listen(3001, "127.0.0.1");
