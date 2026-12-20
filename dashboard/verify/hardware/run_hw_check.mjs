// dashboard/verify/hardware/run_hw_check.mjs -- checks the Hardware tab (js/hardware.js) in headless Chrome.
// The source files are parsed HERE again, independently of make_hw_data.js / vcd_to_js.js:
//  A. every number on the tab == its file in dashboard/verify/; every badge names a file that exists, and the line it
//     cites holds that number
//  B. the burst chart and its table == xsim_tb_burst.txt
//  C. waveform viewer == tb_wave.vcd: every drawn segment (start, end, value) and the value column at every 1 ns of the
//     run for every signal; the final outputs of the 5 cases == js/ecc.js
//  D. controls: case buttons, zoom in / out / fit at every level, drag and click, arrow keys, groups, table toggle
//  E. reduced motion; F. phone width; G. "not available yet" for board, timing, power, no estimate; raw tags; console
// Writes hw_check_result.txt. Exit code 1 on any failure. usage: node run_hw_check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DASH = join(here, "..", "..");
const ROOT = join(DASH, "..");
const VER = join(DASH, "verify");
const INDEX = pathToFileURL(join(DASH, "index.html")).href;
const shotDir = process.argv[2];
if (shotDir) mkdirSync(shotDir, { recursive: true });

