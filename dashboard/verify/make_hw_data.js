// dashboard/verify/make_hw_data.js -- reads the evidence files in dashboard/verify/ and writes dashboard/data/hw_data.js
// for the Hardware tab. Every number on that tab comes from here (or from data/burst_table.js / data/wave_data.js, also
// written by scripts), with the file and line it was read from. Nothing is typed by hand.
// A value that has no file (power, board tests) is written as null and shown as "not available yet". Board test results
// are never written here: they exist only in the page, from a real board reply (js/board.js).
// usage: node make_hw_data.js
"use strict";
const fs = require("fs"), path = require("path");
const here = __dirname;
const rel = (f) => "dashboard/verify/" + path.relative(here, f).replace(/\\/g, "/");
const read = (f) => fs.readFileSync(f, "utf8").split(/\r?\n/);
// first line matching re: { m, src: "file:line" }; throws if missing, so a changed log never gives a silent wrong number
function find(file, re) {
  const L = read(file);
  for (let i = 0; i < L.length; i++) { const m = L[i].match(re); if (m) return { m, src: `${rel(file)}:${i + 1}` }; }
  throw new Error(`${rel(file)}: no line matches ${re}`);
}

// ---- tb_hamming (codec test)
const H = path.join(here, "xsim_tb_hamming.txt");
const ht = find(H, /tb_hamming : total tests = (\d+)/), hp = find(H, /PASS = (\d+)\s+FAIL = (\d+)/);
const hamming = { total: +ht.m[1], pass: +hp.m[1], fail: +hp.m[2], src: `${ht.src}, ${hp.src.split(":").pop()}`, tb: "tb/tb_hamming.v" };

