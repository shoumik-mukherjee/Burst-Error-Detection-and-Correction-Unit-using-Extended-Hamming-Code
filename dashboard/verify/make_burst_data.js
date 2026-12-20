// dashboard/verify/make_burst_data.js -- writes dashboard/data/burst_table.js from dashboard/verify/xsim_tb_burst.txt
// (the Vivado xsim log of tb/tb_burst.v, only the folder path shortened). The How it works page reads the numbers from that file; nothing is typed
// by hand. Run: node make_burst_data.js   (CommonJS, Node 18+)
"use strict";
const fs = require("fs"), path = require("path");
const SRC = "dashboard/verify/xsim_tb_burst.txt";
const txt = fs.readFileSync(path.join(__dirname, "xsim_tb_burst.txt"), "utf8");
const rows = [];
for (const l of txt.split(/\r?\n/)) {
  const m = l.match(/^\s*(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s*$/);
  if (!m) continue;
  const n = m.slice(1).map(Number);
  rows.push({ len: n[0], trials: n[1], il: { corr: n[2], det: n[3], wrong: n[4] }, noil: { corr: n[5], det: n[6], wrong: n[7] } });
}
if (rows.length !== 16) throw new Error(`expected 16 rows (burst lengths 1-16), found ${rows.length}`);
for (const r of rows) for (const s of [r.il, r.noil]) if (s.corr + s.det + s.wrong !== r.trials) throw new Error(`row ${r.len}: counts do not add up to the trials`);
const out = `// dashboard/data/burst_table.js -- WRITTEN BY dashboard/verify/make_burst_data.js from ${SRC}. Do not edit by hand.
// tb/tb_burst.v: every burst length 1-16 at every start position, 20 data words each; with and without interleaving.
window.BE_BURST = ${JSON.stringify({ src: SRC, tb: "tb/tb_burst.v", rows })};
`;
fs.mkdirSync(path.join(__dirname, "..", "data"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "..", "data", "burst_table.js"), out);
console.log(`wrote dashboard/data/burst_table.js: ${rows.length} rows from ${SRC}`);
