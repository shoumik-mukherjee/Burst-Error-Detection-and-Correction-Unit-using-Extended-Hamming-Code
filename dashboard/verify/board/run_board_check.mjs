// dashboard/verify/board/run_board_check.mjs -- checks the board link of the dashboard (js/board.js, js/demo.js, Hardware).
//  1. Node: js/board.js builds exactly the frames of board/uart_frames.txt (Vivado xsim of the UART wrapper) and decodes
//     every recorded reply to the values js/ecc.js gives (and the ping / error replies to their meaning); broken replies
//     (empty, half, bad checksum, wrong marker, too long, flag bits 7..3) are refused with a reason.
//  2. Browser, headless Chrome, with the PLUMBING-TEST stub serial_stub.js replaying those real xsim reply bytes:
//     no Web Serial -> "Use Chrome or Edge"; picker cancelled, port busy, no reply, bad checksum, wrong ping -> an error,
//     no board mode, no answer, a separate "Use simulation instead" (and no silent simulation); a good ping -> board
//     mode labelled PLUMBING TEST (never "measured on the board" / LIVE BOARD); the 4 demo runs show the replayed values,
//     the model next to them and MATCH; a altered reply shows MISMATCH; no reply / half reply / bad checksum during a run
//     -> an error, no result, nothing added; the long test over the 392 xsim sweep frames of lengths 1-16 (stub table),
//     counts and the log; the Hardware tab Part B; unplugging; the real page never loads the stub.
// Writes board_check_result.txt next to this file. Exit code 1 on any failure.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, statSync, copyFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DASH = join(here, "..", ".."), ROOT = join(DASH, "..");
const INDEX = pathToFileURL(join(DASH, "index.html")).href;
const req = createRequire(import.meta.url);
const E = req(join(DASH, "js", "ecc.js"));
const BB = req(join(DASH, "js", "board.js"));
const fails = []; let checks = 0; const notes = [];
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

// ------------------------------------------------------------------ 0. the copy of the xsim frames
copyFileSync(join(ROOT, "board", "uart_frames.txt"), join(here, "uart_frames.txt"));
const FR = readFileSync(join(here, "uart_frames.txt"), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith("CHECK"));
const rows = FR.map((l) => { const p = l.split(" | ");
  const bytes = (k) => (p.find((x) => x.startsWith(k + " ")) || (k + " ")).slice(k.length + 1).trim().split(/\s+/).filter(Boolean).map((h) => parseInt(h, 16));
  return { test: p[0], info: p[1], tx: bytes("TX"), rx: bytes("RX"), exp: bytes("EXP"), res: p[p.length - 1].trim() }; });
ok("0. board/uart_frames.txt: every exchange OK in xsim", rows.length > 500 && rows.every((r) => r.res === "OK"), `${rows.length} rows`);
const hex = BB.hex;

