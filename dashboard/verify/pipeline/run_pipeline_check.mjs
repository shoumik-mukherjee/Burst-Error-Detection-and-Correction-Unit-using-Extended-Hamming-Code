// dashboard/verify/pipeline/run_pipeline_check.mjs -- checks the Pipeline page (js/pipeline.js) in headless Chrome.
//  A. every step of every run: each bit, syndrome, flag and verdict on screen == js/ecc.js; red bits == the burst, traced to the end
//  B. the final result (data_out, both flags, verdict) == what the Demo page shows for the same input, for every choice,
//     including "Use my Demo input" with an input set on the Demo page
//  C. Play, Pause, Step, Back, Restart, step buttons and speed at every step; fast clicking; changing the run while playing;
//     leaving the page while playing
//  D. keyboard: Space, arrows; Space on a focused button presses only that button
//  E. reduced motion: still frames, nothing plays by itself; F. phone width: nothing wider than the window
//  G. no raw HTML tag on screen, no console errors or warnings
// Writes pipeline_check_result.txt. Exit code 1 on any failure. usage: node run_pipeline_check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = pathToFileURL(join(here, "..", "..", "index.html")).href;
const shotDir = process.argv[2];
if (shotDir) mkdirSync(shotDir, { recursive: true });
const prof = mkdtempSync(join(tmpdir(), "pipecheck-"));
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
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error("page JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) + "\n" + expr.slice(0, 200)); return r.result?.result?.value; };
const J = async (expr) => JSON.parse(await js(expr));
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
const size = async (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const reduce = async (on) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "no-preference" }] });
const ready = async (sel) => { for (let i = 0; i < 100; i++) { if (await js(`!!document.querySelector(${JSON.stringify(sel)})`)) return; await sleep(100); } throw new Error("not ready: " + sel); };
const open = async (hash, wait = 500) => {
  await send("Page.navigate", { url: "about:blank" }); await sleep(80); await send("Page.navigate", { url: INDEX + hash });
  await ready(hash.startsWith("#/demo") ? "#d-ok, .rv-grid" : "#pp-panel .pr"); await sleep(wait); };
const go = async (hash, sel, wait = 900) => { await js(`location.hash = ${JSON.stringify(hash)}`); await sleep(wait); await ready(sel); };
const shot = async (name) => { if (!shotDir) return; const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shotDir, name + ".png"), Buffer.from(s.result.data, "base64")); };
const key = async (k, code) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: { " ": 32, ArrowRight: 39, ArrowLeft: 37 }[k], text: type === "keyDown" && k === " " ? " " : undefined }); };

const fails = []; let checks = 0;
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
const st = () => J(`JSON.stringify(BEPIPE.state())`);

// read the panel: per row its label, each cell row's bits (MSB first) and the classes "bad" / "fix", and the row's text
const READ = `JSON.stringify([...document.querySelectorAll("#pp-panel .pr")].map(r => ({
  l: r.querySelector(".pr-l").textContent.trim(), t: r.textContent.replace(/\\s+/g, " "),
  c: [...r.querySelectorAll(".pcells")].map(p => [...p.children].map(b => ({ v: Number(b.firstChild.textContent), bad: b.classList.contains("bad"), mis: b.classList.contains("mis"), fix: b.classList.contains("fix") })))
})))`;
const val = (cells) => cells.reduce((v, b) => v * 2 + b.v, 0) >>> 0;
const redMask = (cells) => cells.reduce((v, b) => v * 2 + (b.bad || b.mis ? 1 : 0), 0) >>> 0;
const fixMask = (cells) => cells.reduce((v, b) => v * 2 + (b.fix ? 1 : 0), 0) >>> 0;

// the expected run, from js/ecc.js in the page
const want = (data, len, start) => J(`(() => { const E = BEECC, m = E.burstMask(${len}, ${start}), r = E.top(${data}, m);
  return JSON.stringify({ data: ${data}, mask: m, r, v: E.verdict(${data}, r) }); })()`);
const DP = [3, 5, 6, 7], POSN = ["p0", "p1", "p2", "d0", "p4", "d1", "d2", "d3"];

