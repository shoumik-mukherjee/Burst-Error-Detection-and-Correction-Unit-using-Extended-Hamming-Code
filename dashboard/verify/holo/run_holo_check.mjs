// dashboard/verify/holo/run_holo_check.mjs -- checks the Demo hologram (js/holo.js) in headless Chrome.
// For the four Demo examples it runs the real replay and compares, value by value:
//   the hologram's answer card (verdict, data_out, both flags)  ==  the written result on the page
//   the hologram's final chip rows: data_out nibbles from DEC0-3 == data_out; the red FI bits == error_mask;
//   the red DIL bits of each codeword == BEECC.deinterleave(error_mask) (an independent path through js/ecc.js)
//   the data_in row == data_in and the error_mask row == error_mask; the verdict card has the page's verdict colour
// The (f2) flow: before Connect only the projector (Run says "Connect first"); after Connect the board forms; the path
// U9 > U10 > FPGA and back, one caption at a time, with the burst caption's bits read from the frame; no scrolling.
// The redesign (section 12): the path trail leg by leg, the fault-injector moment (camera, dimmed rows, FI label), the
// answer rising, nothing above the hologram, the signal-order note, the parts drawn and not drawn.
// Then: running twice quickly, changing the input during a replay, hiding the browser tab and leaving the page mid-replay,
// Skip, reduced motion, missing WebGL and phone width. Writes holo_check_result.txt. Exit code 1 on any failure.
// Test links: &sim=1 connects in simulation mode at load, as a click on "Use simulation instead" does (since part g,
// "Connect board" opens the serial-port picker; without a board it shows an error and starts nothing).
// usage: node run_holo_check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = pathToFileURL(join(here, "..", "..", "index.html")).href;
const shotDir = process.argv[2];
if (shotDir) mkdirSync(shotDir, { recursive: true });
const prof = mkdtempSync(join(tmpdir(), "holocheck-"));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`,
  `--user-data-dir=${prof}`, "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); let problems = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) problems.push("console." + m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error("page JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
await send("Runtime.enable"); await send("Page.enable");
const size = async (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const open = async (hash, wait = 2600) => { await send("Page.navigate", { url: "about:blank" }); await sleep(80); await send("Page.navigate", { url: INDEX + hash }); await sleep(wait); };
const shot = async (name) => { if (!shotDir) return; const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shotDir, name + ".png"), Buffer.from(s.result.data, "base64")); };
const waitFor = async (expr, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return true; await sleep(100); } return false; };

// everything the checks read from the page
const READ = `(() => {
  const H = BEDEMO.holo(), sh = H && H.shown ? H.shown() : null, rv = document.querySelector("#reveal");
  const written = rv && !rv.hidden && rv.querySelector(".rv-verdict") ? {
    verdict: rv.querySelector(".rv-verdict").textContent.trim(),
    data_out: (rv.querySelector("#rv-name").firstChild.nodeValue.match(/0x[0-9A-F]{4}/) || [""])[0],
    flags: [...rv.querySelectorAll(".io-row .flag")].map(e => e.textContent.trim()),
    warn: rv.querySelector(".rv-warn") ? rv.querySelector(".rv-warn").textContent : "" } : null;
  const L = BEDEMO.last();
  const expect = L ? { data_in: L.data_in, mask: L.mask >>> 0, dil: BEECC.deinterleave(L.mask >>> 0), data_out: L.r.data_out } : null;
  return JSON.stringify({ written, holo: sh, expect, state: H && H.state ? H.state() : null, replaying: BEDEMO.replaying(),
    note: (document.querySelector("#d-note") || {}).textContent, chipLabel: !!document.querySelector(".holo-chip"), msg: (document.querySelector(".holo-msg") || {}).textContent || "" });
})()`;
const read = async () => JSON.parse(await js(READ));
const hex = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");

const out = [], fails = [];
const check = (name, ok, detail = "") => { out.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`); if (!ok) fails.push(name); };
// compare the hologram's final answer and chip with the written result
function compare(label, s) {
  const w = s.written, h = s.holo, c = h && h.card, ch = h && h.chip, e = s.expect;
  check(`${label}: written result shown`, !!w);
  check(`${label}: hologram reached its final frame`, !!(h && h.final && c && ch));
  if (!w || !c || !ch) return;
  check(`${label}: verdict, hologram = page`, c.verdict === w.verdict, `${c.verdict} / ${w.verdict}`);
  check(`${label}: data_out, hologram = page`, c.data_out === w.data_out, `${c.data_out} / ${w.data_out}`);
  check(`${label}: flags, hologram = page`, JSON.stringify(c.flags) === JSON.stringify(w.flags), c.flags.join(", "));
  check(`${label}: DETECTED warning, hologram = page`, (c.warn !== "") === (w.warn !== "") && (w.verdict === "DETECTED") === (w.warn !== ""), c.warn || "none");
  const decOut = (ch.dec[3] << 12) | (ch.dec[2] << 8) | (ch.dec[1] << 4) | ch.dec[0];
  check(`${label}: DEC0-3 rows spell data_out`, hex(decOut, 4) === w.data_out, hex(decOut, 4));
  check(`${label}: red FI bits = error_mask`, (ch.red_fi >>> 0) === e.mask, hex(ch.red_fi, 8));
  check(`${label}: red DIL bits per codeword = deinterleave(error_mask)`, JSON.stringify(ch.red_dil) === JSON.stringify(e.dil), JSON.stringify(ch.red_dil));
  const wrongOut = (decOut ^ e.data_in) & 0xFFFF;
  check(`${label}: wrong data_out bits stay red at the end`, (ch.bad_out >>> 0) === wrongOut, hex(ch.bad_out, 4));
  const ends = ch.end.join(",");
  if (w.verdict === "CORRECTED") check(`${label}: ending = repaired (every hit codeword fixed)`, ch.end.every(x => x === "fix" || x === "none"), ends);
  if (w.verdict === "DETECTED") check(`${label}: ending = warning on a decoder`, ch.end.includes("warn"), ends);
  if (w.verdict === "SILENT ERROR") check(`${label}: ending = alarm, wrong data visible`, ch.end.includes("bad") && wrongOut !== 0, ends);
  if (w.verdict === "NO ERROR") check(`${label}: ending = nothing hit`, ch.end.every(x => x === "none"), ends);
}

