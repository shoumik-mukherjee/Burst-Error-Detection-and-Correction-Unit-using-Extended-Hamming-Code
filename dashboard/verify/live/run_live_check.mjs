// dashboard/verify/live/run_live_check.mjs -- the live waveform (Demo and Hardware) and the simulation/board rules.
//  A. before Connect: Run disabled ("Connect first"), no SIMULATION MODE strip, the panel says how to get a waveform
//  B. Connect: without a board an error and no simulation; "Use simulation instead": the strip appears, Run is enabled,
//     the panel says "Run a burst to see its waveform"
//  C. 24 runs through the page controls (random words and bursts, plus the four fixed examples): after every run the
//     panel has one more step; then EVERY signal of EVERY run, read at the cursor in the viewer (all 6 groups open), is
//     compared with js/ecc.js run here in Node (the same file the page uses; it is checked against xsim separately)
//  D. the Hardware page shows the same history (same count, same values at three runs)
//  E. Clear empties the history on both pages; Replay does not add a run
//  F. a mode change clears the result, the hologram answer and the history; a run from another mode is refused
//  G. 1280 x 723 (the real window at 150 %): the top of the live waveform is in the window below the hologram; no console errors
// Writes live_check_result.txt next to this file. Exit code 1 on any failure.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DASH = join(here, "..", "..");
const INDEX = pathToFileURL(join(DASH, "index.html")).href;
const ECC = createRequire(import.meta.url)(join(DASH, "js", "ecc.js"));
const fails = []; let checks = 0; const notes = [];
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