async function checkRun(run, W) {
  const R = W.r, hit = [0, 1, 2, 3].map(k => (R.cw[k] ^ R.rcw[k]) & 255);
  for (let s = 1; s <= 9; s++) {
    await open(`#/pipeline?run=${run}&step=${s}`, 150);
    const rows = await J(READ), n = `A. run ${run} step ${s}`;
    const byL = (l) => rows.find(r => r.l === l);
    if (s === 1) {
      eq(`${n} data_in`, val(byL("data_in").c[0]), W.data);
      for (let k = 0; k < 4; k++) eq(`${n} nibble ${k}`, val(rows.find(r => r.l.startsWith(`nibble ${k}`)).c[0]), (W.data >>> (4 * k)) & 15);
    }
    if (s === 2) for (let k = 0; k < 4; k++) {
      const r = byL(`ENC${k}`), c = R.cw[k];
      eq(`${n} ENC${k} data`, val(r.c[0]), (W.data >>> (4 * k)) & 15);
      eq(`${n} ENC${k} p4 p2 p1 p0`, val(r.c[1]), (((c >> 4) & 1) << 3) | (((c >> 2) & 1) << 2) | (((c >> 1) & 1) << 1) | (c & 1));
    }
    if (s === 3 || s === 4) for (let k = 0; k < 4; k++) eq(`${n} cw${k}`, val(byL(`cw${k}`).c[0]), R.cw[k]);
    if (s === 4) eq(`${n} frame_tx`, val(byL("frame_tx").c[0]), R.frame_tx);
    if (s === 5) {
      eq(`${n} frame_tx`, val(byL("frame_tx").c[0]), R.frame_tx);
      eq(`${n} error_mask`, val(rows.find(r => r.l.includes("error_mask")).c[0]), W.mask);
      const rx = rows.find(r => r.l.includes("frame_rx"));
      eq(`${n} frame_rx`, val(rx.c[0]), R.frame_rx);
      eq(`${n} red bits of frame_rx == error_mask`, redMask(rx.c[0]), W.mask);
    }
    if (s === 6) {
      eq(`${n} red bits of frame_rx`, redMask(byL("frame_rx").c[0]), W.mask);
      for (let k = 0; k < 4; k++) { const r = byL(`rcw${k}`);
        eq(`${n} rcw${k}`, val(r.c[0]), R.rcw[k]); eq(`${n} rcw${k} red == bits the burst flipped`, redMask(r.c[0]), hit[k]);
        ok(`${n} rcw${k} wrong count`, r.t.includes(`${hit[k].toString(2).split("1").length - 1} wrong`), r.t); }
    }
    if (s === 7) for (let k = 0; k < 4; k++) { const r = byL(`DEC${k}`), d = R.dec[k];
      eq(`${n} DEC${k} rcw`, val(r.c[0]), R.rcw[k]); eq(`${n} DEC${k} red`, redMask(r.c[0]), hit[k]);
      ok(`${n} DEC${k} syn and par_err`, r.t.includes(`s4 s2 s1 = ${(d.syn >> 2) & 1}${(d.syn >> 1) & 1}${d.syn & 1} → syn ${d.syn}`) && r.t.includes(`par_err ${d.par}`), r.t); }
    if (s === 8) for (let k = 0; k < 4; k++) { const r = byL(`DEC${k}`), d = R.dec[k], good = (W.data >>> (4 * k)) & 15;
      eq(`${n} DEC${k} data`, val(r.c[0]), d.data);
      eq(`${n} DEC${k} red == wrong data bits`, redMask(r.c[0]), (d.data ^ good) & 15);
      const flipped = d.single_err && DP.includes(d.syn) && ((hit[k] >> d.syn) & 1) ? 1 << DP.indexOf(d.syn) : 0;
      eq(`${n} DEC${k} gold == data bit flipped back`, fixMask(r.c[0]), flipped);
      const act = d.double_err ? "two errors: detect only" : !d.single_err ? "no error seen" : DP.includes(d.syn) ? `flips data bit d${DP.indexOf(d.syn)} (position ${d.syn})` : `position ${d.syn} is check bit ${POSN[d.syn]}, so no data bit is changed`;
      ok(`${n} DEC${k} action`, r.t.includes(act), r.t);
      ok(`${n} DEC${k} flags`, r.t.includes(`single_err ${d.single_err} · double_err ${d.double_err}`), r.t); }
    if (s === 9) {
      const o = byL("data_out");
      eq(`${n} data_out`, val(o.c[0]), R.data_out);
      eq(`${n} data_out red == bits that differ from data_in`, redMask(o.c[0]), (R.data_out ^ W.data) & 0xFFFF);
      const f = await J(`JSON.stringify({ v: document.querySelector("#pp-verdict").textContent, t: document.querySelector(".pr-flags").textContent.replace(/\\s+/g, " ") })`);
      eq(`${n} verdict`, f.v, W.v);
      ok(`${n} flags`, f.t.includes(`corrected = ${R.corrected}`) && f.t.includes(`uncorrectable = ${R.uncorrectable}`), f.t);
    }
    const cap = await js(`document.querySelector("#pp-cap").textContent`);
    ok(`${n} caption names the step`, cap.includes(`${s}/9`), cap);
    ok(`${n} one active block`, await js(`document.querySelectorAll(".pp-blk.on").length >= 1`));
  }
}