const rows = [];
await size(1280, 800);
// 1. the four examples, full replay
for (let k = 0; k < 4; k++) {
  problems = [];
  await open(`#/demo?ex=${k}&sim=1`);
  const t0 = Date.now();
  await js(`document.querySelector("#d-ok").click()`);
  const ok = await waitFor(`!document.querySelector("#reveal").hidden`, 12000);
  const s = await read();
  compare(`example ${k}`, s);
  check(`example ${k}: replay finished by itself`, ok, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check(`example ${k}: no console errors`, problems.length === 0, problems.join(" | "));
  if (s.written) rows.push(`ex ${k}: page ${s.written.verdict} ${s.written.data_out} [${s.written.flags.join(", ")}]   hologram ${s.holo.card.verdict} ${s.holo.card.data_out} [${s.holo.card.flags.join(", ")}]`);
  check(`example ${k}: data_in row = data_in`, s.holo && s.holo.chip && s.holo.chip.din === s.expect.data_in, s.holo && s.holo.chip && hex(s.holo.chip.din, 4));
  check(`example ${k}: error_mask row = error_mask`, s.holo && s.holo.chip && (s.holo.chip.mask >>> 0) === s.expect.mask, s.holo && s.holo.chip && hex(s.holo.chip.mask, 8));
  const col = JSON.parse(await js(`JSON.stringify([getComputedStyle(document.querySelector(".holo-result .hr-v")).color, getComputedStyle(document.querySelector("#reveal .rv-verdict")).color])`));
  check(`example ${k}: verdict colour, hologram = page`, col[0] === col[1], col.join(" / "));
  check(`example ${k}: window not scrolled by the replay`, (await js("scrollY")) === 0, `scrollY ${await js("scrollY")}`);
  await shot(`final-ex${k}`);
}
// 2. running it twice quickly (two clicks and Enter in the same moment)
problems = [];
await open(`#/demo?ex=1&sim=1`);
await js(`window.__done = 0; BEDEMO.holo().on("done", () => window.__done++); const b = document.querySelector("#d-ok"); b.click(); b.click();
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); 1`);
await waitFor(`!document.querySelector("#reveal").hidden`);
await sleep(600);
let s = await read();
check("twice quickly: exactly one replay", (await js("window.__done")) === 1, `done events ${await js("window.__done")}`);
compare("twice quickly", s);
// 3. changing the input during a replay: the replay stops, no stale answer; the next run matches the new input
await open(`#/demo?ex=1&sim=1`);
await js(`document.querySelector("#d-ok").click()`); await sleep(2800);
await js(`document.querySelector('.wbit[data-i="0"]').click()`); await sleep(400);
s = await read();
check("input changed mid-replay: replay stopped", !s.replaying && s.state === "idle", `state ${s.state}`);
check("input changed mid-replay: no answer shown", !s.written);
check("input changed mid-replay: the page says so", /input changed/i.test(s.note), s.note);
await js(`document.querySelector("#d-ok").click()`);
await waitFor(`!document.querySelector("#reveal").hidden`);
s = await read();
compare("after input change (data_in 0xA3C4)", s);
check("after input change: the run used the new word", s.expect.data_in === 0xA3C4, hex(s.expect.data_in, 4));
// 4a. the browser tab hidden mid-replay: the replay clock stops, then carries on
await open(`#/demo?ex=2&sim=1`);
await js(`document.querySelector("#d-ok").click()`); await sleep(3000);
await js(`Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); 1`);
const tA = (await read()).holo.t; await sleep(2500); const tB = (await read()).holo.t;
check("tab hidden: replay clock stopped", Math.abs(tB - tA) < 0.05, `${tA.toFixed(2)} -> ${tB.toFixed(2)} s`);
check("tab hidden: no answer yet", !(await read()).written);
await js(`Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); 1`);
const fin = await waitFor(`!document.querySelector("#reveal").hidden`, 8000);
s = await read();
check("tab shown again: replay finished", fin);
compare("after tab hidden", s);
// 4b. leaving the Demo mid-replay and coming back
problems = [];
await open(`#/demo?ex=3&sim=1`);
await js(`document.querySelector("#d-ok").click()`); await sleep(2500);
await js(`location.hash = "#/hardware"`); await sleep(1500);
await js(`location.hash = "#/demo"`); await sleep(2500);
s = await read();
check("left the page mid-replay: fresh Demo, no stale answer", !s.written && !s.replaying && (s.state === "idle" || s.state === "forming"), `state ${s.state}`);
check("left the page mid-replay: no console errors", problems.length === 0, problems.join(" | "));
// 5. Skip
await open(`#/demo?ex=3&sim=1`);
await js(`document.querySelector("#d-ok").click()`); await sleep(1800);
check("Skip button visible during the replay", await js(`!document.querySelector("#d-skip").hidden`));
await js(`document.querySelector("#d-skip").click()`); await sleep(500);
s = await read();
compare("Skip at 1.8 s", s);
check("Skip button hidden afterwards", await js(`document.querySelector("#d-skip").hidden`));
// 6. reduced motion
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
problems = [];
await open(`#/demo?ex=2&sim=1`);
await js(`document.querySelector("#d-ok").click()`);
check("reduced motion: replay finished", await waitFor(`!document.querySelector("#reveal").hidden`));
compare("reduced motion", await read());
check("reduced motion: no console errors", problems.length === 0, problems.join(" | "));
await js(`document.querySelector("#d-holo-wrap").scrollIntoView(); scrollBy(0, -130)`); await sleep(300); await shot("reduced-ex2");
await send("Emulation.setEmulatedMedia", { features: [] });
// 7. phone width
await size(390, 844);
problems = [];
await open(`#/demo?ex=1&sim=1`);
await js(`document.querySelector("#d-ok").click()`);
check("phone: replay finished", await waitFor(`!document.querySelector("#reveal").hidden`));
compare("phone 390 px", await read());
check("phone: page not wider than the window", await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
await js(`document.querySelector("#d-holo-wrap").scrollIntoView(); scrollBy(0, -110)`); await sleep(300); await shot("phone-ex1");
await size(1280, 800);
// 8. no WebGL: the written result at once, and a message in the hologram's place
const sc = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, o) { return /webgl/i.test(t) ? null : g.call(this, t, o); }; })();` });
problems = [];
await open(`#/demo?ex=3&sim=1`);
s = await read();
check("no WebGL: message shown in the hologram's place", /WebGL is not available/.test(s.msg), s.msg.slice(0, 60));
await js(`document.querySelector("#d-ok").click()`); await sleep(400);
s = await read();
check("no WebGL: written result shown at once", !!s.written && s.written.verdict === "SILENT ERROR", s.written && s.written.verdict);
check("no WebGL: no console errors", problems.length === 0, problems.join(" | "));
await js(`scrollTo(0, 0)`); await sleep(200); await shot("nogl-result");
await js(`document.querySelector("#d-holo-wrap").scrollIntoView(); scrollBy(0, -130)`); await sleep(200); await shot("nogl-holo");
await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: sc.result.identifier });