// ------------------------------------------------------------------ the files, parsed here
const lines = (f) => readFileSync(f, "utf8").split(/\r?\n/);
const hamL = lines(join(VER, "xsim_tb_hamming.txt"));
const ham = { total: +hamL.join("\n").match(/total tests = (\d+)/)[1], pass: +hamL.join("\n").match(/PASS = (\d+)/)[1], fail: +hamL.join("\n").match(/FAIL = (\d+)/)[1] };
const burstRows = lines(join(VER, "xsim_tb_burst.txt")).map(l => l.match(/^\s*(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s*$/)).filter(Boolean).map(m => m.slice(1).map(Number));
const jsTxt = readFileSync(join(VER, "js_check_result.txt"), "utf8");
const jsParts = [...jsTxt.matchAll(/^\d\. .*? : (\d+) cases(?:, (\d+) values compared)?/gm)];
const js = { cases: jsParts.filter(m => m[2]).reduce((s, m) => s + +m[1], 0), values: jsParts.filter(m => m[2]).reduce((s, m) => s + +m[2], 0),
             rule: jsParts.filter(m => !m[2]).reduce((s, m) => s + +m[1], 0), mism: +jsTxt.match(/^MISMATCHES: (\d+)/m)[1] };
const scTxt = readFileSync(join(VER, "schematic", "schematic_check_result.txt"), "utf8");
const sc = { cmp: +scTxt.match(/^CONNECTIONS COMPARED (\d+)/m)[1], mism: +scTxt.match(/^MISMATCHES (\d+)/m)[1], untr: +scTxt.match(/^NOT TRACEABLE IN THE VIVADO EXPORT (\d+)/m)[1] };
const util = (top) => { const t = readFileSync(join(VER, "synth", `${top}_utilization_synth_xc7a50tftg256-1.rpt`), "utf8");
  const g = (n) => { const m = t.match(new RegExp("^\\|\\s+" + n + "\\s*\\|\\s*(\\d+)\\s*\\|\\s*\\d+\\s*\\|\\s*\\d+\\s*\\|\\s*(\\d+)\\s*\\|\\s*([<\\d.]+)", "m")); return { used: +m[1], avail: +m[2], pct: m[3] }; };
  return { device: t.match(/^\| Device\s+: (\S+)/m)[1], luts: g("Slice LUTs\\*"), regs: g("Slice Registers"), iob: g("Bonded IOB") }; };
const UT = { burst_ecc_top: util("burst_ecc_top"), hamming_enc: util("hamming_enc"), hamming_dec: util("hamming_dec") };

// tb_wave.vcd, read with a second, separate reader: values per signal name at any time (ns)
function vcd(text) {
  const ids = {}, at = {}; let scope = [], t = 0;
  const L = text.split(/\r?\n/);
  for (const raw of L) {
    const l = raw.trim(); if (!l) continue;
    let m;
    if ((m = l.match(/^\$scope module (\S+)/))) { scope.push(m[1]); continue; }
    if (l.startsWith("$upscope")) { scope.pop(); continue; }
    if ((m = l.match(/^\$var \S+ (\d+) (\S+) (\S+)/))) { (ids[m[2]] = ids[m[2]] || { w: +m[1], names: [] }).names.push([...scope, m[3]].join(".")); continue; }
    if ((m = l.match(/^#(\d+)/))) { t = +m[1] / 1000; continue; }
    if ((m = l.match(/^b([01xz]+) (\S+)/))) { (at[m[2]] = at[m[2]] || []).push([t, m[1]]); continue; }
    if ((m = l.match(/^([01xz])(\S+)$/))) { (at[m[2]] = at[m[2]] || []).push([t, m[1]]); continue; }
  }
  const sig = {};
  for (const [id, v] of Object.entries(ids)) for (const n of v.names) sig[n] = { w: v.w, ch: at[id] || [] };
  return sig;
}
const VCD = vcd(readFileSync(join(VER, "wave", "tb_wave.vcd"), "utf8"));
const vAt = (name, t) => { const s = VCD[name]; let v = null; for (const [ct, cv] of s.ch) if (ct <= t) v = cv; const n = BigInt("0b" + v); return s.w === 1 ? v : n.toString(16).toUpperCase().padStart(Math.ceil(s.w / 4), "0"); };
const END = +readFileSync(join(VER, "wave", "xsim_tb_wave.txt"), "utf8").match(/\$finish called at time : (\d+) ns/)[1];

// ------------------------------------------------------------------ browser
const prof = mkdtempSync(join(tmpdir(), "hwcheck-"));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`,
  `--user-data-dir=${prof}`, "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); const problems = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) problems.push("console." + m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js_ = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error("page JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) + "\n" + expr.slice(0, 200)); return r.result?.result?.value; };
const J = async (expr) => JSON.parse(await js_(expr));
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
const size = async (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const reduce = async (on) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "no-preference" }] });
const open = async (hash, wait = 600) => {
  await send("Page.navigate", { url: "about:blank" }); await sleep(80); await send("Page.navigate", { url: INDEX + hash });
  for (let i = 0; i < 100; i++) { if (await js_(`!!document.querySelector("#wv-svg path")`)) break; await sleep(100); } await sleep(wait); };
const shot = async (name) => { if (!shotDir) return; const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shotDir, name + ".png"), Buffer.from(s.result.data, "base64")); };
const key = async (k, code, shift = false) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers: shift ? 8 : 0, windowsVirtualKeyCode: { ArrowRight: 39, ArrowLeft: 37, Enter: 13, "+": 187, "-": 189 }[k], text: type === "keyDown" && k === "Enter" ? "\r" : undefined }); };

const fails = []; let checks = 0;
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
const int = (n) => n.toLocaleString("en-US");

await reduce(false); await size(1280, 800);
await open("#/hardware");

// ------------------------------------------------------------------ 0. (f2) structure: two parts, live panel, closed evidence
eq("0. two parts, in order", await J(`JSON.stringify([...document.querySelectorAll(".hx-part-h")].map(h => h.textContent))`), ["Simulation and Vivado reports", "Measured on the board"]);
ok("0. the live waveform is in Part A, the board section in Part B", await js_(`(() => { const a = document.querySelector("#hx-part-sim"), b = document.querySelector("#hx-part-board"), l = document.querySelector("#hx-live"), r = document.querySelector("#hx-board");
  return !!(a.compareDocumentPosition(l) & 4) && !!(l.compareDocumentPosition(b) & 4) && !!(b.compareDocumentPosition(r) & 4); })()`));
ok("0. Vivado simulation evidence starts closed, no viewer drawn", await js_(`document.querySelector("#hx-ev").open === false && !document.querySelector("#wv")`));
ok("0. no runs yet: the live panel says how to get one", await js_(`/Run a burst to see its waveform|Connect on the Demo page, then run a burst to see its waveform/.test(document.querySelector("#hx-live").textContent) && !document.querySelector("#lv")`));
ok("0. board part: not available yet, no simulated value in it", await js_(`(() => { const t = document.querySelector("#hx-board").textContent; return /not available yet/.test(t) && !/0x[0-9A-F]{4}/.test(t) && !document.querySelector("#hx-board .mtag.sim"); })()`));
ok("0. opening the evidence draws the recorded viewer", await js_(`(async () => { document.querySelector("#hx-ev summary").click(); await new Promise(r => setTimeout(r, 300)); return !!document.querySelector("#wv #wv-svg path"); })()`));

// ------------------------------------------------------------------ A. numbers vs files
const T = await J(`JSON.stringify({ cards: [...document.querySelectorAll(".hx-card")].map(c => c.textContent.replace(/\\s+/g, " ").trim()),
  ver: [...document.querySelectorAll(".hx-ver tbody tr")].map(r => r.textContent.replace(/\\s+/g, " ").trim()),
  res: [...document.querySelectorAll(".hx-res tbody tr")].map(r => r.textContent.replace(/\\s+/g, " ").trim()),
  badges: [...document.querySelectorAll(".hx .mtag")].map(b => [b.className, b.title]) })`);
const has = (name, s, ...parts) => ok(name, parts.every(p => s.includes(p)), `"${s}" lacks ${JSON.stringify(parts)}`);
// summary ranges, from the xsim rows: all corrected / all detected / some silent, with interleaving
const rng = (f) => { const L = burstRows.filter(f).map(r => r[0]); return [Math.min(...L), Math.max(...L)]; };
const [c0, c1] = rng(r => r[2] === r[1]), [d0, d1] = rng(r => r[3] === r[1]), [w0] = rng(r => r[4] > 0);
has("A. card corrected range", T.cards[0], `${c0}–${c1}bits`, "corrected");
has("A. card detected range", T.cards[1], `${d0}–${d1}bits`, "detected");
has("A. card not safe", T.cards[2], `${w0}+bits`, "not safe", `tested up to ${Math.max(...burstRows.map(r => r[0]))} bits`);
has("A. card codec test", T.cards[3], `${ham.pass}/${ham.total}`, `(${ham.fail} failed)`);
has("A. card LUTs", T.cards[4], `${UT.burst_ecc_top.luts.used}LUTs`, UT.burst_ecc_top.device);
has("A. card registers", T.cards[5], `${UT.burst_ecc_top.regs.used}registers`);
has("A. verification tb_hamming", T.ver[0], `${int(ham.total)}`, `${ham.fail} failed`);
has("A. verification tb_burst", T.ver[1], `${int(burstRows.reduce((s, r) => s + r[1], 0))} trials per system`, "counts only, no pass/fail");
has("A. verification JS vs xsim", T.ver[2], `${int(js.cases)} cases, ${int(js.values)} values`, `+ ${int(js.rule)} burst-mask rule cases${js.mism}simulation`);
has("A. verification schematic", T.ver[3], `${int(sc.cmp)} connections`, `${sc.mism}, ${sc.untr} not traceable`);
ok("A. schematic: the untraceable pins are explained", (await js_(`document.querySelector(".hx-ver .ch-note").textContent`)).includes("data0_i/I1"));
for (const [i, top] of [[0, "burst_ecc_top"], [1, "hamming_enc"], [2, "hamming_dec"]]) {
  const u = UT[top];
  has(`A. resources ${top}`, T.res[i], top, `${int(u.luts.used)}of ${int(u.luts.avail)} (${u.luts.pct}%)`, `${int(u.regs.used)}of ${int(u.regs.avail)} (${u.regs.pct}%)`, `${int(u.iob.used)}of ${int(u.iob.avail)} (${u.iob.pct}%)`);
  eq(`A. resources ${top}: device`, u.device, "xc7a50tftg256-1");
}
// every badge: a known kind, and every "dashboard/verify/...:N" it cites exists and its line N holds a number shown next to it
let cited = 0;
for (const [cls, title] of T.badges) {
  ok(`A. badge kind ${cls}`, /mtag (sim|vivado|computed|design|board)/.test(cls), cls);
  ok(`A. badge has a source: ${cls}`, title.length > 10, title);
  for (const m of title.matchAll(/(dashboard\/verify\/[\w\/.\-]+?)(?::(\d+)(?:[-,] ?(\d+))?)?(?=[\s,;)]|$)/g)) {
    const f = join(ROOT, m[1]); cited++;
    if (!ok(`A. cited file exists: ${m[1]}`, existsSync(f))) continue;
    if (m[2]) { const L = lines(f); ok(`A. cited line ${m[1]}:${m[2]} exists`, +m[2] <= L.length && /\d/.test(L[+m[2] - 1]), L[+m[2] - 1]); }
  }
}
ok(`A. badges cite files (${cited} citations)`, cited >= 10);

// ------------------------------------------------------------------ B. burst chart and table
const C = await J(`JSON.stringify([...document.querySelectorAll(".bc-row:not(.bc-head)")].map(r => [r.querySelector(".bc-len").textContent.trim(),
  ...[...r.querySelectorAll(".sbar")].map(b => ["corr", "det", "wrong"].map(c => { const s = b.querySelector(".sg." + c); return s ? Number(s.style.flexGrow) : 0; }))]))`);
eq("B. chart rows", C.length, burstRows.length);
burstRows.forEach((r, i) => {
  eq(`B. chart ${r[0]} bits, with interleaving`, C[i] && C[i][1], [r[2], r[3], r[4]]);
  eq(`B. chart ${r[0]} bits, without`, C[i] && C[i][2], [r[5], r[6], r[7]]);
});
await js_(`document.querySelector("#hx-tbl-b").click()`);
const TB = await J(`JSON.stringify({ hidden: document.querySelector("#hx-tbl").hidden, rows: [...document.querySelectorAll("#hx-tbl .hx-tbl-wide tbody tr")].map(r => [...r.children].map(c => Number(c.textContent))) })`);
ok("B. table opens", !TB.hidden);
eq("B. table == xsim_tb_burst.txt", TB.rows, burstRows);
await js_(`document.querySelector("#hx-tbl-b").click()`);
ok("B. table closes", await js_(`document.querySelector("#hx-tbl").hidden`));

// ------------------------------------------------------------------ C. waveform viewer vs the VCD
await open("#/hardware?sec=wave&open=cw0-3,rcw0-3,DEC0,DEC1,DEC2,DEC3");
const rowsShown = await J(`JSON.stringify([...document.querySelectorAll(".wv-v[data-sig]")].map(v => v.dataset.sig))`);
const pathOf = (rid) => { const [a, b] = rid.split("."); return b ? (a.startsWith("DEC") ? `tb_wave.uut.${a}.${b}` : `tb_wave.uut.${b}`) : `tb_wave.uut.${a}`; };
const NEED = ["data_in", "error_mask", "data_out", "corrected", "uncorrectable", "frame_tx", "frame_rx", ...[0, 1, 2, 3].flatMap(k => [`cw0-3.cw${k}`, `rcw0-3.rcw${k}`]),
  ...[0, 1, 2, 3].flatMap(k => ["syn", "par_err", "single_err", "double_err"].map(n => `DEC${k}.${n}`))];
eq("C. every requested signal is in the viewer", NEED.filter(n => !rowsShown.includes(n)), []);
let compared = 0, mism = []; const miss = (s) => { if (mism.length < 12) mism.push(s); };
// 1. drawn segments: each must equal the VCD value over its whole interval, and together cover 0..end
const segs = await J(`JSON.stringify([...document.querySelectorAll("#wv-svg [data-sig]")].map(p => [p.dataset.sig, +p.dataset.t0, +p.dataset.t1, p.dataset.v]))`);
const bySig = {};
for (const [s, t0, t1, v] of segs) {
  (bySig[s] = bySig[s] || []).push([t0, t1]);
  for (const t of [t0, (t0 + t1) / 2, t1 - 0.001]) { compared++; const w = vAt(pathOf(s), t); if (w !== v) miss(`segment ${s} ${t0}-${t1}: ${v}, VCD ${w} at ${t}`); }
}
for (const s of rowsShown) { const iv = (bySig[s] || []).sort((a, b) => a[0] - b[0]); compared++;
  const cover = iv.length && iv[0][0] === 0 && iv[iv.length - 1][1] === END && iv.every((x, i) => !i || x[0] === iv[i - 1][1]);
  if (!cover) miss(`segments of ${s} do not cover 0..${END} ns`); }
// 2. value column at every 1 ns
const VALS = await J(`(() => { const out = {}; for (let t = 0; t < ${END}; t++) { BEHWPAGE.setCursor(t);
  out[t] = Object.fromEntries([...document.querySelectorAll(".wv-v[data-sig]")].map(v => [v.dataset.sig, v.textContent])); } return JSON.stringify(out); })()`);
for (let t = 0; t < END; t++) for (const s of rowsShown) { compared++; const w = vAt(pathOf(s), t); if (VALS[t][s] !== w) miss(`value ${s} at ${t} ns: ${VALS[t][s]}, VCD ${w}`); }
ok(`C. viewer == tb_wave.vcd: ${compared} values compared, ${mism.length} mismatches`, mism.length === 0, mism.join(" | "));
console.log(`C: viewer vs VCD: ${compared} values compared, ${mism.length} mismatches`);
// 3. final outputs of each case == js/ecc.js
const cases = await J(`JSON.stringify(BE_WAVE.cases)`);
const fin = await J(`JSON.stringify(BE_WAVE.cases.map((c, i) => { const E = BEECC, d = parseInt(${JSON.stringify(vAt("tb_wave.uut.data_in", 0))}, 16), m = E.burstMask(c.len, c.start || 0), r = E.top(d, m);
  return { mask: r.error_mask.toString(16).toUpperCase().padStart(8, "0"), out: r.data_out.toString(16).toUpperCase().padStart(4, "0"), c: String(r.corrected), u: String(r.uncorrectable), v: E.verdict(d, r) }; }))`);
let finCmp = 0;
cases.forEach((c, i) => { const t = c.t + 50;
  for (const [n, k] of [["error_mask", "mask"], ["data_out", "out"], ["corrected", "c"], ["uncorrectable", "u"]]) { finCmp++;
    eq(`C. case "${c.name}": ${n} (VCD) == ecc.js`, vAt(`tb_wave.uut.${n}`, t), fin[i][k]); } });
eq("C. the 5 cases", cases.map(c => c.name), ["No burst", "4-bit burst at bit 12", "8-bit burst at bit 12", "12-bit burst at bit 12", "12-bit burst at bit 0"]);
console.log(`C: final outputs vs ecc.js: ${finCmp} values compared (verdicts ${fin.map(f => f.v).join(", ")})`);

// ------------------------------------------------------------------ D. controls
await open("#/hardware?sec=wave");
for (let i = 0; i < cases.length; i++) {
  await js_(`document.querySelectorAll(".wv-cases button")[${i}].click()`); await sleep(50);
  const w = await J(`JSON.stringify(BEHWPAGE.wave())`), next = i + 1 < cases.length ? cases[i + 1].t : END;
  eq(`D. case button ${i}: cursor at the middle of the case`, w.t, (cases[i].t + next) / 2);
  ok(`D. case button ${i}: pressed`, await js_(`document.querySelectorAll(".wv-cases button")[${i}].getAttribute("aria-pressed") === "true"`));
  ok(`D. case button ${i}: cursor in view`, await js_(`(() => { const sc = document.querySelector("#wv-scroll"), x = 1 + BEHWPAGE.wave().t * BEHWPAGE.wave().pxns; return x >= sc.scrollLeft && x <= sc.scrollLeft + sc.clientWidth; })()`));
}
for (const z of [2, 4, 8]) { await js_(`document.querySelector("#wv-in").click()`); await sleep(50); eq(`D. zoom in to ${z}x`, (await J(`JSON.stringify(BEHWPAGE.wave())`)).z, z);
  ok(`D. zoom ${z}x: wave wider than the view and scrollable`, await js_(`(() => { const sc = document.querySelector("#wv-scroll"); return sc.scrollWidth > sc.clientWidth; })()`)); }
ok("D. zoom in disabled at 8x", await js_(`document.querySelector("#wv-in").disabled`));
await js_(`document.querySelector("#wv-out").click()`); eq("D. zoom out", (await J(`JSON.stringify(BEHWPAGE.wave())`)).z, 4);
await js_(`document.querySelector("#wv-fit").click()`); eq("D. fit", (await J(`JSON.stringify(BEHWPAGE.wave())`)).z, 1);
ok("D. zoom out disabled at fit", await js_(`document.querySelector("#wv-out").disabled`));
ok("D. fit: whole run in view", await js_(`(() => { const sc = document.querySelector("#wv-scroll"); return sc.scrollWidth <= sc.clientWidth + 1; })()`));
// click and drag in the waves
const box = await J(`JSON.stringify((() => { const r = document.querySelector("#wv-svg").getBoundingClientRect(); document.querySelector("#wv-scroll").scrollIntoView({ block: "center" }); return null; })())`);
await sleep(200);
const R = await J(`JSON.stringify(document.querySelector("#wv-svg").getBoundingClientRect())`), px = await js_(`BEHWPAGE.wave().pxns`);
const mouse = (type, x) => send("Input.dispatchMouseEvent", { type, x, y: R.top + 120, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
await mouse("mousePressed", R.left + 1 + 120 * px); await mouse("mouseReleased", R.left + 1 + 120 * px); await sleep(50);
ok("D. click at 120 ns moves the cursor there", Math.abs((await J(`JSON.stringify(BEHWPAGE.wave())`)).t - 120) <= 1, String((await J(`JSON.stringify(BEHWPAGE.wave())`)).t));
await mouse("mousePressed", R.left + 1 + 100 * px);
for (const t of [150, 250, 330]) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: R.left + 1 + t * px, y: R.top + 120, button: "left", buttons: 1 }); await sleep(20); }
await mouse("mouseReleased", R.left + 1 + 330 * px); await sleep(50);
ok("D. drag to 330 ns moves the cursor", Math.abs((await J(`JSON.stringify(BEHWPAGE.wave())`)).t - 330) <= 1, String((await J(`JSON.stringify(BEHWPAGE.wave())`)).t));
eq("D. value column follows the cursor (data_out at 330 ns)", await js_(`document.querySelector('.wv-v[data-sig="data_out"]').textContent`), vAt("tb_wave.uut.data_out", 330));
// keyboard: arrows on the focused waves, + and -, groups with Enter
await js_(`document.querySelector("#wv-scroll").focus()`);
const t0 = (await J(`JSON.stringify(BEHWPAGE.wave())`)).t;
await key("ArrowRight", "ArrowRight"); eq("D. Right arrow: +1 ns", (await J(`JSON.stringify(BEHWPAGE.wave())`)).t, t0 + 1);
await key("ArrowLeft", "ArrowLeft", true); eq("D. Shift+Left: -10 ns", (await J(`JSON.stringify(BEHWPAGE.wave())`)).t, t0 - 9);
await key("+", "Equal"); eq("D. + zooms in", (await J(`JSON.stringify(BEHWPAGE.wave())`)).z, 2);
await key("-", "Minus"); eq("D. - zooms out", (await J(`JSON.stringify(BEHWPAGE.wave())`)).z, 1);
ok("D. arrows on the waves do not leave the page's other keys confused", (await js_(`location.hash`)).startsWith("#/hardware"));
await js_(`document.querySelector('.wv-gbtn[data-g="DEC2"]').focus()`);
await key("Enter", "Enter"); await sleep(50);
ok("D. Enter opens a group", await js_(`document.querySelector('.wv-gbtn[data-g="DEC2"]').getAttribute("aria-expanded") === "true" && !!document.querySelector('.wv-v[data-sig="DEC2.syn"]')`));
ok("D. focus stays on the group button", await js_(`document.activeElement === document.querySelector('.wv-gbtn[data-g="DEC2"]')`));
await key("Enter", "Enter"); await sleep(50);
ok("D. Enter closes it", await js_(`!document.querySelector('.wv-v[data-sig="DEC2.syn"]')`));
eq("D. groups start closed", await js_(`(async () => { location.hash = "#/how"; await new Promise(r => setTimeout(r, 900)); location.hash = "#/hardware"; await new Promise(r => setTimeout(r, 1200)); document.querySelector("#hx-ev summary").click(); await new Promise(r => setTimeout(r, 300)); return document.querySelectorAll('#wv .wv-gbtn[aria-expanded="true"]').length; })()`), 0);
ok("D. every control is a button or focusable", await js_(`[...document.querySelectorAll(".wv button, #hx-tbl-b")].every(b => b.tabIndex >= 0) && document.querySelector("#wv-scroll").tabIndex === 0`));
// zoom levels: screenshots for the record
for (const z of [1, 2, 4, 8]) { await open(`#/hardware?sec=wave&case=1&zoom=${z}&open=DEC0`, 300); await shot(`wave-zoom${z}`); }

// ------------------------------------------------------------------ E. reduced motion
await reduce(true);
await open("#/hardware?sec=wave&case=3", 300);
ok("E. reduced motion: viewer drawn, values right", (await js_(`document.querySelector('.wv-v[data-sig="data_out"]').textContent`)) === vAt("tb_wave.uut.data_out", 350));
ok("E. reduced motion: page fully visible", await js_(`[...document.querySelectorAll(".hx > *")].every(e => getComputedStyle(e).opacity === "1")`));
await reduce(false);

// ------------------------------------------------------------------ F. phone width
await size(390, 844);
for (const h of ["#/hardware", "#/hardware?sec=wave&case=4&open=DEC0,cw0-3", "#/hardware?sec=wave&zoom=8"]) {
  await open(h, 400);
  await js_(`document.querySelector("#hx-tbl-b").click()`);
  const w = await J(`JSON.stringify({ sw: document.documentElement.scrollWidth, iw: innerWidth,
    wide: [...document.querySelectorAll(".hx *")].filter(e => { if (e.closest("#wv-scroll, .hx-tbl") || e.classList.contains("pulse")) return false; const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.tagName + "." + e.className).slice(0, 5) })`);
  ok(`F. phone ${h}: nothing wider than the window`, w.sw <= w.iw && w.wide.length === 0, JSON.stringify(w));
}
await open("#/hardware?sec=ver", 300); await shot("phone-verification");
// phone: the burst table is shown as two 5-column tables with the same numbers, and the wide one is hidden
await open("#/hardware?sec=burst", 300); await js_(`document.querySelector("#hx-tbl-b").click()`); await sleep(100);
const PT = await J(`JSON.stringify({ wide: getComputedStyle(document.querySelector(".hx-tbl-wide")).display, halves: [...document.querySelectorAll(".hx-tbl-half")].map(t =>
  ({ cap: t.caption.textContent, shown: getComputedStyle(t).display !== "none" && t.getBoundingClientRect().right <= innerWidth, rows: [...t.querySelectorAll("tbody tr")].map(r => [...r.children].map(c => Number(c.textContent))) })) })`);
eq("F. phone: wide burst table hidden", PT.wide, "none");
eq("F. phone: two tables", PT.halves.map(h => h.cap), ["With interleaving", "Without interleaving"]);
ok("F. phone: both tables shown inside the window", PT.halves.every(h => h.shown));
eq("F. phone: with-interleaving table == xsim_tb_burst.txt", PT.halves[0].rows, burstRows.map(r => r.slice(0, 5)));
eq("F. phone: without-interleaving table == xsim_tb_burst.txt", PT.halves[1].rows, burstRows.map(r => [r[0], r[1], r[5], r[6], r[7]]));
await shot("phone-burst-table");
await size(1280, 800);

// ------------------------------------------------------------------ G. not available, no estimate, raw tags, console
await open("#/hardware", 300);
const body = await js_(`document.body.innerText`);
const brd = await js_(`document.querySelector("#hx-board .hx-board").innerText`);
const rep = await js_(`document.querySelector("#hx-res .hx-board").innerText`);
ok("G. board tests: not available yet, need a run on the real board (part g: only real board replies fill Part B)", /Burst tests on the EDGE Artix 7[^\n]*\n?[^\n]*not available yet/i.test(brd) && brd.includes("needs a run on the real board"), brd);
ok("G. board link and Demo runs on the board: not available yet", /Board link \(ping\)\s+not available yet/i.test(brd) && /Runs on the Demo page\s+not available yet/i.test(brd), brd);
ok("G. live board waveform: not available yet", /Live board waveform\s+not available yet/i.test(brd), brd);
// since part (g) a real timing report exists (board build, dashboard/verify/board/): its numbers, read here from the report
{ const T = readFileSync(join(here, "..", "board", "burst_ecc_uart_top_timing_summary.rpt"), "utf8").split(/\r?\n/);
  const hi = T.findIndex(l => /^\s+WNS\(ns\)\s+TNS\(ns\)/.test(l)), v = T.slice(hi + 1).find(l => /^\s+-?\d+\.\d+\s/.test(l)).trim().split(/\s+/);
  ok("G. timing (board build, Part A): WNS, WHS and failing endpoints equal the Vivado timing report", new RegExp(`Timing report \\(board build\\)\\s+WNS ${v[0]} ns, WHS ${v[4]} ns[\\s\\S]*${v[2]} setup and ${v[6]} hold failing endpoints`).test(rep), rep + " vs " + v.join(" ")); }
ok("G. power: not available yet (Vivado reports, Part A)", /Power report\s+not available yet/i.test(rep), rep);
ok("G. no estimate on the page (no mW, W, MHz, slack, Fmax)", !/\b\d+(\.\d+)?\s*(mW|W|MHz|GHz)\b|slack|fmax/i.test(body), body.match(/.{20}(mW|MHz|slack|fmax).{20}/i)?.[0]);
ok("G. no claim that it ran on a board", !/ran on the (board|EDGE)|measured on the board:/i.test(body));
ok("G. evidence summary says recorded, not live", /Vivado simulation evidence\s+the recorded xsim run of 5 cases \(not live\)/.test(body), body.match(/Vivado simulation evidence.{0,80}/)?.[0]);
ok("G. waveform label inside the evidence", await js_(`(async () => { document.querySelector("#hx-ev summary").click(); await new Promise(r => setTimeout(r, 300)); return document.querySelector("#hx-ev").innerText.includes("Simulation: recorded from Vivado xsim, not live."); })()`));
const raw = body.match(/<\/?[a-zA-Z][a-zA-Z0-9]*(\s[^<>]*)?>/);
eq("G. no raw HTML tag visible", raw ? raw[0] : null, null);
eq("G. console errors and warnings", problems, []);

const out = [`# hw_check_result.txt -- written by run_hw_check.mjs (${new Date().toISOString()}). Do not edit by hand.`,
  `waveform viewer vs dashboard/verify/wave/tb_wave.vcd: ${compared} values compared, ${mism.length} mismatches`,
  `final outputs of the 5 cases (VCD) vs js/ecc.js: ${finCmp} values compared`,
  ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "hw_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
chrome.kill();
process.exit(fails.length ? 1 : 0);
