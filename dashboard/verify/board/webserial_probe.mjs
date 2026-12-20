// dashboard/verify/board/webserial_probe.mjs -- does the installed Chrome offer Web Serial to the dashboard?
// Opens dashboard/index.html from file:// and from http://127.0.0.1 (a tiny local server, as start_dashboard.ps1 would)
// in the installed Chrome, headless and in a visible window, and reads typeof navigator.serial and window.isSecureContext.
// No serial port is opened. Writes webserial_probe_result.txt next to this file.
// Run: node dashboard/verify/board/webserial_probe.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { join, dirname, extname, normalize } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DASH = join(here, "..", "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = createServer((q, s) => {
  const p = normalize(join(DASH, decodeURIComponent(q.url.split("?")[0]) === "/" ? "index.html" : decodeURIComponent(q.url.split("?")[0])));
  if (!p.startsWith(DASH) || !existsSync(p)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { "Content-Type": { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[extname(p)] || "application/octet-stream" });
  s.end(readFileSync(p));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.on("listening", r));
const HTTP = `http://127.0.0.1:${server.address().port}/index.html`;
const FILE = pathToFileURL(join(DASH, "index.html")).href;

async function probe(headless) {
  const prof = mkdtempSync(join(tmpdir(), "wsprobe-")), port = 9300 + Math.floor(Math.random() * 600);
  const args = [`--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--window-size=900,600", "about:blank"];
  if (headless) args.unshift("--headless=new");
  const chrome = spawn(CHROME, args, { stdio: "ignore" });
  let list = null;
  for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
  const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map();
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (e) => (await send("Runtime.evaluate", { expression: e, returnByValue: true })).result?.result?.value;
  await send("Page.enable");
  const out = [];
  for (const [name, url] of [["file://", FILE], ["http://127.0.0.1", HTTP]]) {
    await send("Page.navigate", { url }); await sleep(1500);
    const v = await js(`JSON.stringify({ serial: typeof navigator.serial, secure: window.isSecureContext, ua: navigator.userAgent.match(/Chrome\\/[\\d.]+/)?.[0] })`);
    out.push({ mode: headless ? "headless" : "visible", page: name, ...JSON.parse(v) });
  }
  ws.close(); chrome.kill();
  return out;
}

const rows = [...(await probe(true)), ...(await probe(false))];
server.close();
const lines = ["# webserial_probe_result.txt -- written by dashboard/verify/board/webserial_probe.mjs (installed Chrome, no port opened)",
  ...rows.map((r) => `${r.ua} ${r.mode.padEnd(8)} ${r.page.padEnd(17)} typeof navigator.serial = ${r.serial.padEnd(9)} isSecureContext = ${r.secure}`)];
const fileOk = rows.filter((r) => r.page === "file://").every((r) => r.serial === "object" && r.secure === true);
const httpOk = rows.filter((r) => r.page !== "file://").every((r) => r.serial === "object" && r.secure === true);
lines.push(`file:// offers Web Serial: ${fileOk ? "YES" : "NO"}`, `http://127.0.0.1 offers Web Serial: ${httpOk ? "YES" : "NO"}`);
writeFileSync(join(here, "webserial_probe_result.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