// 9. before Connect: projector only, Run disabled and says so; Connect forms the board; no chip label, no heading
await size(1280, 800);
problems = [];
await open(`#/demo?ex=3`);
let pre = JSON.parse(await js(`JSON.stringify({ ok: document.querySelector("#d-ok").disabled, okText: document.querySelector("#d-ok").textContent.trim(),
  con: document.querySelector("#d-connect").textContent.trim(), state: BEDEMO.holo().state(), rendering: BEDEMO.holo()._debug().rendering,
  flag: document.querySelector("#d-flag").hidden, sub: document.querySelector(".holo-sub").textContent.trim(), mode: BELIVE.mode(),
  heads: document.querySelectorAll("#d-holo-wrap h2, #d-holo-wrap h3, #d-holo-wrap .mtag").length })`));
check("before Connect: Run disabled", pre.ok === true);
check("before Connect: Run says Connect first", pre.okText === "Connect first", pre.okText);
check("before Connect: a Connect board button", pre.con === "Connect board", pre.con);
check("before Connect: no board (projector only)", pre.state === "off", pre.state);
check("before Connect: the projector is drawn", pre.rendering === true);
check("before Connect: no mode strip, mode none", pre.flag === true && pre.mode === "none", pre.mode);
check("hologram: one line, no heading or badge", pre.sub === "Slowed-down replay. The real logic has no clock." && pre.heads === 0, `${pre.sub} / ${pre.heads}`);
await js(`document.querySelector("#d-connect").click(), 1`);
for (let i = 0; i < 80 && await js(`document.querySelector("#d-err").hidden`); i++) await sleep(50);
check("Connect without a board (since part g): an error, no board in the hologram, no silent simulation",
  await js(`!document.querySelector("#d-err").hidden && BELIVE.mode() === "none" && BEDEMO.holo().state() === "off"`));