const prof = mkdtempSync(join(tmpdir(), "livecheck-")), port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(), problems = [];
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push(m.params.args.map(a => a.value || a.description).join(" ")); });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error("page JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) + "\n" + e.slice(0, 200)); return r.result?.result?.value; };
const J = async (e) => JSON.parse(await js(e));
await send("Runtime.enable"); await send("Page.enable");
const size = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
const go = async (hash, wait = 1500) => { await js(`location.hash = ${JSON.stringify(hash)}, 1`); await sleep(wait); };
await size(1280, 723);
await send("Page.navigate", { url: INDEX + "#/welcome" }); await sleep(1500);
await go("#/demo", 2000);

// ------------------------------------------------------------------ A. before Connect
const A = await J(`JSON.stringify({ ok: document.querySelector("#d-ok").disabled, okT: document.querySelector("#d-ok").firstChild.nodeValue.trim(),
  flag: document.querySelector("#d-flag").hidden, panel: document.querySelector("#d-live").textContent.replace(/\\s+/g, " ").trim(), mode: BELIVE.mode(),
  con: document.querySelector("#d-connect").firstChild.nodeValue.trim() })`);
ok("A. Run disabled before Connect", A.ok === true);
eq("A. Run says Connect first", A.okT, "Connect first");
ok("A. no SIMULATION MODE strip before Connect", A.flag === true);
eq("A. mode none", A.mode, "none");
eq("A. button says Connect board", A.con, "Connect board");
ok("A. panel: run a burst to see its waveform", /run a burst to see its waveform/i.test(A.panel), A.panel);
await js(`document.querySelector("#d-ok").click(), 1`); await sleep(300);
eq("A. clicking the disabled Run adds nothing", await js(`BELIVE.count()`), 0);

// ------------------------------------------------------------------ B. Connect
await connectSim("B"); await sleep(1500);
const B = await J(`JSON.stringify({ ok: document.querySelector("#d-ok").disabled, okT: document.querySelector("#d-ok").firstChild.nodeValue.trim(),
  flag: !document.querySelector("#d-flag").hidden && document.querySelector("#d-flag").getBoundingClientRect().height > 0, flagT: document.querySelector("#d-flag").textContent.trim(),
  board: document.querySelector("#d-flag").classList.contains("board"), panel: document.querySelector("#d-live").textContent.replace(/\\s+/g, " ").trim(), mode: BELIVE.mode() })`);
eq("B. mode sim", B.mode, "sim");
ok("B. Run enabled, says Run it", B.ok === false && B.okT === "Run it", JSON.stringify(B));
ok("B. SIMULATION MODE strip visible", B.flag && /SIMULATION MODE/.test(B.flagT) && !B.board, B.flagT);
ok("B. panel before the first run: Run a burst to see its waveform", /^Live waveform|Run a burst to see its waveform/.test(B.panel) && /Run a burst to see its waveform/.test(B.panel), B.panel);

// ------------------------------------------------------------------ C. runs through the page controls
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const inputs = [[0xA3C5, 0, 0], [0xA3C5, 4, 12], [0xA3C5, 8, 12], [0xA3C5, 12, 12], [0xA3C5, 12, 0]];
while (inputs.length < 24) { const L = rnd(17); inputs.push([rnd(65536), L, L ? rnd(33 - L) : 0]); }
const setInput = ([w, L, s]) => js(`(() => { const h = document.querySelector("#w-hex"); h.value = ${JSON.stringify(w.toString(16).toUpperCase().padStart(4, "0"))}; h.dispatchEvent(new Event("input"));
  const l = document.querySelector("#b-len"); l.value = ${L}; l.dispatchEvent(new Event("input"));
  const s = document.querySelector("#b-start"); s.value = ${s}; s.dispatchEvent(new Event("input")); return 1; })()`);
const waitIdle = async () => { for (let i = 0; i < 100; i++) { if (await js(`!BEDEMO.replaying()`)) return; await sleep(50); } };
let stepOk = true;
for (let k = 0; k < inputs.length; k++) {
  await js(`(() => { const a = document.querySelector("#rv-again"); if (a && !document.querySelector("#reveal").hidden) a.click(); return 1; })()`); await sleep(80);
  await setInput(inputs[k]);
  await js(`document.querySelector("#d-ok").click(), 1`); await sleep(150);
  await js(`(() => { const s = document.querySelector("#d-skip"); if (s && !s.hidden) s.click(); return 1; })()`);
  await waitIdle(); await sleep(150);
  const n = await js(`BELIVE.count()`), steps = await js(`(() => { const v = BEDEMO.liveViewer(); return v ? v.state().end : -1; })()`);
  if (n !== k + 1 || steps !== k + 1) { stepOk = false; notes.push(`run ${k + 1}: history ${n}, viewer steps ${steps}`); }
}
ok("C. every Run added exactly one step (24 runs)", stepOk, notes.join("; "));
// open all groups, then read every signal at every run
await js(`(() => { document.querySelectorAll('#dv .wv-gbtn[aria-expanded="false"]').forEach(b => b.click()); document.querySelectorAll('#dv .wv-gbtn[aria-expanded="false"]').forEach(b => b.click()); return 1; })()`);
await sleep(100);
eq("C. all 6 groups open", await js(`document.querySelectorAll('#dv .wv-gbtn[aria-expanded="true"]').length`), 6);
const hx = (v, w) => w === 1 ? String(v) : (v >>> 0).toString(16).toUpperCase().padStart(Math.ceil(w / 4), "0");
const expect = (w, L, s) => {
  const mask = ECC.burstMask(L, s), r = ECC.top(w, mask), e = { data_in: hx(w, 16), error_mask: hx(mask, 32), data_out: hx(r.data_out, 16),
    corrected: hx(r.corrected, 1), uncorrectable: hx(r.uncorrectable, 1), frame_tx: hx(r.frame_tx, 32), frame_rx: hx(r.frame_rx, 32) };
  for (let k = 0; k < 4; k++) { e[`cw0-3.cw${k}`] = hx(r.cw[k], 8); e[`rcw0-3.rcw${k}`] = hx(r.rcw[k], 8);
    e[`DEC${k}.syn`] = hx(r.dec[k].syn, 4); e[`DEC${k}.par_err`] = hx(r.dec[k].par, 1); e[`DEC${k}.single_err`] = hx(r.dec[k].single_err, 1); e[`DEC${k}.double_err`] = hx(r.dec[k].double_err, 1); }
  return { e, verdict: ECC.verdict(w, r) };
};
const readAt = (host, k) => J(`(() => { const v = ${host}; v.setCursor(${k} + 0.5, true); const o = {}; document.querySelectorAll('${host.includes("BEDEMO") ? "#dv" : "#lv"} .wv-v').forEach(d => o[d.dataset.sig] = d.textContent); return JSON.stringify(o); })()`);
let compared = 0, mism = [];
for (let k = 0; k < inputs.length; k++) {
  const got = await readAt("BEDEMO.liveViewer()", k), { e } = expect(...inputs[k]);
  for (const [sig, want] of Object.entries(e)) { compared++; if (got[sig] !== want) mism.push(`run ${k + 1} ${sig}: ${got[sig]} vs ${want}`); }
  if (Object.keys(got).length !== Object.keys(e).length) mism.push(`run ${k + 1}: ${Object.keys(got).length} signals shown, ${Object.keys(e).length} expected`);
}
notes.push(`Demo live viewer vs js/ecc.js: ${compared} values compared (24 runs x ${Object.keys(expect(0, 0, 0).e).length} signals), ${mism.length} mismatches`);
ok("C. every value of every run equals js/ecc.js", mism.length === 0, mism.slice(0, 10).join("; "));
const names = await J(`JSON.stringify(BELIVE.model().cases.map(c => c.name))`);
ok("C. each step is named with its input and the verdict of js/ecc.js", names.every((n, k) => n.endsWith(": " + expect(...inputs[k]).verdict)), names.slice(0, 3).join(" | "));
ok("C. the axis is the run number", await js(`/run \\d+/.test(document.querySelector("#dv-cur").textContent) && [...document.querySelectorAll("#dv .wv-tl")].every(t => /^run \\d+$/.test(t.textContent))`));
ok("C. the panel is labelled simulation", await js(`!!document.querySelector("#d-live .mtag.sim") && !document.querySelector("#d-live .mtag.board") && /Simulation/.test(document.querySelector("#d-live .lw-label").textContent)`));
ok("C. zoom and Fit work on the live viewer", await js(`(() => { document.querySelector("#dv-in").click(); const a = BEDEMO.liveViewer().state().z; document.querySelector("#dv-fit").click(); return a === 2 && BEDEMO.liveViewer().state().z === 1; })()`));

// ------------------------------------------------------------------ D. the same history on the Hardware page
await go("#/hardware?sec=live", 1800);
eq("D. Hardware shows the same number of runs", await js(`(() => { const v = BEHWPAGE.liveViewer(); return v ? v.state().end : -1; })()`), inputs.length);
await js(`(() => { document.querySelectorAll('#lv .wv-gbtn').forEach(b => b.click()); return 1; })()`); await sleep(100);
let hwM = 0, hwC = 0;
for (const k of [0, 3, inputs.length - 1]) {
  const got = await readAt("BEHWPAGE.liveViewer()", k), { e } = expect(...inputs[k]);
  for (const [sig, want] of Object.entries(e)) { hwC++; if (got[sig] !== want) hwM++; }
}
notes.push(`Hardware live viewer vs js/ecc.js: ${hwC} values compared (runs 1, 4 and ${inputs.length}), ${hwM} mismatches`);
ok("D. Hardware live viewer values equal js/ecc.js", hwM === 0 && hwC > 0, `${hwM} of ${hwC}`);
ok("D. Hardware live panel is in Part A and labelled simulation", await js(`!!document.querySelector("#hx-live .mtag.sim") && !!(document.querySelector("#hx-part-sim").compareDocumentPosition(document.querySelector("#hx-live")) & 4) && !(document.querySelector("#hx-part-board").compareDocumentPosition(document.querySelector("#hx-live")) & 4)`));

// ------------------------------------------------------------------ E. Clear (on Hardware), Replay adds nothing
await js(`document.querySelector("#lv-clear").click(), 1`); await sleep(200);
ok("E. Clear on Hardware empties the history", await js(`BELIVE.count() === 0 && /Run a burst to see its waveform/.test(document.querySelector("#hx-live").textContent)`));
await go("#/demo", 1800);
ok("E. ... and the Demo panel too", await js(`/Run a burst to see its waveform/.test(document.querySelector("#d-live").textContent) && !document.querySelector("#dv")`));
await setInput([0x1234, 3, 5]); await js(`document.querySelector("#d-ok").click(), 1`); await sleep(150);
await js(`(() => { const s = document.querySelector("#d-skip"); if (s && !s.hidden) s.click(); return 1; })()`); await waitIdle(); await sleep(200);
const rp = await js(`!document.querySelector("#d-replay").hidden`);
if (rp) { await js(`document.querySelector("#d-replay").click(), 1`); await sleep(200); await js(`document.querySelector("#d-skip").click(), 1`); await waitIdle(); await sleep(200); }
notes.push(rp ? "Replay was available (hologram running)" : "Replay not shown: no WebGL hologram in this headless window");
eq("E. Replay does not add a run", await js(`BELIVE.count()`), 1);
await js(`document.querySelector("#dv-clear").click(), 1`); await sleep(200);
eq("E. Clear on the Demo empties the history", await js(`BELIVE.count()`), 0);

// ------------------------------------------------------------------ F. mode change clears; no mixing
await setInput([0xBEEF, 2, 7]); await js(`document.querySelector("#d-ok").click(), 1`); await sleep(150);
await js(`(() => { const s = document.querySelector("#d-skip"); if (s && !s.hidden) s.click(); return 1; })()`); await waitIdle(); await sleep(300);
ok("F. a result is shown before the mode change", await js(`!document.querySelector("#reveal").hidden && BELIVE.count() === 1`));
await js(`document.querySelector("#d-connect").click(), 1`); await sleep(600);
const F = await J(`JSON.stringify({ mode: BELIVE.mode(), n: BELIVE.count(), rv: document.querySelector("#reveal").hidden, last: BEDEMO.last(), flag: document.querySelector("#d-flag").hidden,
  ok: document.querySelector("#d-ok").disabled, ans: !!document.querySelector("#d-holo .holo-result") && getComputedStyle(document.querySelector("#d-holo .holo-result")).visibility === "visible",
  panel: document.querySelector("#d-live").textContent })`);
ok("F. Disconnect: mode none, history empty, result gone, strip gone, Run disabled", F.mode === "none" && F.n === 0 && F.rv && F.last === null && F.flag && F.ok, JSON.stringify(F));
ok("F. Disconnect: no hologram answer left", !F.ans);
ok("F. a board result is refused in simulation mode", await js(`(() => { BELIVE.connect("sim"); try { BELIVE.add({ src: "board", r: {} }); return false; } catch (e) { return BELIVE.count() === 0; } })()`));
ok("F. nothing can be added when not connected", await js(`(() => { BELIVE.connect("none"); try { BELIVE.add({ src: "sim", r: {} }); return false; } catch (e) { return true; } })()`));
ok("F. the board mode strip says LIVE BOARD - EDGE Artix 7 in its own colour", await js(`(() => { BELIVE.connect("board"); const f = document.querySelector("#d-flag"), t = f.textContent, c = getComputedStyle(f).backgroundColor;
  BELIVE.connect("sim"); const c2 = getComputedStyle(f).backgroundColor; BELIVE.connect("none"); return /LIVE BOARD . EDGE Artix.7/.test(t) && c !== c2; })()`));

// ------------------------------------------------------------------ G. fit at 1280 x 723, console
await connectSim("G"); await sleep(1200);
const G = await J(`JSON.stringify({ wave: document.querySelector(".d-wave-h").getBoundingClientRect().bottom, holo: document.querySelector("#d-holo").getBoundingClientRect().bottom, vh: innerHeight, sy: scrollY })`);
ok("G. 1280x723: the live waveform heading is inside the window, below the hologram", G.sy === 0 && G.wave <= G.vh && G.wave > G.holo, JSON.stringify(G));
ok("G. no console errors", problems.length === 0, problems.join(" | "));
ws.close(); chrome.kill();

const out = [`# live_check_result.txt -- written by run_live_check.mjs (${new Date().toISOString()}). Do not edit by hand.`, ...notes, ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "live_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
process.exit(fails.length ? 1 : 0);

// since (g): Connect board opens the serial-port picker. Without a board (headless, no user gesture) it fails visibly and
// simulation starts only from the separate "Use simulation instead" button
async function connectSim(where) {
  await js(`document.querySelector("#d-connect").click(), 1`);
  for (let i = 0; i < 80 && await js(`document.querySelector("#d-err").hidden`); i++) await sleep(50);
  ok(`${where}: Connect without a board shows an error and stays disconnected (no silent simulation)`, await js(`!document.querySelector("#d-err").hidden && BELIVE.mode() === "none"`));
  await js(`document.querySelector("#d-usesim").click(), 1`);
}