// ------------------------------------------------------------------ A. values, every run, every step
await reduce(false); await size(1280, 800);
const RUNS = [["0", 0], ["4", 4], ["8", 8], ["12", 12]];
await open("#/pipeline", 200);
const final = {};
for (const [run, len] of RUNS) { const W = await want(0xA3C5, len, 12); await checkRun(run, W); final[run] = W; }

// ------------------------------------------------------------------ B. same final result as the Demo page
const demoRead = `JSON.stringify({ v: document.querySelector(".rv-verdict").textContent.trim(),
  out: (document.querySelector("#rv-name").textContent.match(/data_out = (0x[0-9A-F]{4})/) || [])[1],
  flags: [...document.querySelectorAll(".io-row")].find(r => r.textContent.includes("corrected")).textContent.replace(/\\s+/g, " ") })`;
const pipeRead = `JSON.stringify({ v: document.querySelector("#pp-verdict").textContent.trim(), s: BEPIPE.state() })`;
const hx4 = (v) => "0x" + v.toString(16).toUpperCase().padStart(4, "0");
for (const [run, , ex] of [["0", 0, 0], ["4", 4, 1], ["8", 8, 2], ["12", 12, 3]]) {
  await open(`#/demo?ex=${ex}&run=1`, 300); await ready(".rv-verdict"); await sleep(300);
  const d = await J(demoRead);
  await open(`#/pipeline?run=${run}&step=9`, 200);
  const p = await J(pipeRead);
  eq(`B. ${run}: verdict == Demo`, p.v, d.v); eq(`B. ${run}: data_out == Demo`, hx4(p.s.data_out), d.out);
  ok(`B. ${run}: flags == Demo`, d.flags.includes(`corrected ${p.s.corrected}`) || d.flags.includes(`corrected = ${p.s.corrected}`) || d.flags.replace(/[^01]/g, "") === `${p.s.corrected}${p.s.uncorrectable}`, d.flags + " vs " + JSON.stringify(p.s));
}
// "Use my Demo input": set 0x1234, a 7-bit burst at bit 3 on the Demo page, run it there, then step the Pipeline through it
await open("#/demo", 300);
await js(`document.querySelector("#d-connect").click()`);   // since (f2): Run stays disabled until Connect; since (g): no board -> error
for (let i = 0; i < 80 && await js(`document.querySelector("#d-err").hidden`); i++) await sleep(50);
ok("Use my Demo input: Connect without a board shows an error, no silent simulation", await js(`!document.querySelector("#d-err").hidden && BELIVE.mode() === "none"`));
await js(`document.querySelector("#d-usesim").click()`); await sleep(300);
await js(`(() => { const h = document.querySelector("#w-hex"); h.value = "1234"; h.dispatchEvent(new Event("input", { bubbles: true }));
  const set = (s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }; set("#b-len", 7); set("#b-start", 3);
  document.querySelector("#d-ok").click(); return 1; })()`);
for (let i = 0; i < 120 && !(await js(`!!document.querySelector(".rv-verdict")`)); i++) await sleep(100);
await sleep(400);
const dd = await J(demoRead);
await go("#/pipeline", "#pp-panel .pr");
await js(`document.querySelector('[data-run="demo"]').click()`); await sleep(100);
const Wd = await want(0x1234, 7, 3);
const pd = { s: await st() };
eq("B. demo input: data_in", pd.s.data_in, 0x1234);
eq("B. demo input: verdict == Demo", pd.s.verdict, dd.v); eq("B. demo input: data_out == Demo", hx4(pd.s.data_out), dd.out);
eq("B. demo input: data_out == ecc.js", pd.s.data_out, Wd.r.data_out);
ok("B. demo input: run line", (await js(`document.querySelector("#pp-run").textContent`)).includes("0x1234"));
for (let s = 1; s <= 9; s++) { await js(`document.querySelectorAll(".pp-prog button")[${s - 1}].click()`); await sleep(40); }
const pd9 = await J(READ);
eq("B. demo input: step 9 data_out cells", val(pd9.find(r => r.l === "data_out").c[0]), Wd.r.data_out);