// ------------------------------------------------------------------ 1. encoder and parser vs the xsim frames
let nEnc = 0, nPar = 0;
for (const r of rows) {
  const m = /^cmd=(0[12]) data=([0-9a-f]{4}) mask=([0-9a-f]{8})$/.exec(r.info);
  if (!m) continue;
  const cmd = +m[1], d = parseInt(m[2], 16), k = parseInt(m[3], 16) >>> 0;
  nEnc++; ok(`1. frame ${r.test} ${r.info}`, hex(BB.frame(cmd, d, k)) === hex(r.tx), `${hex(BB.frame(cmd, d, k))} vs ${hex(r.tx)}`);
  const p = BB.parse(cmd, r.rx), x = E.top(d, k);
  nPar++;
  let good = p.ok && p.data_out === x.data_out && p.corrected === x.corrected && p.uncorrectable === x.uncorrectable && p.copyDiffers === 0;
  if (cmd === 2) good = good && hex(p.cw) === hex(x.cw) && p.frame_tx === x.frame_tx && p.frame_rx === x.frame_rx && hex(p.rcw) === hex(x.rcw) &&
    [0, 1, 2, 3].every((j) => p.se[j] === x.dec[j].single_err && p.de[j] === x.dec[j].double_err);
  ok(`1. parse ${r.test} ${r.info}`, good, JSON.stringify(p));
}
const pings = rows.filter((r) => r.info === "cmd=00" || /^ping/.test(r.info));
for (const r of pings) {
  if (!r.rx.length) { ok(`1. ${r.test}: no reply parses as "no reply"`, !BB.parse(0, r.rx).ok && /no reply/.test(BB.parse(0, r.rx).err)); continue; }
  ok(`1. ${r.test}: ping frame`, hex(BB.frame(0)) === hex(r.tx.slice(-3))); ok(`1. ${r.test}: ping reply accepted`, BB.parse(0, r.rx).ok);
}
const bad = rows.find((r) => r.test === "3-badchk"), unk = rows.find((r) => r.test === "4-unknown");
ok("1. bad-checksum reply: status 01, refused", BB.parse(1, bad.rx).status === 1 && !BB.parse(1, bad.rx).ok && /bad checksum/.test(BB.parse(1, bad.rx).err));
ok("1. bad-checksum reply to a cmd 02 frame is 6 bytes too", BB.parse(2, bad.rx).status === 1);
ok("1. unknown-command reply: status 02, refused", BB.parse(1, unk.rx).status === 2 && /unknown command/.test(BB.parse(1, unk.rx).err));
const R12 = rows.find((r) => r.test === "2-demo-12" && r.info.startsWith("cmd=02")).rx;
const broken = [["empty", [], /no reply/], ["half", R12.slice(0, 10), /half reply/], ["bad checksum", [...R12.slice(0, 22), R12[22] ^ 1], /bad checksum/],
  ["wrong marker", [0x5B, ...R12.slice(1)], /starts with/], ["too long", [...R12, 0], /24 bytes/],
  ["flag bits 7..3", (() => { const b = R12.slice(); b[4] |= 0x08; b[22] = BB.sum8(b, 1, 22); return b; })(), /bits 7..3/],
  ["wrong ping", [0x5A, 0, 0x42, 0x45, 2, 0x89], /wrong ping/]];
for (const [n, b, re] of broken) { const p = BB.parse(n === "wrong ping" ? 0 : 2, b); ok(`1. broken reply (${n}) refused with its reason`, !p.ok && re.test(p.err), JSON.stringify(p.err)); }
ok("1. ping frame A5 00 00, run frame of the CLAUDE.md example A5 01 A3 C5 00 FF F0 00 58", hex(BB.frame(0)) === "a5 00 00" && hex(BB.frame(1, 0xA3C5, 0x00FFF000)) === "a5 01 a3 c5 00 ff f0 00 58");
notes.push(`1: ${nEnc} frames built, ${nPar} replies parsed, against board/uart_frames.txt`);

// ------------------------------------------------------------------ 2. browser with the plumbing-test stub
const table = {};
for (const r of rows) if (r.rx.length && hex(r.rx) === hex(r.exp)) { const t = hex(r.tx.slice(r.tx.indexOf(0xA5))); if (!(t in table)) table[t] = hex(r.rx); }   // key from the marker: the junk test sends 4 bytes first
const STUB = `window.__XSIM_REPLIES = ${JSON.stringify(table)};\n` + readFileSync(join(here, "serial_stub.js"), "utf8");
const NOSERIAL = `Object.defineProperty(Navigator.prototype, "serial", { get: () => undefined, configurable: true });`;

