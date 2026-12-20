// dashboard/verify/layout/run_layout_check.mjs -- opens every finished page in headless Chrome at six window sizes and
// runs overlap_check.js on each. Writes layout_check_result.txt next to this file. Exit code 1 if anything is found.
// usage: node run_layout_check.mjs [--pages=prefix] [screenshotDir] [onlySize e.g. 1280x800] [dpr]
//   150% scaling on all six sizes (from bash, where "" passes empty arguments): node run_layout_check.mjs "" "" 1.5
//   --pages=hardware checks only the pages whose name starts with "hardware" (for quick runs; the result file is then
//   not written). Every page with a box that scrolls (the waveform viewer, wide tables) is checked as opened and again
//   with every such box scrolled to its start, middle and end.
//   With screenshotDir, a PNG of every page and size is saved there (keep it outside the project).
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = pathToFileURL(join(here, "..", "..", "index.html")).href;
const CHECK = readFileSync(join(here, "overlap_check.js"), "utf8");
const flagPages = (process.argv.find(a => a.startsWith("--pages=")) || "").slice(8);
const [shotDir, onlySize, dprArg] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const DPR = Number(dprArg || 1);
const SIZES = [[1280, 800], [1280, 650], [1366, 768], [1536, 864], [1920, 1080], [390, 844]]
  .filter(([w, h]) => !onlySize || onlySize === `${w}x${h}`);
// every finished page state: [name, hash, wait ms, js to run first]
const PP_SCROLL = `(() => { const f = document.querySelector(".pp .sim-flag").getBoundingClientRect().bottom; scrollTo(0, document.querySelector("#pp-player").getBoundingClientRect().top + scrollY - f - 10); return 1; })()`;
const PAGES = [
  ["welcome", "#/welcome", 6500],
  ["demo-input", "#/demo", 1500],
  ...[0, 1, 2, 3].map(k => [`demo-result-${k}`, `#/demo?ex=${k}&run=1`, 1200]),
  ["demo-result-3-details", "#/demo?ex=3&run=1", 1200, `(() => { const b = document.querySelector("#rv-more"); if (b) b.click(); return !!b; })()`],
  // the hologram, held at moments of the replay (12-bit burst): bits entering, chip open, burst in FI, decoders, the answer
  ...[["0.8", "bits"], ["2.6", "enc"], ["4.2", "fi"], ["5.6", "dec"], ["7.0", "answer"]].map(([t, n]) =>
    [`demo-holo-${n}`, `#/demo?ex=3&ht=${t}`, 1800, `(() => { const w = document.querySelector("#d-holo-wrap"); scrollTo(0, w.getBoundingClientRect().top + scrollY - 140); return 1; })()`]),
  ["hardware", "#/hardware", 1200], ["how", "#/how", 1200],
  // Hardware: the burst table open, each section in view, the waveform viewer at every zoom level with every group open
  ["hardware-table", "#/hardware?sec=burst", 800, `(() => { document.querySelector("#hx-tbl-b").click(); return 1; })()`],
  ...["ver", "res", "board"].map(s => [`hardware-${s}`, `#/hardware?sec=${s}`, 800]),
  ...[1, 2, 4, 8].map(z => [`hardware-wave-zoom${z}`, `#/hardware?sec=wave&case=1&zoom=${z}&open=cw0-3,rcw0-3,DEC0,DEC1,DEC2,DEC3`, 800]),
  ["hardware-wave-case4", "#/hardware?sec=wave&case=4", 800],
  // How it works: every chapter finished, the schematic (finished, hovered), each block's inside view, the burst table open
  ["how-finished", "#/how?fin=1", 1000],
  ["how-hover", "#/how?fin=1", 1000, `(() => { BEHOW.schem().highlight("DEC1"); const h = document.querySelector("#sc-host"); scrollTo(0, h.getBoundingClientRect().top + scrollY - 90); return 1; })()`],
  ["how-check-details", "#/how?fin=1", 1000, `(() => { document.querySelector("#sc-more").click(); return 1; })()`],
  ["how-table", "#/how?ch=6", 1000, `(() => { document.querySelector("#lim-tbl-b").click(); return 1; })()`],
  ...["data_in", "ENC0", "IL", "error_mask", "FI", "DIL", "DEC0", "DEC3", "ORC", "ORU", "data_out", "corrected", "uncorrectable"].map(b => [`how-detail-${b}`, `#/how?blk=${b}`, 1000]),
  ["pipeline", "#/pipeline", 1200],
  // Pipeline: every step of the 4-bit run, step 9 of the other runs, each with the player scrolled into view as when it is used
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => [`pipeline-4-step${k}`, `#/pipeline?run=4&step=${k}`, 500, PP_SCROLL]),
  ...["0", "8", "12", "demo"].map(r => [`pipeline-${r}-step9`, `#/pipeline?run=${r}&step=9`, 500, PP_SCROLL]),
  ["pipeline-12-step8", "#/pipeline?run=12&step=8", 500, PP_SCROLL]
].filter(p => !flagPages || p[0].startsWith(flagPages));
// every box on the page that really scrolls, set to a share f (0 start, 0.5 middle, 1 end) of its scroll range
const SCROLL_BOXES = (f) => `(() => { const out = []; document.querySelectorAll("body *").forEach(e => { const cs = getComputedStyle(e);
  const x = /auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1, y = /auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1;
  if (!x && !y) return; if (x) e.scrollLeft = Math.round((e.scrollWidth - e.clientWidth) * ${f}); if (y) e.scrollTop = Math.round((e.scrollHeight - e.clientHeight) * ${f});
  out.push((e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + String(e.className).split(" ")[0])); }); return JSON.stringify(out); })()`;

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const prof = mkdtempSync(join(tmpdir(), "layoutcheck-"));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--hide-scrollbars",
  "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); let consoleProblems = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") consoleProblems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) consoleProblems.push("console." + m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJS = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable"); await send("Page.enable");
if (shotDir) mkdirSync(shotDir, { recursive: true });

const rows = [], detail = [];
let total = 0;
for (const [w, h] of SIZES) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: DPR, mobile: w < 600 });
  for (const [name, hash, wait, js] of PAGES) {
    consoleProblems = [];
    await send("Page.navigate", { url: "about:blank" }); await sleep(80);
    await send("Page.navigate", { url: INDEX + hash });
    await sleep(wait);
    // the check runs at scroll position 0 (the fixed bar would otherwise "overlap" content scrolled beneath it);
    // a page's js (clicks, or a scroll for the screenshot) runs first, then the page is scrolled back for the check
    if (js) { await evalJS(js); await sleep(700); }
    // wait (up to 4 s) until no one-off animation is still moving: GSAP tweens that do not repeat, and CSS/Web animations
    // with a finite run. Looping decorations (pulses, the hologram's idle glow) are not waited for.
    await evalJS(`new Promise(res => { const t0 = performance.now(); (function poll() {
      const g = window.gsap ? gsap.globalTimeline.getChildren(true, true, false).some(t => t.isActive() && t.repeat() !== -1 && !(t.parent && t.parent.repeat && t.parent.repeat() === -1)) : false;
      const c = document.getAnimations().some(a => a.playState === "running" && a.effect && isFinite(a.effect.getComputedTiming().endTime));
      if ((!g && !c) || performance.now() - t0 > 4000) res(1); else setTimeout(poll, 100); })(); })`);
    const shotY = await evalJS("window.scrollY");
    await evalJS("window.scrollTo(0, 0)"); await sleep(150);
    const r = JSON.parse(await evalJS(CHECK));
    // the same check with every scroll box at its start, middle and end (the page redraws labels on scroll)
    const boxes = JSON.parse(await evalJS(SCROLL_BOXES(0)));
    r.scrolled = [];
    if (boxes.length) {
      for (const [f, where] of [[0, "start"], [0.5, "middle"], [1, "end"]]) {
        await evalJS(SCROLL_BOXES(f)); await sleep(250);
        const q = JSON.parse(await evalJS(CHECK));
        r.items += q.items;
        for (const k of ["overlaps", "cutoff", "hscroll"]) r[k].push(...q[k].map(x => `[${boxes.join(", ")} scrolled to the ${where}] ${x}`));
        r.scrolled.push(where);
      }
    }
    if (shotY) { await evalJS(`window.scrollTo(0, ${shotY})`); await sleep(150); }
    const n = r.overlaps.length + r.cutoff.length + r.hscroll.length + consoleProblems.length;
    total += n;
    rows.push({ boxes: boxes.length, size: `${w}x${h}`, page: name, overlaps: r.overlaps.length, cutoff: r.cutoff.length, hscroll: r.hscroll.length, console: consoleProblems.length, items: r.items });
    for (const s of [...r.overlaps.map(x => "OVERLAP " + x), ...r.cutoff.map(x => "CUT " + x), ...r.hscroll.map(x => "HSCROLL " + x), ...consoleProblems.map(x => "CONSOLE " + x)])
      detail.push(`${w}x${h} ${name}: ${s}`);
    if (shotDir) {
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      writeFileSync(join(shotDir, `${w}x${h}-${name}.png`), Buffer.from(shot.result.data, "base64"));
    }
  }
}
ws.close(); chrome.kill();
try { rmSync(prof, { recursive: true, force: true }); } catch {}