// ------------------------------------------------------------------ C. controls at every step
await open("#/pipeline?run=4", 300);
let s0 = await st();
eq("C. opens paused on step 1", [s0.step, s0.playing], [1, false]);
ok("C. step 1 shown complete before Play", await js(`getComputedStyle(document.querySelector("#pp-panel .nw")).opacity === "1"`));
for (let s = 1; s <= 9; s++) {
  await js(`document.querySelector("#pp-step").click()`); await sleep(30);
  const a = await st();
  if (s < 9) eq(`C. Step from ${s}`, [a.step, a.playing], [s + 1, false]); else eq("C. Step at 9 goes to the end", [a.step, a.T >= a.total - 1e-3], [9, true]);
}
eq("C. at the end Play says Replay", await js(`document.querySelector("#pp-play").firstChild.textContent`), "Replay");
for (let s = 9; s >= 1; s--) {
  await js(`document.querySelector("#pp-back").click()`); await sleep(30);
  eq(`C. Back from ${s}`, (await st()).step, Math.max(1, s - 1));
}
for (let s = 1; s <= 9; s++) {
  await js(`document.querySelectorAll(".pp-prog button")[${s - 1}].click()`); await sleep(30);
  const a = await st(); eq(`C. step button ${s}`, [a.step, a.playing], [s, false]);
  // Play and Pause at this step
  await js(`document.querySelector("#pp-play").click()`); await sleep(350);
  const b = await st(); ok(`C. Play runs at step ${s}`, b.playing && b.T > a.T || (s === 9 && b.T > a.T - 1), JSON.stringify([a.T, b.T, b.playing]));
  if (s < 9) { await js(`document.querySelector("#pp-play").click()`); const c1 = await st(); await sleep(300); const c2 = await st();
    ok(`C. Pause holds at step ${s}`, !c2.playing && c1.T === c2.T, JSON.stringify([c1.T, c2.T])); }
  else { const c = await st(); ok("C. Play at the end of step 9 stops at the end", !c.playing && c.T >= c.total - 1e-3, JSON.stringify(c)); }
}
// speed: time moved over the same wait at 0.5x, 1x, 2x
const rate = async (sp) => { await js(`if (BEPIPE.state().playing) document.querySelector("#pp-play").click(); document.querySelectorAll(".pp-prog button")[1].click(); document.querySelector('.pp-speed [data-s="${sp}"]').click(); document.querySelector("#pp-play").click()`);
  const a = await st(); await sleep(1000); const b = await st(); await js(`document.querySelector("#pp-play").click()`); return b.T - a.T; };
const r05 = await rate(0.5), r1 = await rate(1), r2 = await rate(2);
ok("C. speed 0.5x < 1x < 2x", r05 < r1 && r1 < r2 && r2 / r05 > 2.5, JSON.stringify([r05, r1, r2]));
eq("C. speed button pressed", await js(`document.querySelector('.pp-speed [aria-pressed="true"]').dataset.s`), "2");
await js(`document.querySelector('.pp-speed [data-s="1"]').click()`);
// Restart: step 1 from its start, playing
await js(`document.querySelectorAll(".pp-prog button")[6].click(); document.querySelector("#pp-restart").click()`); await sleep(100);
const rs = await st(); ok("C. Restart: step 1, playing", rs.step === 1 && rs.playing && rs.T < 1, JSON.stringify(rs));
// fast clicking: 120 random presses, then the state is still sane
await js(`(() => { const b = ["#pp-play", "#pp-step", "#pp-back", "#pp-restart"].map(s => document.querySelector(s)), p = [...document.querySelectorAll(".pp-prog button, .pp-speed button, .pp-choose button")];
  let x = 7; const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 120; i++) (i % 3 ? b[rnd(4)] : p[rnd(p.length)]).click(); return 1; })()`);