await js(`document.querySelector("#d-usesim").click(), 1`); await sleep(300);
const formingNow = await js(`BEDEMO.holo().state()`);
await sleep(2600);
pre = JSON.parse(await js(`JSON.stringify({ ok: document.querySelector("#d-ok").disabled, okText: document.querySelector("#d-ok").textContent.trim(),
  state: BEDEMO.holo().state(), flag: document.querySelector("#d-flag").hidden, flagText: document.querySelector("#d-flag").textContent.trim(), mode: BELIVE.mode() })`));
check("Connect: the board forms by itself", formingNow === "forming" && pre.state === "idle", `${formingNow} -> ${pre.state}`);
check("Connect: Run enabled", pre.ok === false, pre.okText);
check("Connect: SIMULATION MODE strip shown", pre.flag === false && /SIMULATION MODE/.test(pre.flagText) && pre.mode === "sim", pre.flagText);
check("no XC7A50T label on the hologram", !(await read()).chipLabel);
check("before and after Connect: no console errors", problems.length === 0, problems.join(" | "));

// 10. the path and the captions, held at fixed times on each example (one caption element; bits read from the frame)
const T = JSON.parse(await js(`JSON.stringify(BEHOLO.T)`));
check("replay length 8 to 10 s", T.T_ALL >= 8 && T.T_ALL <= 10, `${T.T_ALL} s`);
const bitsOf = (v, hi, lo) => { let q = ""; for (let i = hi; i >= lo; i--) q += (v >>> i) & 1; return q; };
const HOLD = async (ex, t) => { await open(`#/demo?ex=${ex}&ht=${t}`, 2300); return JSON.parse(await js(`JSON.stringify({ sh: BEDEMO.holo().shown(),
  caps: [...document.querySelectorAll(".holo-cap")].filter(e => !e.hidden).length, cap: (document.querySelector(".holo-cap") || {}).textContent || "",
  L: BEDEMO.last() ? { data_in: BEDEMO.last().data_in, mask: BEDEMO.last().mask >>> 0, start: BEDEMO.last().start, len: BEDEMO.last().len,
    tx: BEDEMO.last().r.frame_tx >>> 0, rx: BEDEMO.last().r.frame_rx >>> 0, verdict: BEDEMO.last().verdict, out: BEDEMO.last().r.data_out } : null,
  sy: scrollY })`)); };
