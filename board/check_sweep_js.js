// board/check_sweep_js.js -- compares every run reply recorded by the xsim testbench (board/uart_frames.txt) with the
// reply built from dashboard/js/ecc.js (the JavaScript copy of rtl/, itself checked against xsim). Node only computes
// the JS copy; it is not a simulator. Appends one line to board/uart_sim_result.txt. Exit code 1 on any mismatch.
// Run: node board/check_sweep_js.js   (run_uart_sim.bat calls it after xsim)
"use strict";
const fs = require("fs");
const path = require("path");
const E = require(path.join(__dirname, "..", "dashboard", "js", "ecc.js"));

const sum8 = (a) => a.reduce((s, b) => (s + b) & 0xFF, 0);
// the reply the wrapper must send for cmd (1 or 2), data, mask, from ecc.js
function jsReply(cmd, data, mask) {
  const r = E.top(data, mask);
  const e = [0x5A, 0x00, (r.data_out >> 8) & 0xFF, r.data_out & 0xFF, (r.uncorrectable << 1) | r.corrected];
  if (cmd === 2) {
    const be = (v) => [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF];
    e.push(...r.cw, ...be(r.frame_tx), ...be(r.frame_rx), ...r.rcw);
    let sede = 0;
    r.dec.forEach((d, k) => { sede |= d.single_err << k; sede |= d.double_err << (4 + k); });
    e.push(sede);
  }
  e.push(sum8(e.slice(1)));
  return e;
}

const lines = fs.readFileSync(path.join(__dirname, "uart_frames.txt"), "utf8").split(/\r?\n/);
let runs = 0, sweep = 0, detail = 0;
const bad = [];
for (const l of lines) {
  const m = / \| cmd=(0[12]) data=([0-9a-f]{4}) mask=([0-9a-f]{8}) \| /.exec(l);   // run frames only (not the bad-checksum line)
  if (!m || l.startsWith("#")) continue;
  const parts = l.split(" | ");
  const rx = parts.find((p) => p.startsWith("RX")).slice(2).trim().split(/\s+/).filter(Boolean).map((h) => parseInt(h, 16));
  const exp = jsReply(Number(m[1]), parseInt(m[2], 16), parseInt(m[3], 16) >>> 0);
  runs++;
  if (parts[0].startsWith("9-sweep")) sweep++;
  if (parts[0].startsWith("9-detail")) detail++;
  if (rx.length !== exp.length || rx.some((b, i) => b !== exp[i])) bad.push(`${parts[0]} ${parts[1]}: xsim ${rx.map((b) => b.toString(16).padStart(2, "0")).join(" ")} js ${exp.map((b) => b.toString(16).padStart(2, "0")).join(" ")}`);
}
bad.slice(0, 20).forEach((b) => console.log("MISMATCH " + b));
const line = `JS (dashboard/js/ecc.js) vs xsim replies: ${runs} runs (sweep ${sweep} cmd 01, detailed ${detail} cmd 02, others ${runs - sweep - detail}), MISMATCHES ${bad.length}`;
console.log(line);
fs.appendFileSync(path.join(__dirname, "uart_sim_result.txt"), line + "\n");
process.exit(bad.length || runs === 0 ? 1 : 0);