await sleep(400);
const fc = await st();
ok("C. fast clicking: state in range", fc.step >= 1 && fc.step <= 9 && fc.T >= 0 && fc.T <= fc.total, JSON.stringify(fc));
ok("C. fast clicking: caption matches step", (await js(`document.querySelector(".pp-cap-h").textContent`)).startsWith(`${fc.step}/9`));
eq("C. fast clicking: one step button current", await js(`document.querySelectorAll('.pp-prog button[aria-current="step"]').length`), 1);
// change the run while playing: keeps playing and the step, values switch
await js(`document.querySelector('[data-run="4"]').click(); document.querySelectorAll(".pp-prog button")[7].click(); if (!BEPIPE.state().playing) document.querySelector("#pp-play").click()`);
await sleep(150);
const m1 = await st();
await js(`document.querySelector('[data-run="12"]').click()`); await sleep(60);
const m2 = await st();
ok("C. new run mid-play: still playing, same step, new run", m2.playing && m2.step === m1.step && m2.run === "12", JSON.stringify([m1, m2]));
eq("C. new run mid-play: values of the 12-bit run", [m2.data_out, m2.verdict], [final["12"].r.data_out, final["12"].v]);
eq("C. new run mid-play: one run pressed", await js(`[...document.querySelectorAll('.pp-choose [aria-pressed="true"]')].map(b => b.dataset.run).join()`), "12");
// leave the page while playing, come back
await js(`location.hash = "#/how"`); await sleep(1500);
ok("C. leaving: the Pipeline stopped", !(await js(`BEPIPE.state().playing`)));
await go("#/pipeline", "#pp-panel .pr", 900);
const back = await st(); eq("C. coming back: paused on step 1", [back.step, back.playing], [1, false]);

// ------------------------------------------------------------------ D. keyboard
await open("#/pipeline?run=4", 300);
await js(`document.activeElement && document.activeElement.blur()`);
await key(" ", "Space"); await sleep(200); ok("D. Space plays", (await st()).playing);
await key(" ", "Space"); await sleep(50); ok("D. Space pauses", !(await st()).playing);
const k0 = (await st()).step;
await key("ArrowRight", "ArrowRight"); await sleep(50); eq("D. Right steps forward", (await st()).step, k0 + 1);
await key("ArrowLeft", "ArrowLeft"); await sleep(50); eq("D. Left steps back", (await st()).step, k0);
await js(`document.querySelector("#pp-play").focus()`);
await key(" ", "Space"); await sleep(200);
ok("D. Space on the focused Play button: plays once (no double toggle)", (await st()).playing);
await key(" ", "Space"); await sleep(50);
ok("D. and pauses again", !(await st()).playing);
eq("D. Tab order reaches every control", await js(`[...document.querySelectorAll(".pp-choose button, .pp-ctl button, .pp-prog button")].every(b => b.tabIndex >= 0)`), true);

// ------------------------------------------------------------------ E. reduced motion
await reduce(true);
await open("#/pipeline?run=8", 300);
await sleep(800);
const rm = await st(); eq("E. reduced motion: nothing plays by itself", [rm.step, rm.playing, rm.T], [1, false, 0]);
await js(`document.querySelector("#pp-step").click()`); await sleep(50);
ok("E. reduced motion: a step is a still, finished frame", await js(`[...document.querySelectorAll("#pp-panel .nw")].every(e => getComputedStyle(e).opacity === "1")`));
await js(`document.querySelector("#pp-restart").click()`); await sleep(400);
ok("E. reduced motion: Restart does not start playing", !(await st()).playing);
await reduce(false);

// ------------------------------------------------------------------ F. phone width, every step
await size(390, 844);
for (let s = 1; s <= 9; s++) {
  await open(`#/pipeline?run=12&step=${s}`, 200);
  const w = await J(`JSON.stringify({ sw: document.documentElement.scrollWidth, iw: innerWidth,
    wide: [...document.querySelectorAll(".pp *")].filter(e => { const r = e.getBoundingClientRect(); return r.width && !e.classList.contains("pulse") && (r.right > innerWidth + 1 || r.left < -1); }).map(e => e.className).slice(0, 4) })`);
  ok(`F. phone step ${s}: nothing wider than the window`, w.sw <= w.iw && w.wide.length === 0, JSON.stringify(w));
  if (s === 9 || s === 5) await shot(`phone-step${s}`);
}
await size(1280, 800);