const pathRows = [];
for (const [t, part, re] of [[0.5, "U9", /^USB port \(U9\)/], [1.25, "U10", /^USB chip \(U10\)/], [1.75, "U1", /^FPGA \(U1\)/],
                             [T.T_BACK + 0.25, "U10", /^Answer back/], [T.T_BACK2 + 0.3, "U9", /^Answer back/]]) {
  const h = await HOLD(1, t);
  check(`path at ${t} s: ${part} lit`, h.sh.lit === part, String(h.sh.lit));
  check(`path at ${t} s: one caption`, h.caps === 1 && re.test(h.cap), h.cap);
  pathRows.push(`${t.toFixed(2)} s  lit ${h.sh.lit}  caption "${h.cap}"`);
}
for (const ex of [0, 1, 2, 3]) {
  const h = await HOLD(ex, (T.T_FI + T.T_DIL) / 2), L = h.L;
  check(`ex ${ex} at the fault injector: one caption`, h.caps === 1, String(h.caps));
  if (L.len === 0) check(`ex ${ex} FI caption: no burst`, /^No burst/.test(h.cap), h.cap);
  else {
    const hi = L.start + L.len - 1, lo = L.start, want = `Burst hits frame bits ${hi} to ${lo}: ${bitsOf(L.tx, hi, lo)} \u2192 ${bitsOf((L.tx ^ L.mask) >>> 0, hi, lo)}`;
    check(`ex ${ex} FI caption = frame bits from frame_tx and frame_tx ^ error_mask`, h.cap === want, h.cap);
    check(`ex ${ex} FI caption: frame_rx bits = the design's frame_rx`, (L.rx >>> 0) === ((L.tx ^ L.mask) >>> 0));
  }
  check(`ex ${ex} FI hold: red frame bits = error_mask`, (h.sh.chip.red_fi >>> 0) === L.mask, hex(h.sh.chip.red_fi, 8));
  check(`ex ${ex} FI hold: error_mask row shown = error_mask`, (h.sh.chip.mask >>> 0) === L.mask, hex(h.sh.chip.mask, 8));
  pathRows.push(`ex ${ex} FI: "${h.cap}"`);
  const v = await HOLD(ex, (T.T_END + T.T_OUT0) / 2);
  check(`ex ${ex} verdict caption = page verdict and data_out`, v.cap === `${v.L.verdict}: data_out ${hex(v.L.out, 4)}`, v.cap);
}
rows.push("", ...pathRows);