// ---- tb_burst (burst test): trials per system, from the table rows
const B = path.join(here, "xsim_tb_burst.txt");
const rows = read(B).map((l, i) => [l.match(/^\s*(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s*$/), i + 1]).filter(r => r[0]);
if (rows.length !== 16) throw new Error("xsim_tb_burst.txt: expected 16 table rows, found " + rows.length);
const burst = { lengths: rows.length, trials: rows.reduce((s, [m]) => s + +m[2], 0),
  src: `${rel(B)}:${rows[0][1]}-${rows[rows.length - 1][1]}`, tb: "tb/tb_burst.v" };
// ranges for the summary cards: lengths where every trial (with interleaving) was corrected / detected / had a silent error
const per = rows.map(([m]) => ({ len: +m[1], trials: +m[2], corr: +m[3], det: +m[4], wrong: +m[5] }));
const range = (f) => { const L = per.filter(f).map(r => r.len); return L.length ? [Math.min(...L), Math.max(...L)] : null; };
burst.allCorrected = range(r => r.corr === r.trials);
burst.allDetected = range(r => r.det === r.trials);
burst.someSilent = range(r => r.wrong > 0);
burst.maxLen = Math.max(...per.map(r => r.len));

// ---- JavaScript copy vs xsim
const JC = path.join(here, "js_check_result.txt");
const jl = read(JC);
// cases where output values are compared (parts 1-3), and the burst-mask rule cases (part 4, no output values)
let jsCases = 0, jsValues = 0, jsRule = 0; const jsParts = [];
jl.forEach((l, i) => { const m = l.match(/^(\d)\. (.*?) : (\d+) cases(?:, (\d+) values compared)?/);
  if (m) { if (m[4]) { jsCases += +m[3]; jsValues += +m[4]; } else jsRule += +m[3]; jsParts.push({ what: m[2], cases: +m[3], line: i + 1 }); } });
const jm = find(JC, /^MISMATCHES: (\d+)/);
const jsCheck = { cases: jsCases, values: jsValues, ruleCases: jsRule, mismatches: +jm.m[1], parts: jsParts.length, src: `${rel(JC)}:${jsParts[0].line}-${jm.src.split(":").pop()}`, tb: "dashboard/verify/tb_js_check.v" };

// ---- schematic vs Vivado
const SC = path.join(here, "schematic", "schematic_check_result.txt");
const sc1 = find(SC, /^CONNECTIONS COMPARED (\d+)/), sc2 = find(SC, /^MISMATCHES (\d+)/), sc3 = find(SC, /^NOT TRACEABLE IN THE VIVADO EXPORT (\d+)/);
const schem = { compared: +sc1.m[1], mismatches: +sc2.m[1], untraceable: +sc3.m[1], src: `${rel(SC)}:${sc1.src.split(":").pop()}-${sc3.src.split(":").pop()}`,
  why: "In all 4 decoders Vivado's elaborated netlist leaves one pin with no net: the second input of the XOR that corrects data[0] (DECk/data0_i/I1). The drawing follows rtl/hamming_dec.v:38; simulation shows the correction works." };

// ---- utilization, xc7a50tftg256-1, after synthesis
function util(top) {
  const f = path.join(here, "synth", `${top}_utilization_synth_xc7a50tftg256-1.rpt`);
  const dev = find(f, /^\| Device\s+: (\S+)/), st = find(f, /^\| Design State : (.+?)\s*$/), des = find(f, /^\| Design\s+: (\S+)/);
  const cell = (name) => { const r = find(f, new RegExp("^\\|\\s+" + name.replace(/[*]/g, "\\*") + "\\s*\\|\\s*(\\d+)\\s*\\|\\s*\\d+\\s*\\|\\s*\\d+\\s*\\|\\s*(\\d+)\\s*\\|\\s*([<\\d.]+)\\s*\\|"));
    return { used: +r.m[1], avail: +r.m[2], pct: r.m[3], src: r.src }; };
  return { top: des.m[1], device: dev.m[1], state: st.m[1], file: rel(f),
    luts: cell("Slice LUTs*"), regs: cell("Slice Registers"), iob: cell("Bonded IOB") };
}
const resources = { part: "xc7a50tftg256-1", script: "dashboard/verify/synth/run_synth.tcl",
  rows: [util("burst_ecc_top"), util("hamming_enc"), util("hamming_dec")] };
for (const r of resources.rows) if (r.device !== resources.part) throw new Error(`${r.file}: device ${r.device}, expected ${resources.part}`);

// ---- board build (board/build.tcl, copied by board/copy_reports.js): UART wrapper + burst_ecc_top, after place and route
function boardBuildData() {
  const d = path.join(here, "board"), U = path.join(d, "burst_ecc_uart_top_utilization_impl.rpt"), T = path.join(d, "burst_ecc_uart_top_timing_summary.rpt"),
    M = path.join(d, "build_messages.txt");
  if (![U, T, M].every(f => fs.existsSync(f))) return null;
  const dev = find(U, /^\| Device\s+: (\S+)/), des = find(U, /^\| Design\s+: (\S+)/), st = find(U, /^\| Design State : (.+?)\s*$/);
  const cell = (name) => { const r = find(U, new RegExp("^\\|\\s+" + name + "\\s*\\|\\s*(\\d+)\\s*\\|\\s*\\d+\\s*\\|\\s*\\d+\\s*\\|\\s*(\\d+)\\s*\\|\\s*([<\\d.]+)\\s*\\|"));
    return { used: +r.m[1], avail: +r.m[2], pct: r.m[3], src: r.src }; };
  // the first line of numbers under the "WNS(ns) ... WHS(ns)" header of the Design Timing Summary
  const hdr = find(T, /^\s+WNS\(ns\)\s+TNS\(ns\)/), L = read(T), hi = +hdr.src.split(":").pop();
  let tl = -1; for (let i = hi; i < L.length; i++) if (/^\s+-?\d+\.\d+\s+-?\d+\.\d+\s+\d+\s+\d+\s+-?\d+\.\d+/.test(L[i])) { tl = i; break; }
  if (tl < 0) throw new Error(rel(T) + ": no timing numbers under the WNS header");
  const v = L[tl].trim().split(/\s+/), tsrc = `${rel(T)}:${tl + 1}`;
  const cnt = (re) => { const r = find(M, re); return { n: +r.m[1], src: r.src }; };
  return { top: des.m[1], device: dev.m[1], state: st.m[1], file: rel(U), script: "board/build.tcl",
    luts: cell("Slice LUTs"), regs: cell("Slice Registers"), iob: cell("Bonded IOB"),
    wns: { ns: v[0], src: tsrc }, whs: { ns: v[4], src: tsrc }, setupFail: { n: +v[2], src: tsrc }, holdFail: { n: +v[6], src: tsrc },
    period: "20.000 ns clock period (board/edge_artix7.xdc)",
    errors: cnt(/^ERROR (\d+)/), critical: cnt(/^CRITICAL WARNING (\d+)/), warnings: cnt(/^WARNING (\d+)/) };
}
const boardBuild = boardBuildData();
if (boardBuild && boardBuild.device !== "xc7a50tftg256-1") throw new Error(`${boardBuild.file}: device ${boardBuild.device}`);

// ---- timing and power: only if a real report exists in dashboard/verify
const all = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push(p); } })(here);
const timingRpt = all.filter(f => /timing.*\.rpt$/i.test(f)).map(rel);
const powerRpt = all.filter(f => /power.*\.rpt$/i.test(f)).map(rel);

const out = { made_by: "dashboard/verify/make_hw_data.js", hamming, burst, jsCheck, schem, resources, boardBuild,
  timing: timingRpt.length ? { files: timingRpt } : null, power: powerRpt.length ? { files: powerRpt } : null, board: null };
fs.writeFileSync(path.join(here, "..", "data", "hw_data.js"),
  "// dashboard/data/hw_data.js -- WRITTEN BY dashboard/verify/make_hw_data.js from the files in dashboard/verify/. Do not edit by hand.\n" +
  "window.BE_HW = " + JSON.stringify(out) + ";\n");
console.log(JSON.stringify(out, null, 1).slice(0, 2500));