// ------------------------------------------------------------------ H. true cause of every wrong output bit, lengths 1-16 at every start
// The truth is worked out here from the raw signals, not from the decoder's flags: output bit b of decoder k comes from codeword
// position pos = 3, 5, 6, 7 (rtl/hamming_dec.v:38-41). hit = the burst changed rcw[pos]; changed = the decoder's output differs from rcw[pos].
//   wrong & hit & !changed -> "burst, frame bit 4*pos+k";  wrong & !hit & changed -> "flipped by the decoder";  right & hit & changed -> "repaired"
await open("#/pipeline", 200);
const H = await J(`(() => { const E = BEECC, DP = [3, 5, 6, 7], out = { cases: 0, bits: 0, mis: 0, burst: 0, fixed: 0, bad: [] };
  const box = document.createElement("div"); box.style.display = "none"; document.body.appendChild(box);
  for (const data of [0xA3C5, 0x0000, 0xFFFF, 0x5C3A]) for (let len = 1; len <= 16; len++) for (let st = 0; st <= 32 - len; st++) {
    const m = E.burstMask(len, st), r = E.top(data, m); out.cases++;
    const pc = BEPIPE.causes(data, len, st);
    const dc = [0, 1, 2, 3].map(k => BEDEMO.causes(data, r, k));
    // what the page draws: step 8 (each decoder's 4 data bits) and step 9 (data_out), parsed from the real panel HTML
    box.innerHTML = BEPIPE.panelFor(data, len, st, 8);
    const s8 = [...box.querySelectorAll(".pr-out .pcells")].map(p => [...p.children].map(c => [c.classList.contains("bad") ? "bad" : c.classList.contains("mis") ? "mis" : c.classList.contains("fix") ? "fix" : "", (c.querySelector("small") || {}).textContent || ""]));
    const notes8 = [...box.querySelectorAll(".pr")].map(p => p.textContent);
    box.innerHTML = BEPIPE.panelFor(data, len, st, 9);
    const o = [...box.querySelectorAll(".pr")].find(p => p.querySelector(".pr-l").textContent.trim() === "data_out");
    const s9 = [...o.querySelector(".pcells").children].map(c => [c.classList.contains("bad") ? "bad" : c.classList.contains("mis") ? "mis" : c.classList.contains("fix") ? "fix" : "", (c.querySelector("small") || {}).textContent || ""]);
    for (let k = 0; k < 4; k++) for (let b = 3; b >= 0; b--) {
      out.bits++;
      const pos = DP[b], outBit = (r.dec[k].data >> b) & 1, rcwBit = (r.rcw[k] >> pos) & 1, want = (data >> (4 * k + b)) & 1;
      const hit = ((r.cw[k] ^ r.rcw[k]) >> pos) & 1, changed = outBit !== rcwBit, wrong = outBit !== want;
      let truth = null;
      if (wrong && hit && !changed) { truth = ["bad", "f" + (4 * pos + k)]; out.burst++; }
      else if (wrong && !hit && changed) { truth = ["mis", "dec"]; out.mis++; }
      else if (!wrong && hit && changed) { truth = ["fix", "fixed"]; out.fixed++; }
      else if (wrong) truth = ["??", ""];
      const tag = data.toString(16) + " len " + len + " start " + st + " DEC" + k + " d" + b;
      const got = pc[k][b];
      if (JSON.stringify(got) !== JSON.stringify(truth)) out.bad.push(tag + ": Pipeline cause " + JSON.stringify(got) + ", true " + JSON.stringify(truth));
      const gotDemo = dc[k][3 - b], wantDemo = !wrong ? null : hit ? "d" + b + " hit by the burst (frame bit " + (4 * pos + k) + ")" : "d" + b + " flipped by the decoder";
      if (gotDemo !== wantDemo) out.bad.push(tag + ": Demo cause " + gotDemo + ", true " + wantDemo);
      const want8 = truth ? truth : ["", "d" + b], g8 = s8[k][3 - b];
      if (JSON.stringify(g8) !== JSON.stringify(want8)) out.bad.push(tag + ": step 8 cell " + JSON.stringify(g8) + ", true " + JSON.stringify(want8));
      const g9 = s9[15 - (4 * k + b)], want9 = truth ? truth : ["", ""];
      if (JSON.stringify(g9) !== JSON.stringify(want9)) out.bad.push(tag + ": step 9 cell " + JSON.stringify(g9) + ", true " + JSON.stringify(want9));
      if (truth && truth[0] === "mis" && !notes8[k].includes("d" + b + " flipped by the decoder")) out.bad.push(tag + ": step 8 note lacks 'flipped by the decoder'");
      if (truth && truth[0] === "mis" && g8[0] === "fix") out.bad.push(tag + ": decoder-flipped bit shown as repaired");
    }
  }
  box.remove(); out.bad = out.bad.slice(0, 10); return JSON.stringify(out); })()`);
