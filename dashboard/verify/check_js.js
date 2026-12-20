// dashboard/verify/check_js.js -- compares the JavaScript copy (dashboard/js/ecc.js) with Vivado xsim, bit by bit.
// Inputs (written by tb_js_check.v in xsim): xsim_js_check.txt, xsim_tb_burst_trials.txt; and xsim_tb_burst.txt
// (copy of the original tb/tb_burst.v run; only the folder path shortened, see path_note.txt). Output: js_check_result.txt. Exit code 1 on any mismatch.
// Run: node dashboard/verify/check_js.js   (or run_js_check.bat, which also reruns xsim first)
"use strict";
const fs = require("fs");
const path = require("path");
const E = require(path.join(__dirname, "..", "js", "ecc.js"));
const here = (f) => path.join(__dirname, f);
const lines = (f) => fs.readFileSync(here(f), "utf8").split(/\r?\n/).filter(Boolean);
const hex = (s) => parseInt(s, 16) >>> 0;
const out = [];
const log = (s) => { out.push(s); console.log(s); };
const mism = [];
const cmp = (what, where, xs, js) => { if (xs !== js) mism.push(`${where}: ${what} xsim=${xs} js=${js}`); return 1; };

// ---------------------------------------------------------------- 1. codec: 16 data x 256 error patterns
let nC = 0, fC = 0;
for (const l of lines("xsim_js_check.txt")) {
  const t = l.split(" ");
  if (t[0] !== "C") continue;
  const d = hex(t[1]), e = hex(t[2]), w = `C d=${t[1]} e=${t[2]}`;
  const cw = E.enc(d), r = E.dec(cw ^ e);
  fC += cmp("cw", w, hex(t[3]), cw) + cmp("data_out", w, hex(t[4]), r.data) +
        cmp("single_err", w, Number(t[5]), r.single_err) + cmp("double_err", w, Number(t[6]), r.double_err);
  nC++;
}

// ---------------------------------------------------------------- 2. full design: every length 0..32, every start, 8 data values
let nT = 0, fT = 0;
const lens = new Set();
for (const l of lines("xsim_js_check.txt")) {
  const t = l.split(" ");
  if (t[0] !== "T") continue;
  const len = Number(t[1]), start = Number(t[2]), data = hex(t[3]), mask = hex(t[4]);
  const w = `T len=${len} start=${start} data=${t[3]}`;
  lens.add(len);
  fT += cmp("mask", w, mask, E.burstMask(len, start));
  const r = E.top(data, mask);
  for (let k = 0; k < 4; k++) fT += cmp("cw" + k, w, hex(t[5 + k]), r.cw[k]);
  fT += cmp("frame_tx", w, hex(t[9]), r.frame_tx) + cmp("frame_rx", w, hex(t[10]), r.frame_rx);
  for (let k = 0; k < 4; k++) fT += cmp("rcw" + k, w, hex(t[11 + k]), r.rcw[k]);
  fT += cmp("data_out", w, hex(t[15]), r.data_out) + cmp("corrected", w, Number(t[16]), r.corrected) +
        cmp("uncorrectable", w, Number(t[17]), r.uncorrectable);
  for (let k = 0; k < 4; k++) {                       // t[18] / t[19] are written se3 se2 se1 se0 / de3 .. de0
    fT += cmp("se" + k, w, Number(t[18][3 - k]), r.dec[k].single_err) + cmp("de" + k, w, Number(t[19][3 - k]), r.dec[k].double_err);
  }
  nT++;
}