// 12. the redesign: the path trail leg by leg, the fault-injector moment, the answer rising, the page notes, the parts
const PATHQ = async (t) => (await HOLD(1, t)).sh.path;
let pq = await PATHQ(0.5);
check("path at 0.5 s: no leg drawn yet (bits still flying into U9)", pq === null, JSON.stringify(pq));
pq = await PATHQ(T.T_U10 + 0.1);
check(`path at ${(T.T_U10 + 0.1).toFixed(2)} s: U9 -> U10 drawn, U10 -> U1 not yet`, pq && pq.dir === "in" && pq.prog[0] === 1 && pq.prog[1] === 0, JSON.stringify(pq));
pq = await PATHQ(T.T_FPGA + 0.25);
check(`path at ${(T.T_FPGA + 0.25).toFixed(2)} s: both legs into the FPGA drawn`, pq && pq.dir === "in" && pq.prog[0] === 1 && pq.prog[1] === 1, JSON.stringify(pq));
pq = await PATHQ(T.T_BACK2 + 0.25);
check(`path at ${(T.T_BACK2 + 0.25).toFixed(2)} s: the answer's way back, U1 -> U10 done, U10 -> U9 under way`, pq && pq.dir === "back" && pq.prog[0] === 1 && pq.prog[1] > 0 && pq.prog[1] < 1, JSON.stringify(pq));
for (const ex of [0, 1, 2, 3]) {
  const tm = (T.T_FI + T.T_DIL) / 2;
  await HOLD(ex, tm);
  const f = JSON.parse(await js(`JSON.stringify({ fi: BEDEMO.holo().shown().fi, mask: BEDEMO.last().mask >>> 0,
    fiLab: [...document.querySelectorAll(".holo-blk")].filter(e => e.textContent.trim() === "FI").map(e => e.classList.contains("al") && e.dataset.on === "1"),
    above: [...document.querySelectorAll(".holo-blk")].filter(e => /^(data_in|ENC\\d)$/.test(e.textContent.trim()) && e.dataset.on === "1").length })`));
  check(`ex ${ex} at ${tm.toFixed(2)} s: the camera is on the fault injector`, f.fi > 0.95, String(f.fi));
  check(`ex ${ex} at the FI: labels of the dimmed rows (data_in, ENC) stepped aside`, f.above === 0, String(f.above));
  check(`ex ${ex} at the FI: FI label in the alarm colour exactly when error_mask is not 0`, f.fiLab.length === 1 && f.fiLab[0] === (f.mask !== 0), JSON.stringify(f));
}
const tr = (T.T_OUT0 + T.T_OUT1) / 2 + 0.1;
let rs = (await HOLD(3, tr)).sh;
check(`answer at ${tr.toFixed(2)} s: the card is still rising`, rs.rise > 0 && rs.card && rs.card.verdict === "SILENT ERROR", `${rs.rise} px`);
rs = (await HOLD(3, T.T_ALL)).sh;
check("answer at the end: the card has risen into place", rs.rise === 0, `${rs.rise} px`);
const pg = JSON.parse(await js(`JSON.stringify({ first: document.querySelector("#d-holo-wrap").firstElementChild.id,
  sub2: (document.querySelector("#d-holo-wrap .holo-sub2") || {}).textContent || "",
  parts: BEHOLO.PARTS.map(p => ({ id: p.id, draw: p.draw !== false, kind: p.kind })) })`));