ok(`H. every output bit shows its true cause: ${H.cases} cases (4 words x lengths 1-16 x every start), ${H.bits} bits; ${H.burst} burst, ${H.mis} decoder-flipped, ${H.fixed} repaired`, H.bad.length === 0, H.bad.join(" | "));
ok("H. the test does meet miscorrections", H.mis > 0 && H.burst > 0 && H.fixed > 0, JSON.stringify(H));
console.log(`H: ${H.cases} cases, ${H.bits} output bits: ${H.burst} wrong by the burst, ${H.mis} flipped by the decoder, ${H.fixed} repaired, ${H.bad.length} mismatches`);
// on screen: the 12-bit burst at bit 0 through the Demo and the Pipeline
await open("#/demo", 300);
await js(`document.querySelector("#d-connect").click()`);   // since (f2): Run stays disabled until Connect; since (g): no board -> error
for (let i = 0; i < 80 && await js(`document.querySelector("#d-err").hidden`); i++) await sleep(50);
ok("12-bit burst at bit 0: Connect without a board shows an error, no silent simulation", await js(`!document.querySelector("#d-err").hidden && BELIVE.mode() === "none"`));
await js(`document.querySelector("#d-usesim").click()`); await sleep(300);
await js(`(() => { const set = (s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }; set("#b-len", 12); set("#b-start", 0); document.querySelector("#d-ok").click(); return 1; })()`);
for (let i = 0; i < 120 && !(await js(`!!document.querySelector("#rv-more")`)); i++) await sleep(100);
await js(`document.querySelector("#rv-more").click()`); await sleep(300);
const dtx = await js(`document.querySelector("#rv-details").innerText`);
ok("H. Demo details, 12-bit at bit 0: d0 flipped by the decoder in all 4", (dtx.match(/d0 flipped by the decoder/g) || []).length === 4, dtx);
await go("#/pipeline", "#pp-panel .pr");
await js(`document.querySelector('[data-run="demo"]').click(); document.querySelectorAll(".pp-prog button")[7].click()`); await sleep(100);
const p8 = await js(`document.querySelector("#pp-panel").innerText`);
ok("H. Pipeline step 8, 12-bit at bit 0: 4 notes 'd0 flipped by the decoder', no repaired bit", (p8.match(/d0 flipped by the decoder/g) || []).length === 4 && (await js(`document.querySelectorAll("#pp-panel .b.fix").length`)) === 0 && (await js(`document.querySelectorAll("#pp-panel .b.mis").length`)) === 4, p8);
await shot("miscorrection-step8");

// ------------------------------------------------------------------ G. raw tags, SIMULATION MODE, notes, console
const rawHits = [];
for (const run of ["0", "4", "8", "12", "demo"]) for (let s = 1; s <= 9; s++) {
  await open(`#/pipeline?run=${run}&step=${s}`, 60);
  const t = await js(`document.body.innerText`); const m = t.match(/<\/?[a-zA-Z][a-zA-Z0-9]*(\s[^<>]*)?>/);
  if (m) rawHits.push(`${run}/${s}: ${m[0]}`);
}
eq("G. no raw HTML tag visible (45 states)", rawHits, []);
const body = await js(`document.body.innerText`);
ok("G. SIMULATION MODE visible", await js(`(() => { const f = document.querySelector(".pp .sim-flag"); const r = f.getBoundingClientRect(); return r.height > 0 && getComputedStyle(f).visibility === "visible" && /SIMULATION MODE/.test(f.textContent); })()`));
ok("G. note: signal path, no clock", body.includes("Steps show the signal path. The real logic has no clock"));
ok("G. no cycle counts on the page", !/\bcycles?\b/i.test(body.replace(/No cycle counts/i, "")), body.match(/.{30}cycle.{30}/i)?.[0]);
eq("G. console errors and warnings", problems, []);

const lines = [`# pipeline_check_result.txt -- written by run_pipeline_check.mjs (${new Date().toISOString()}). Do not edit by hand.`,
  ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "pipeline_check_result.txt"), lines.join("\n") + "\n");
console.log(lines.slice(1).join("\n"));
chrome.kill();
process.exit(fails.length ? 1 : 0);