// ---------------------------------------------------------------- 3. tb_burst.v trial sequence, both systems
let nB = 0, fB = 0;
const cnt = {};                                       // per length: [corrA, detA, wrongA, corrB, detB, wrongB, trials] from JS
const cls = (data, r) => (r.uncorrectable ? 1 : r.data_out === data ? 0 : 2);   // tb_burst.v: DET, CORR, WRONG
for (const l of lines("xsim_tb_burst_trials.txt")) {
  const t = l.split(" ");
  const len = Number(t[1]), start = Number(t[2]), data = hex(t[3]), mask = hex(t[4]);
  const w = `B len=${len} start=${start} data=${t[3]}`;
  fB += cmp("mask", w, mask, E.burstMask(len, start));
  const a = E.top(data, mask), b = E.topNoInterleave(data, mask);
  fB += cmp("A data_out", w, hex(t[5]), a.data_out) + cmp("A corrected", w, Number(t[6]), a.corrected) + cmp("A uncorrectable", w, Number(t[7]), a.uncorrectable);
  fB += cmp("B data_out", w, hex(t[8]), b.data_out) + cmp("B corrected", w, Number(t[9]), b.corrected) + cmp("B uncorrectable", w, Number(t[10]), b.uncorrectable);
  const c = cnt[len] || (cnt[len] = [0, 0, 0, 0, 0, 0, 0]);
  c[cls(data, a)]++; c[3 + cls(data, b)]++; c[6]++;
  nB++;
}
// table of the original run (dashboard/verify/xsim_tb_burst.txt): burst trials | CORR DET WRONG | CORR DET WRONG
const table = {};
for (const l of lines("xsim_tb_burst.txt")) {
  const m = l.match(/^\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s*$/);
  if (m) table[Number(m[1])] = m.slice(2).map(Number);           // [trials, corrA, detA, wrongA, corrB, detB, wrongB]
}
let rowsOk = 0, rowsBad = 0;
const rows = [];
for (let len = 1; len <= 16; len++) {
  const x = table[len], j = cnt[len];
  const js = j ? [j[6], j[0], j[1], j[2], j[3], j[4], j[5]] : null;
  const ok = !!x && !!js && x.every((v, i) => v === js[i]);
  ok ? rowsOk++ : rowsBad++;
  rows.push(`  ${String(len).padStart(2)}  xsim ${x ? x.join(" ") : "missing"}  |  js ${js ? js.join(" ") : "missing"}  ${ok ? "same" : "DIFFERENT"}`);
}

// ---------------------------------------------------------------- 4. mask limits (no xsim needed: pure rule check)
let nM = 0, fM = 0;
for (let len = 0; len <= 32; len++) for (let s = -2; s <= 34; s++) {
  const m = E.burstMask(len, s), ones = m.toString(2).split("").filter(c => c === "1").length;
  const sClamped = len === 0 ? 0 : Math.max(0, Math.min(32 - len, s));
  const ok = m >= 0 && m <= 0xFFFFFFFF && ones === len && (len === 0 ? m === 0 : (m >>> sClamped) % 2 === 1);
  if (!ok) fM++, mism.push(`mask rule len=${len} start=${s} -> ${m.toString(16)}`);
  nM++;
}

// ---------------------------------------------------------------- report
log("JavaScript copy (dashboard/js/ecc.js) vs Vivado xsim (dashboard/verify/tb_js_check.v)");
log("");
log(`1. codec, 16 data values x 256 error patterns : ${nC} cases, ${fC} values compared`);
log(`2. burst_ecc_top, lengths ${Math.min(...lens)}-${Math.max(...lens)} at every start, 8 data values : ${nT} cases, ${fT} values compared`);
log(`3. tb_burst.v trial sequence (with + without interleaving) : ${nB} cases, ${fB} values compared`);
log(`4. burst mask rule (length 0-32, start -2..34, clamped to 0..32-length) : ${nM} cases`);
log("");
log(`MISMATCHES: ${mism.length}`);
mism.slice(0, 40).forEach(m => log("  " + m));
log("");
log("tb_burst counts per burst length: trials CORR DET WRONG (with interleaving) | CORR DET WRONG (without)");
log("xsim = dashboard/verify/xsim_tb_burst.txt (original run), js = counted from the JavaScript copy on the same trials");
rows.forEach(r => log(r));
log(`rows the same: ${rowsOk} of 16, different: ${rowsBad}`);
fs.writeFileSync(here("js_check_result.txt"), out.join("\n") + "\n");
process.exit(mism.length || rowsBad ? 1 : 0);
