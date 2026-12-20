// dashboard/verify/visual/chrome_visible.mjs -- a VISIBLE Chrome window with the GPU on, at 150% scaling (as on a
// 1920x1200 laptop screen set to 150%, i.e. 1280x800 CSS px; the page area is what the window leaves, e.g. 1280x723).
// Window occlusion is switched off so the page keeps painting when other windows cover it.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname } from "node:path";
export const INDEX = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "index.html")).href;
export async function start({ w = 1280, h = 800, dpr = 1.5, headless = false } = {}) {
  const prof = mkdtempSync(join(tmpdir(), "vis-")), port = 9400 + Math.floor(Math.random() * 500);
  const args = [`--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--no-default-browser-check", "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    `--force-device-scale-factor=${dpr}`, `--window-size=${w},${h + 140}`, "--window-position=0,0", "about:blank"];
  if (headless) args.unshift("--headless=new");
  const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", args, { stdio: "ignore" });
  let list = null;
  for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
  const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener("open", r));
  let id = 0; const pend = new Map(); const problems = [];
  ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) problems.push("console." + m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" ")); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
  await send("Runtime.enable"); await send("Page.enable");
  const shot = async (file) => { const s = await send("Page.captureScreenshot", { format: "png" }); const b = Buffer.from(s.result.data, "base64"); if (file) writeFileSync(file, b); return b; };
  const nav = async (hash, wait = 1200) => { await send("Page.navigate", { url: INDEX + hash }); await sleep(wait); };
  return { send, js, shot, nav, problems, close: () => { ws.close(); chrome.kill(); } };
}