const pages = PAGES.map(p => p[0]);
const sizes = SIZES.map(([w, h]) => `${w}x${h}`);
const pad = (s, n) => String(s).padEnd(n);
let out = `Layout check (dashboard/verify/layout/run_layout_check.mjs), ${new Date().toISOString().slice(0, 10)}, scaling ${Math.round(DPR * 100)}%\n`;
out += "Each cell: overlaps + cut-off items + sideways scroll + console errors (all must be 0). Text lines and controls checked per cell in brackets.\n\n";
out += pad("page", 24) + sizes.map(s => pad(s, 14)).join("") + "\n";
for (const p of pages) {
  out += pad(p, 24) + sizes.map(s => { const r = rows.find(x => x.page === p && x.size === s); return pad(`${r.overlaps + r.cutoff + r.hscroll + r.console} (${r.items})`, 14); }).join("") + "\n";
}
out += `\nTOTAL PROBLEMS: ${total}\n`;
if (detail.length) out += "\n" + detail.join("\n") + "\n";
console.log(out);
out += `\nScroll boxes checked at start, middle and end: ${rows.filter(r => r.boxes).length} page states.\n`;
console.log(`Scroll boxes checked at start, middle and end: ${rows.filter(r => r.boxes).length} page states.`);
// the 100% run writes layout_check_result.txt; any other scaling its own file (150%: layout_check_result_150.txt)
if (!onlySize && !flagPages) writeFileSync(join(here, DPR === 1 ? "layout_check_result.txt" : `layout_check_result_${Math.round(DPR * 100)}.txt`), out);
setTimeout(() => process.exit(total ? 1 : 0), 300);
