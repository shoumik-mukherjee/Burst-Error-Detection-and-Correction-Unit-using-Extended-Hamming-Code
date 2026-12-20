// dashboard/verify/board/make_burst_seq.js -- writes dashboard/data/burst_seq.js, the case list of the "Long test on the
// board": the 7,840 cases of tb/tb_burst.v in their xsim order (length 1-16, every start, 20 data words from $random with
// seed 2024), read from dashboard/verify/xsim_tb_burst_trials.txt (written by Vivado xsim, tb_js_check.v).
// Each case is 3 numbers: length, start, data_in. The mask is ((1 << len) - 1) << start, rebuilt in the page and checked
// here against the mask xsim wrote. Run: node dashboard/verify/board/make_burst_seq.js
"use strict";
const fs = require("fs");
const path = require("path");
const E = require(path.join(__dirname, "..", "..", "js", "ecc.js"));
const SRC = "dashboard/verify/xsim_tb_burst_trials.txt";
const lines = fs.readFileSync(path.join(__dirname, "..", "xsim_tb_burst_trials.txt"), "utf8").split(/\r?\n/).filter((l) => l.startsWith("B "));
const cases = [];
let maskBad = 0;
for (const l of lines) {
  const t = l.split(" "), len = +t[1], start = +t[2], data = parseInt(t[3], 16), mask = parseInt(t[4], 16) >>> 0;
  if (E.burstMask(len, start) !== mask) maskBad++;
  cases.push(len, start, data);
}
if (cases.length / 3 !== 7840 || maskBad) throw new Error(`expected 7840 cases with matching masks, got ${cases.length / 3}, ${maskBad} mask differences`);
fs.writeFileSync(path.join(__dirname, "..", "..", "data", "burst_seq.js"),
  `// dashboard/data/burst_seq.js -- WRITTEN BY dashboard/verify/board/make_burst_seq.js from ${SRC}. Do not edit by hand.\n` +
  `// The ${cases.length / 3} cases of tb/tb_burst.v for the long test on the board: [length, start, data_in] per case.\n` +
  `window.BE_SEQ = ${JSON.stringify({ src: SRC, tb: "tb/tb_burst.v", cases })};\n`);
console.log(`burst_seq.js: ${cases.length / 3} cases, ${maskBad} mask differences`);
