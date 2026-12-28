import { execSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("shots", { recursive: true });
const sh = (c) => execSync(c, { encoding: "utf8" });
const all = Object.entries(JSON.parse(sh("xcrun simctl list devices available -j")).devices)
  .filter(([k]) => /iOS/.test(k)).flatMap(([k, d]) => d.map((x) => ({ ...x, os: k.split("iOS-")[1].replace("-", ".") })));
const phones = all.filter((d) => /^iPhone/.test(d.name)).sort((a, b) => Number.parseFloat(b.os) - Number.parseFloat(a.os));
// the smallest ordinary iPhone there is: 390 to 402 points wide
const phone = phones.find((d) => /^iPhone \d+e$/.test(d.name)) ?? phones.find((d) => /^iPhone \d+$/.test(d.name)) ?? phones[0];
console.log("device:", phone.name, "iOS", phone.os);
sh(`xcrun simctl boot ${phone.udid} || true`); sh("open -a Simulator || true"); sh(`xcrun simctl bootstatus ${phone.udid} -b`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a phone just made indexes and updates for minutes: wait until the machine is quiet
const quiet = async () => {
for (let i = 0, calm = 0; i < 48 && calm < 3; i++) {
  await sleep(10000);
  const load = Number(sh("sysctl -n vm.loadavg").split(" ")[1]);
  calm = load < 4 ? calm + 1 : 0;
  if (i % 3 === 0) console.log("load", load);
}
};
await quiet();
for (let i = 0; i < 6; i++)
  try { sh(`xcrun simctl openurl ${phone.udid} "http://127.0.0.1:3001/parchment?open=1"`); console.log("Safari opened"); break; }
  catch { console.log("Safari not ready"); await sleep(20000); }
await quiet();
spawn("safaridriver", ["-p", "4444"], { stdio: "inherit" });
let host;
for (let i = 0; i < 120 && !host; i++) {
  await sleep(500);
  for (const h of ["127.0.0.1", "[::1]"])
    try { await (await fetch(`http://${h}:4444/status`)).text(); host = h; break; } catch {}
}
console.log("safaridriver at", host);
let base = `http://${host}:4444/session`;
const call = async (method, path, body) => {
  const ask = () => fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const res = await ask().catch(async (e) => { console.log("driver dropped the line, asking again", path); await sleep(3000); return ask(); });
  const { value } = await res.json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
};
let s;
for (let i = 0; i < 5 && !s; i++)
  try { s = await call("POST", "", { capabilities: { alwaysMatch: { browserName: "safari", platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": phone.udid } } }); }
  catch (e) { console.log("no session yet:", String(e).slice(0, 160)); await sleep(20000); }
if (!s) throw new Error("no Safari session");
base += `/${s.sessionId}`;
const js = (script, ...args) => call("POST", "/execute/sync", { script: `return (${script})(...arguments)`, args });
const until = async (what, script, ms = 60000) => {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await js(script); if (last) return last; } catch (e) { last = String(e); } await sleep(300); }
  throw new Error(`never: ${what} (last: ${last}; status: ${await js("() => document.querySelector('[data-trip-status]')?.textContent")})`);
};
const el = async (css) => Object.values(await call("POST", "/element", { using: "css selector", value: css }))[0];
const tap = async (css) => { // a finger, not a script's click
  const id = await el(css);
  await call("POST", "/actions", { actions: [{ type: "pointer", id: "finger", parameters: { pointerType: "touch" }, actions: [
    { type: "pointerMove", duration: 0, x: 0, y: 0, origin: { "element-6066-11e4-a52e-4f735466cecf": id } }, { type: "pointerDown", button: 0 }, { type: "pause", duration: 80 }, { type: "pointerUp", button: 0 }] }] });
  await call("DELETE", "/actions"); // lifts the finger if the driver has not
};
const choose = async (end, id) => call("POST", `/element/${await el(`[data-trip-end='${end}'] option[value='${id}']`)}/click`, {});
const shot = async (n) => {
  writeFileSync(`shots/${n}-page.png`, Buffer.from(await call("GET", "/screenshot"), "base64"));
  sh(`xcrun simctl io ${phone.udid} screenshot shots/${n}.png 2>/dev/null`);
};
const go = (q) => call("POST", "/url", { url: `http://127.0.0.1:3001/parchment${q}` });
let bad = 0;
const step = async (name, f) => {
  try { const v = await f(); console.log("PASS", name, v === undefined ? "" : JSON.stringify(v)); }
  catch (e) { bad++; try { console.log("FAIL", name, String(e.message ?? e)); await shot(`FAIL-${name.replace(/\W+/g, "-")}`); } catch (x) { console.log("no picture", String(x)); } }
};
const inView = `(css) => { const e = document.querySelector(css); if (!e) return false; const b = e.getBoundingClientRect(), v = visualViewport; return b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= v.width && b.bottom <= v.height; }`;
const drawn = "() => document.querySelectorAll('[data-trip-ride]').length === 2";
const card = "() => document.querySelector('[data-ink-card]')?.dataset.inkCard ?? null";
const noCard = "() => !document.querySelector('[data-ink-card]')";
const listen = async () => { await js(`() => { window.__heard = []; for (const t of ["pointerdown", "pointerup", "pointercancel", "touchstart", "touchend", "click"]) document.addEventListener(t, (e) => window.__heard.push([t, Math.round(e.clientX ?? e.changedTouches?.[0].clientX), Math.round(e.clientY ?? e.changedTouches?.[0].clientY), e.target.closest?.("[data-parchment-resort]")?.dataset.parchmentResort ?? e.target.tagName]), true); const b = document.querySelector("[data-parchment-resort='happo-one']").getBoundingClientRect(); window.__heard.push(["label", b.x, b.y, b.width, b.height, scrollY]); }`); };
// a finger the driver lifts somewhere else than it pressed made a drag, not a tap: tap again, and say so
const tapResort = async (css) => {
  for (let i = 0; i < 4; i++) {
    await listen(); await tap(css); await sleep(1000);
    const heard = await js("() => window.__heard");
    const down = heard.find((h) => h[0] === "pointerdown"), up = heard.find((h) => h[0] === "pointerup");
    if (down && up && Math.hypot(down[1] - up[1], down[2] - up[2]) < 5) return;
    console.log("the driver's tap was a drag, once more:", JSON.stringify(heard));
  }
};
const search = () => js("() => location.search");
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); return a; };
// does Safari report a choice made again after the page emptied the box?
await call("POST", "/url", { url: "http://127.0.0.1:3001/parchment" });
await js(`() => { document.body.innerHTML = "<select id=s><option value=''>none<option value=a>a<option value=b>b</select>"; window.__n = []; document.querySelector("#s").addEventListener("change", (e) => window.__n.push(e.target.value)); }`);
const opt = async (v) => call("POST", `/element/${await el(`#s option[value='${v}']`)}/click`, {});
await opt("a"); await js("() => { document.querySelector('#s').value = ''; }"); await opt("a"); await sleep(500);
console.log("same option again after the page emptied the box, heard:", JSON.stringify(await js("() => window.__n")));
await opt("b"); await sleep(500);
console.log("then another option, heard:", JSON.stringify(await js("() => window.__n")));
for (const [lang, wait, stop] of [["en", "Wait 30 min", "Happo"], ["ja", "待ち時間 30分", "八方"]]) {
  await go("?open=1"); await js("(l) => localStorage.setItem('hakuba:locale', l)", lang); await go("?open=1");
  await step(`${lang} page is there`, async () => { await until("ten resorts", "() => document.querySelectorAll('[data-parchment-resort]').length >= 10"); return js("() => [innerWidth, innerHeight, devicePixelRatio, new Date().toString(), navigator.userAgent]"); });
  await step(`${lang} for comparison: a resort tapped with no trip opens its card`, async () => { await tapResort("[data-parchment-resort='happo-one']"); let c; try { c = await until("card", card, 15000); } catch (e) { throw new Error(`${e.message} heard: ${JSON.stringify(await js("() => window.__heard"))}`); } eq(c, "happo-one"); return js("() => window.__heard.map((h) => h[0])"); });
  await go("?open=1"); await until("ten resorts", "() => document.querySelectorAll('[data-parchment-resort]').length >= 10");
  await step(`${lang} choosing From and To`, async () => { await choose("from", "cortina"); await choose("to", "jigatake"); await until("two rides", drawn); return eq(await search(), "?open=1&from=cortina&to=jigatake"); });
  await step(`${lang} the example's times and wait`, async () => {
    eq(await js("() => [...document.querySelectorAll('[data-trip] time')].map(t => t.textContent)"), ["10:10", "10:50", "11:20", "12:28"]);
    const w = await js("() => document.querySelector('[data-trip-wait]').textContent"); if (!w.includes(wait) || !w.includes(stop)) throw new Error(w); return w; });
  await step(`${lang} wait label in view, over no name`, async () => {
    await until("wait label", "() => document.querySelector(\"[data-name='wait']\")"); await sleep(1500);
    if (!(await js(inView, "[data-name='wait']"))) throw new Error("not in view");
    const over = await js("() => { const w = document.querySelector(\"[data-name='wait']\").getBoundingClientRect(); return [...document.querySelectorAll('.pm-label')].filter(l => { const b = l.getBoundingClientRect(); return !(b.right <= w.left + 1 || w.right <= b.left + 1 || b.bottom <= w.top + 1 || w.bottom <= b.top + 1); }).map(l => l.textContent); }");
    eq(over, []); return js("() => { const e = document.querySelector(\"[data-name='wait']\"); return [e.textContent, getComputedStyle(e).fontSize]; }"); });
  await step(`${lang} footprints walk`, async () => {
    await until("footprints", "() => document.querySelector(\"[data-footprints='trip'] animateMotion\")");
    const where = () => js("() => [...document.querySelectorAll(\"[data-footprints='trip'] *\")].filter(e => e.getBBox).slice(0, 12).map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)]; })");
    const a = await where(); await sleep(2500); const b = await where(); if (JSON.stringify(a) === JSON.stringify(b)) throw new Error("they stand still"); return [a[0], b[0]]; });
  await shot(`${lang}-trip`);
  await step(`${lang} nothing off the side`, async () => eq(await js("() => document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth"), 0));
  await step(`${lang} a resort tapped closes the trip`, async () => { await tapResort("[data-parchment-resort='happo-one']"); let c; try { c = await until("card", card, 15000); } catch (e) { throw new Error(`${e.message} heard: ${JSON.stringify(await js("() => window.__heard"))}`); } eq(c, "happo-one"); eq(await js("() => document.querySelectorAll('[data-trip-ride], [data-trip]').length"), 0); await sleep(1200); await shot(`${lang}-card`); return eq(await search(), "?open=1&resort=happo-one"); });
  await step(`${lang} a trip closes the card`, async () => { eq(await js(card), "happo-one"); await js("() => document.querySelector('[data-trip-form]').scrollIntoView()"); await sleep(600); await choose("from", "cortina"); await choose("to", "jigatake"); await until("no card", noCard); await until("two rides", drawn); return eq(await search(), "?open=1&from=cortina&to=jigatake"); });
  await step(`${lang} an address with both shows the trip`, async () => { await go("?open=1&resort=goryu&from=cortina&to=jigatake"); await until("two rides", drawn); await until("wait label", "() => document.querySelector(\"[data-name='wait']\")"); eq(await js(card), null); await sleep(1500); await shot(`${lang}-both`); });
  await step(`${lang} the trip in words`, async () => { await js("() => document.querySelector('[data-trip]').scrollIntoView()"); await sleep(600); await shot(`${lang}-words`); });
}
writeFileSync("shots/device.txt", `${phone.name} iOS ${phone.os}\n`);
await call("DELETE", "").catch(() => {});
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
