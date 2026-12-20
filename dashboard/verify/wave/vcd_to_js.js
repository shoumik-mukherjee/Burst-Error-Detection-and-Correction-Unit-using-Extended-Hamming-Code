// dashboard/verify/wave/vcd_to_js.js -- converts tb_wave.vcd (recorded by Vivado xsim, see run_wave.bat) into
// dashboard/data/wave_data.js for the Hardware tab's waveform viewer. Nothing is typed by hand: every value, time and
// case name comes from the VCD. Case names are worked out from the recorded error_mask (length and start of its run of ones).
// usage: node vcd_to_js.js
"use strict";
const fs = require("fs"), path = require("path");
const here = __dirname;
const VCD = path.join(here, "tb_wave.vcd");
const OUT = path.join(here, "..", "..", "data", "wave_data.js");

// ---- generic VCD reader: scopes, vars, value changes
function readVcd(text) {
  const tok = text.split(/\s+/).filter(Boolean);
  const vars = {}, byId = {}, scope = [];
  let ts = null, i = 0, t = 0;
  while (i < tok.length) {
    const w = tok[i];
    if (w === "$timescale") { ts = ""; i++; while (tok[i] !== "$end") ts += tok[i++]; i++; continue; }
    if (w === "$scope") { scope.push(tok[i + 2]); i += 4; continue; }
    if (w === "$upscope") { scope.pop(); i += 2; continue; }
    if (w === "$var") {
      const width = Number(tok[i + 2]), id = tok[i + 3], name = tok[i + 4];
      let j = i + 5; while (tok[j] !== "$end") j++;
      const full = [...scope, name].join(".");
      vars[full] = { id, width };
      (byId[id] = byId[id] || { width, changes: [] });
      i = j + 1; continue;
    }
    if (["$dumpvars", "$dumpall", "$dumpon", "$dumpoff", "$end"].includes(w)) { i++; continue; }   // value blocks: read what is inside
    if (w[0] === "$") { let j = i + 1; while (j < tok.length && tok[j] !== "$end") j++; i = j + 1; continue; }   // $date, $version, $enddefinitions, $dumpvars...
    if (w[0] === "#") { t = Number(w.slice(1)); i++; continue; }
    if (w[0] === "b" || w[0] === "B") { const id = tok[i + 1]; push(byId[id], t, w.slice(1)); i += 2; continue; }
    if (/^[01xzXZ]/.test(w)) { push(byId[w.slice(1)], t, w[0]); i++; continue; }
    i++;
  }
  function push(sig, time, v) {
    if (!sig) throw new Error("value for an unknown id at " + time);
    v = v.toLowerCase().padStart(sig.width, v[0] === "x" || v[0] === "z" ? v[0] : "0");   // VCD may drop leading zeros
    const c = sig.changes;
    if (c.length && c[c.length - 1][0] === time) c[c.length - 1][1] = v; else if (!c.length || c[c.length - 1][1] !== v) c.push([time, v]);
  }
  const ends = Object.values(byId).flatMap(s => s.changes.map(c => c[0]));
  return { ts, vars, byId, last: Math.max(...ends, t) };
}

const text = fs.readFileSync(VCD, "utf8");
const V = readVcd(text);
if (V.ts !== "1ps") throw new Error("expected a 1ps timescale, got " + V.ts);
const PS_PER_NS = 1000;
const sig = (full) => { const v = V.vars[full]; if (!v) throw new Error("not in the VCD: " + full); return V.byId[v.id]; };

// the viewer's rows: main signals first, then groups that open on click
const T = "tb_wave.uut";
const MAIN = [["data_in", `${T}.data_in`], ["error_mask", `${T}.error_mask`], ["data_out", `${T}.data_out`],
              ["corrected", `${T}.corrected`], ["uncorrectable", `${T}.uncorrectable`], ["frame_tx", `${T}.frame_tx`], ["frame_rx", `${T}.frame_rx`]];
const GROUPS = [
  ["cw0-3", [0, 1, 2, 3].map(k => [`cw${k}`, `${T}.cw${k}`]), "the 4 codewords from ENC0-3"],
  ["rcw0-3", [0, 1, 2, 3].map(k => [`rcw${k}`, `${T}.rcw${k}`]), "the 4 received codewords from the deinterleaver"],
  ...[0, 1, 2, 3].map(k => [`DEC${k}`, [["syn", `${T}.DEC${k}.syn`], ["par_err", `${T}.DEC${k}.par_err`],
                                       ["single_err", `${T}.DEC${k}.single_err`], ["double_err", `${T}.DEC${k}.double_err`]], `decoder ${k}: syndrome, overall parity and flags`])
];
const row = ([name, full]) => { const s = sig(full); return { name, path: full, width: s.width, changes: s.changes.map(([t, v]) => [t / PS_PER_NS, v]) }; };

// the cases: every time error_mask changes; the name from the mask's run of ones (length, lowest bit)
const em = sig(`${T}.error_mask`).changes;
const end = V.last / PS_PER_NS;
const cases = em.map(([t, v], i) => {
  const n = BigInt("0b" + v), ones = v.split("").filter(c => c === "1").length;
  let lo = 0; while (ones && !((n >> BigInt(lo)) & 1n)) lo++;
  const run = ones && ((n >> BigInt(lo)) + 1n & (n >> BigInt(lo))) === 0n;     // one run of ones
  const name = ones === 0 ? "No burst" : run ? `${ones}-bit burst at bit ${lo}` : `mask with ${ones} ones`;
  return { t: t / PS_PER_NS, name, len: ones, start: ones ? lo : null };
});
// the testbench holds each case 100 ns and the last change marks the start of the last case; the run ends at $finish
const xlog = fs.readFileSync(path.join(here, "xsim_tb_wave.txt"), "utf8");
const fin = xlog.match(/\$finish called at time : (\d+) ns/);
if (!fin) throw new Error("no $finish line in xsim_tb_wave.txt");

const data = {
  src: "dashboard/verify/wave/tb_wave.vcd", tb: "dashboard/verify/wave/tb_wave.v", log: "dashboard/verify/wave/xsim_tb_wave.txt",
  made_by: "dashboard/verify/wave/vcd_to_js.js", unit: "ns", end: Number(fin[1]),
  cases, main: MAIN.map(row), groups: GROUPS.map(([name, rows, desc]) => ({ name, desc, rows: rows.map(row) }))
};
fs.writeFileSync(OUT, "// dashboard/data/wave_data.js -- WRITTEN BY dashboard/verify/wave/vcd_to_js.js from tb_wave.vcd (Vivado xsim). Do not edit by hand.\n" +
  "window.BE_WAVE = " + JSON.stringify(data) + ";\n");
console.log(`wave_data.js: ${cases.length} cases (${cases.map(c => c.name).join("; ")}), ${data.main.length} main signals, ${data.groups.length} groups, end ${data.end} ns`);