const prof = mkdtempSync(join(tmpdir(), "boardcheck-")), port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--window-size=1280,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); let problems = [];
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push(m.params.args.map((a) => a.value || a.description).join(" ")); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(e.slice(0, 80) + ": " + JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
const J = async (e) => JSON.parse(await js(e));
await send("Runtime.enable"); await send("Page.enable");
let injected = null;
async function load(script, hash = "#/demo") {
  if (injected) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected });
  injected = script ? (await send("Page.addScriptToEvaluateOnNewDocument", { source: script })).result.identifier : null;
  await send("Page.navigate", { url: "about:blank" }); await sleep(200);
  await send("Page.navigate", { url: INDEX + hash }); await sleep(1800);
}
const until = async (cond, ms = 4000) => { for (let t = 0; t < ms; t += 50) { if (await js(cond)) return true; await sleep(50); } return false; };
const state = () => J(`JSON.stringify({ mode: BELIVE.mode(), err: !document.querySelector("#d-err").hidden, errT: document.querySelector("#d-err-t").textContent,
  errD: document.querySelector("#d-err-d").textContent, sim: !document.querySelector("#d-usesim").hidden, retry: !document.querySelector("#d-retry").hidden,
  flag: !document.querySelector("#d-flag").hidden, flagT: document.querySelector("#d-flag").textContent.trim(), reveal: !document.querySelector("#reveal").hidden,
  holo: BEDEMO.holo() && BEDEMO.holo().ok ? BEDEMO.holo().state() : "none", runs: BELIVE.count(), con: document.querySelector("#d-connect").firstChild.nodeValue.trim(),
  body: document.body.innerText })`);
const clickConnect = async () => { await js(`document.querySelector("#d-connect").click(), 1`); await until(`!document.querySelector("#d-connect").disabled`); await sleep(150); };
const MEAS = /measured on the board|LIVE BOARD/i;

// 2a. no Web Serial
await load(NOSERIAL);
await clickConnect();
let s = await state();
ok("2a. no Web Serial: error says Use Chrome or Edge", s.err && /Use Chrome or Edge/.test(s.errT + s.errD), s.errT + " / " + s.errD);
ok("2a. no Web Serial: not connected, no strip, no answer, no hologram", s.mode === "none" && !s.flag && !s.reveal && (s.holo === "off" || s.holo === "none"), JSON.stringify({ ...s, body: "" }));
ok("2a. no Web Serial: Use simulation instead offered, no Try again", s.sim && !s.retry);
notes.push(`2: hologram in this headless window: ${s.holo === "none" ? "not available (no WebGL): hologram states not checked" : "available"}`);

// 2b-2f. connect failures with the stub
await load(STUB);
ok("2b. the stub is a plumbing test (navigator.serial.__plumbingTest)", await js(`navigator.serial.__plumbingTest === true && BEBOARD.kind() === "plumbing"`));
const fail = [["noport", /No serial port chosen/], ["openfail", /could not be opened/], ["noreply", /did not answer the ping[\s\S]*no reply/], ["badchk", /did not answer the ping[\s\S]*bad checksum/], ["wrongping", /did not answer the ping[\s\S]*wrong ping reply/]];
for (const [mode, re] of fail) {
  await js(`__stub.mode = "${mode}", 1`);
  await clickConnect();
  s = await state();
  ok(`2b. ${mode}: error shown`, s.err && re.test(s.errT + " " + s.errD), s.errT + " / " + s.errD);
  ok(`2b. ${mode}: not connected, no strip, no answer, no hologram, no runs`, s.mode === "none" && !s.flag && !s.reveal && (s.holo === "off" || s.holo === "none") && s.runs === 0, JSON.stringify({ ...s, body: "" }));
  ok(`2b. ${mode}: Use simulation instead and Try again offered; still says Connect board`, s.sim && s.retry && s.con === "Connect board");
  ok(`2b. ${mode}: the page never says measured on the board`, !MEAS.test(s.body));
}
ok("2b. after a failed ping the port is closed again", await js(`__stub.closed >= 3`));
await js(`__stub.mode = "normal", 1`);
await js(`document.querySelector("#d-usesim").click(), 1`); await sleep(400);
s = await state();
ok("2c. Use simulation instead: SIMULATION MODE, only by that click", s.mode === "sim" && s.flag && /SIMULATION MODE/.test(s.flagT) && !s.err, s.flagT);
await clickConnect();                                                   // Disconnect
ok("2c. Disconnect from simulation: mode none", (await state()).mode === "none");