check("nothing above the hologram: it is the first thing in its column", pg.first === "d-holo", pg.first);
check("the page says the chip's blocks are in signal order, not the silicon layout", /signal order/.test(pg.sub2) && /silicon/.test(pg.sub2), pg.sub2);
const need = ["U1", "U9", "U10", "U4", "P1", "U15", "SW", "LED", "SW19", "SW20", "SW21", "SW22", "SW23", "SW1", "J11", "J13"];
check("board: the named parts are drawn (FPGA, USB-B, USB chip, HDMI, VGA, 7-segment, switches, LEDs, buttons, reset, headers)",
  need.every(id => pg.parts.some(p => p.id === id && p.draw)), need.filter(id => !pg.parts.some(p => p.id === id && p.draw)).join(", ") || "all drawn");
check("board: the small-part groups whose places the photo does not give are not drawn", pg.parts.filter(p => p.kind === "group").every(p => !p.draw),
  pg.parts.filter(p => p.kind === "group").map(p => `${p.id} ${p.draw ? "drawn" : "not drawn"}`).join(", "));

// 11. no scrolling: at each desktop size, after Run and after the replay, the hologram is in the window, the window has
//     not scrolled, and the verdict is in view (1280 x 650 is too short for the result column: reported, not failed)
const VIS = (sel) => `(() => { const top = Math.max(document.querySelector(".sim-flag").getBoundingClientRect().bottom,
  document.querySelector("#bar").getBoundingClientRect().bottom), r = document.querySelector("${sel}").getBoundingClientRect();
  return JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), free: Math.round(top), h: innerHeight,
    ok: r.top >= top - 0.5 && r.bottom <= innerHeight + 0.5 }); })()`;
for (const [w, h] of [[1280, 800], [1280, 650], [1366, 768], [1536, 864], [1920, 1080]]) {
  await size(w, h);
  await open(`#/demo?ex=3&sim=1`);
  await js(`document.querySelector("#d-ok").click()`); await sleep(1600);
  for (const sel of [".holo-sub", "#d-holo"]) {
    const v = JSON.parse(await js(VIS(sel)));
    check(`${w}x${h} after Run: ${sel} fully in view`, v.ok, `top ${v.top}, bottom ${v.bottom}, free from ${v.free} to ${v.h}`);
  }
  check(`${w}x${h} after Run: window not scrolled`, (await js("scrollY")) === 0, `scrollY ${await js("scrollY")}`);
  if (w === 1280 && h === 800) await shot("run-1280x800");
  await waitFor(`!document.querySelector("#reveal").hidden`); await sleep(1500);
  check(`${w}x${h} after the replay: window not scrolled`, (await js("scrollY")) === 0, `scrollY ${await js("scrollY")}`);
  const v = JSON.parse(await js(VIS(".rv-verdict")));
  if (h >= 700) check(`${w}x${h} after the replay: verdict in view`, v.ok, `top ${v.top}, bottom ${v.bottom}`);
  else rows.push(`${w}x${h} after the replay: verdict top ${v.top}, bottom ${v.bottom}, window ${v.h} (reported only)`);
  if (w === 1280 && h === 800) await shot("result-1280x800");
}
ws.close(); chrome.kill();
try { rmSync(prof, { recursive: true, force: true }); } catch {}
const txt = `Hologram check (dashboard/verify/holo/run_holo_check.mjs), ${new Date().toISOString().slice(0, 10)}, 1280 x 800 unless stated\n\n` +
  rows.join("\n") + "\n\n" + out.join("\n") + `\n\nCHECKS: ${out.length}, FAILED: ${fails.length}\n`;
writeFileSync(join(here, "holo_check_result.txt"), txt);
console.log(txt);
setTimeout(() => process.exit(fails.length ? 1 : 0), 300);