// 2d. good ping: board mode, labelled plumbing test
await clickConnect();
s = await state();
ok("2d. good ping: board mode", s.mode === "board" && !s.err, JSON.stringify({ ...s, body: "" }));
ok("2d. the port opened at 115200 8N1, no flow control", await js(`JSON.stringify(__stub.opened) === JSON.stringify({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none", flowControl: "none" })`));
ok("2d. ping frame sent: a5 00 00", await js(`__stub.writes[__stub.writes.length - 1] === "a5 00 00"`));
ok("2d. strip says PLUMBING TEST, not LIVE BOARD", /PLUMBING TEST/.test(s.flagT) && !/LIVE BOARD/.test(s.flagT), s.flagT);
ok("2d. the page never says measured on the board", !MEAS.test(s.body));
ok("2d. note shows the ping bytes", /a5 00 00[\s\S]*5a 00 42 45 01 88/.test(s.body));
ok("2d. long test panel shown in board mode", await js(`!document.querySelector("#d-long").hidden && /7,840 cases/.test(document.querySelector("#d-long-s").textContent)`));

// 2e. the four demo runs (command 02)
async function runEx(i) {
  await js(`document.querySelector('[data-ex="${i}"]').click(), 1`); await sleep(100);
  const n0 = await js(`__stub.writes.length`);
  await js(`document.querySelector("#d-ok").click(), 1`);
  await until(`__stub.writes.length > ${n0} && !BEDEMO.boardBusy()`);
  await sleep(100);
  await js(`(() => { const s = document.querySelector("#d-skip"); if (s && !s.hidden) s.click(); return 1; })()`);
  await until(`!document.querySelector("#reveal").hidden || !document.querySelector("#d-err").hidden`); await sleep(900);
  return J(`JSON.stringify({ tx: __stub.writes[__stub.writes.length - 1], reveal: !document.querySelector("#reveal").hidden, err: !document.querySelector("#d-err").hidden,
    errT: document.querySelector("#d-err-t").textContent + " " + document.querySelector("#d-err-d").textContent,
    kick: (document.querySelector(".rv-kicker") || {}).textContent || "", name: (document.querySelector("#rv-name") || {}).textContent || "",
    verdict: (document.querySelector(".rv-verdict") || {}).textContent || "", cmp: (document.querySelector("#rv-cmp") || {}).textContent || "",
    exp: (document.querySelector(".rv-exp") || {}).textContent || "", src: (document.querySelector(".rv-src") || {}).textContent || "",
    runs: BELIVE.count(), last: BEDEMO.last() && { d: BEDEMO.last().r.data_out, c: BEDEMO.last().r.corrected, u: BEDEMO.last().r.uncorrectable, rcw: BEDEMO.last().r.rcw, match: BEDEMO.last().match, src: BEDEMO.last().src, kind: BEDEMO.last().kind } })`);
}
const h4 = (v) => "0x" + v.toString(16).toUpperCase().padStart(4, "0");
for (let i = 0; i < 4; i++) {
  const [, L, st] = [["", 0, 0], ["", 4, 12], ["", 8, 12], ["", 12, 12]][i], mask = E.burstMask(L, st), x = E.top(0xA3C5, mask);
  const xs = rows.find((r) => r.info === `cmd=02 data=a3c5 mask=${mask.toString(16).padStart(8, "0")}`);
  const R = await runEx(i);
  ok(`2e. example ${i}: frame sent is the xsim frame (cmd 02)`, R.tx === hex(xs.tx), R.tx);
  ok(`2e. example ${i}: result shown, labelled plumbing test`, R.reveal && /plumbing test gives/i.test(R.kick) && /PLUMBING TEST/.test(R.src) && !MEAS.test(R.kick + R.src), R.kick + " | " + R.src);
  ok(`2e. example ${i}: data_out shown = the replayed xsim byte`, R.name.includes(h4((xs.rx[2] << 8) | xs.rx[3])) && R.last.d === ((xs.rx[2] << 8) | xs.rx[3]), R.name);
  ok(`2e. example ${i}: flags and rcw = the replayed xsim bytes`, R.last.c === (xs.rx[4] & 1) && R.last.u === ((xs.rx[4] >> 1) & 1) && hex(R.last.rcw) === hex(xs.rx.slice(17, 21)));
  eq(`2e. example ${i}: verdict by the tb_burst rule`, R.verdict, E.verdict(0xA3C5, x));
  ok(`2e. example ${i}: expected from the model (computed) shown, MATCH`, /expected/.test(R.exp) && /computed/.test(R.exp) && R.cmp === "MATCH" && R.last.match === true, R.exp);
  eq(`2e. example ${i}: one more run in the history`, R.runs, i + 1);
}
const lw = await J(`JSON.stringify({ t: document.querySelector("#d-live").innerText, rows: BEDEMO.liveViewer() ? 1 : 0 })`);
ok("2e. live waveform: plumbing test label, not measured on the board", /PLUMBING TEST/.test(lw.t) && !MEAS.test(lw.t), lw.t.slice(0, 200));
const md = await J(`JSON.stringify((() => { const m = BELIVE.model(); const d0 = m.groups.find(g => g.name === "DEC0"); return { syn: d0.rows[0].path, se: d0.rows[2].path, n: m.end }; })())`);
ok("2e. live waveform: syn computed from board values, single_err from the reply", /computed from board values/.test(md.syn) && /replayed xsim bytes/.test(md.se) && md.n === 4, JSON.stringify(md));
ok("2e. live waveform note: cmd 02 values from a structural copy checked by flags bit 2", await js(`/structural copy[\\s\\S]*flags bit 2/.test(document.querySelector("#d-live").innerText)`));

// 2f. faults during a run
await js(`__stub.mode = "mismatch", 1`);
let R = await runEx(3);
ok("2f. altered reply: MISMATCH shown, with the difference", R.reveal && R.cmp === "MISMATCH" && /data_out: board 0x90F7, model 0x90F6/.test(R.exp) && R.last.match === false, R.exp);
ok("2f. altered reply: the page shows the board's value, not the model's", R.last.d === (0x90F6 ^ 0x0001) && R.name.includes("0x90F7"), R.name);
for (const [mode, re] of [["noreply", /no reply/], ["half", /half reply/], ["badchk", /bad checksum/]]) {
  await js(`__stub.mode = "${mode}", 1`);
  const before = await js(`BELIVE.count()`);
  await js(`document.querySelector("#rv-again") && document.querySelector("#rv-again").click(), 1`); await sleep(300);
  R = await runEx(2);
  ok(`2f. ${mode} during a run: error shown, no result`, R.err && re.test(R.errT) && /did not answer this run/.test(R.errT), R.errT);
  ok(`2f. ${mode} during a run: nothing added to the history`, R.runs === before, `${R.runs} vs ${before}`);
}
await js(`__stub.mode = "normal", 1`);

// 2g. long test over the xsim sweep frames (lengths 1-16, every start, 0xA3C5: 392 cases in the stub table)
const seq = []; for (let L = 1; L <= 16; L++) for (let st = 0; st <= 32 - L; st++) seq.push(L, st, 0xA3C5);
await js(`(window.BE_SEQ = { src: "board/uart_frames.txt (xsim sweep, plumbing test)", tb: "board/tb_burst_ecc_uart.v", cases: ${JSON.stringify(seq)} }, 1)`);
await js(`document.querySelector("#d-long-go").click(), 1`);
await until(`BEBOARD.state().long && BEBOARD.state().long.finished`, 120000);
const LT = await J(`JSON.stringify((() => { const T = BEBOARD.state().long; return { done: T.done, total: T.total, mism: T.mismatches, le: T.linkErrors, kind: T.kind, v: T.verdicts,
  s: document.querySelector("#d-long-s").textContent, save: !document.querySelector("#d-long-save").hidden, log: BEBOARD.longLog() }; })())`);
ok("2g. long test: 392 of 392 cases, 0 mismatches, 0 link errors", LT.done === 392 && LT.total === 392 && LT.mism === 0 && LT.le === 0, JSON.stringify({ ...LT, log: "" }));
const vt = {}; for (let i = 0; i < seq.length; i += 3) { const v = E.verdict(0xA3C5, E.top(0xA3C5, E.burstMask(seq[i], seq[i + 1]))); vt[v] = (vt[v] || 0) + 1; }
ok("2g. long test: verdict counts equal js/ecc.js", Object.keys(vt).every((k) => LT.v[k] === vt[k]) && Object.keys(LT.v).length === Object.keys(vt).length, JSON.stringify(LT.v) + " vs " + JSON.stringify(vt));
ok("2g. long test: status line counts, plumbing label, Save log offered", /392 of 392 cases/.test(LT.s) && /0 mismatches/.test(LT.s) && /plumbing test/i.test(LT.s) && !MEAS.test(LT.s) && LT.save, LT.s);
ok("2g. long test log: PLUMBING TEST source, counts, 392 case lines", /SOURCE: PLUMBING TEST/.test(LT.log) && !/Measured on the board/.test(LT.log) && /CASES 392 of 392/.test(LT.log) && /MISMATCHES 0/.test(LT.log) && LT.log.split("\n").filter((l) => / MATCH$/.test(l)).length === 392);

// 2h. Hardware tab in board mode
await js(`location.hash = "#/hardware", 1`); await sleep(1800);
const HW = await J(`JSON.stringify({ b: document.querySelector("#hx-board").innerText, plumb: document.querySelectorAll("#hx-board .mtag.plumbing").length, board: document.querySelectorAll("#hx-board .mtag.board").length,
  sim: document.querySelectorAll("#hx-board .mtag.sim").length, blive: !!document.querySelector("#hx-blive .lw-view"), alive: document.querySelector("#hx-live").innerText })`);
ok("2h. Hardware Part B: ping, runs and long test filled, labelled plumbing test", /a5 00 00/.test(HW.b) && /MATCH/.test(HW.b) && /392 of 392 cases/.test(HW.b) && HW.plumb >= 3 && HW.board === 0 && HW.sim === 0, HW.b.slice(0, 400));
ok("2h. Hardware Part B: the note says PLUMBING TEST", /PLUMBING TEST/.test(HW.b) && !/Measured on the board in this visit/.test(HW.b));
ok("2h. live waveform of the board runs in Part B, not in Part A", HW.blive && /Board mode: the live waveform/.test(HW.alive), HW.alive);

// 2i. unplugged
await js(`location.hash = "#/demo", 1`); await sleep(1500);
await js(`__stub.unplug(), 1`); await sleep(500);
s = await state();
ok("2i. unplugged: mode none, error says the link was lost", s.mode === "none" && s.err && /link was lost/.test(s.errT), s.errT);

// 2j. the real page never loads the stub
const pageFiles = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (["verify", "vendor", "fonts"].includes(f) ? [] : walk(p)) : [p]; }); })(DASH);
const leak = pageFiles.filter((f) => /serial_stub|__XSIM_REPLIES|__stub\b/.test(readFileSync(f, "utf8"))).map((f) => relative(DASH, f));
ok("2j. no page file (outside verify/) loads or names the stub", leak.length === 0, leak.join(", "));
ok("2j. js/board.js only reads the stub's own marker", /__plumbingTest/.test(readFileSync(join(DASH, "js", "board.js"), "utf8")));
ok("2. no console errors", problems.length === 0, problems.join(" | "));
ws.close(); chrome.kill();

const out = [`# board_check_result.txt -- written by run_board_check.mjs (${new Date().toISOString()}). Do not edit by hand.`, ...notes, ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "board_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
process.exit(fails.length ? 1 : 0);
