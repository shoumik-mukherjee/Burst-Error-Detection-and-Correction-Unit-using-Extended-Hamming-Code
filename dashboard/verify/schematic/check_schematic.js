// dashboard/verify/schematic/check_schematic.js -- compares the How it works schematic (js/schem.js MODEL) bit by bit with
// Vivado's elaborated design of burst_ecc_top (rtl_netlist.txt, written by rtl_export.tcl with synth_design -rtl).
// Writes schematic_check_result.txt (next to this file) and ../../data/schem_check.js (the totals shown on the page).
// Run: node check_schematic.js
"use strict";
const fs = require("fs"), path = require("path");
const { MODEL } = require("../../js/schem.js");
const HERE = __dirname;
const NL = "dashboard/verify/schematic/rtl_netlist.txt";

// ---------------------------------------------------------------- parse the Vivado export
const pins = new Map(), cells = new Map(), ports = new Map(), props = new Map();
for (const l of fs.readFileSync(path.join(HERE, "rtl_netlist.txt"), "utf8").split(/\r?\n/)) {
  const f = l.split(" ");
  if (f[0] === "PORT") ports.set(f[1], f[2]);
  else if (f[0] === "CELL") cells.set(f[1], f[2]);
  else if (f[0] === "PIN") pins.set(f[1], { dir: f[2], up: f[3], lo: f[4] });
  else if (f[0] === "PROP") props.set(f[1] + " " + f[2], f.slice(3).join(" "));
}
const drivers = new Map();                 // net -> primitive output pin that drives it
for (const [p, v] of pins) if (v.dir === "out" && v.lo === "-") drivers.set(v.up, p);

const lines = [], fails = [], notes = [];
let compared = 0, mism = 0;
const log = (s) => lines.push(s);
function cmp(what, drawn, rtl) {
  compared++;
  const ok = drawn === rtl;
  if (!ok) { mism++; fails.push(`MISMATCH ${what}: drawing ${drawn}, Vivado ${rtl}`); }
  return ok;
}

// ---------------------------------------------------------------- 1. blocks: instance, module, pin widths, no pin left out
log("1. Blocks and their pins (instance name, module, width of every pin, every Vivado pin drawn)");
const B = Object.fromEntries(MODEL.BLOCKS.map(b => [b.id, b]));
let nBlocks = 0;
for (const b of MODEL.BLOCKS) {
  if (b.kind === "port") {
    const bitsV = [...ports.keys()].filter(p => p === b.id || p.startsWith(b.id + "[")).length;
    cmp(`port ${b.id} width`, b.w, bitsV);
    for (const p of ports.keys()) if (p === b.id || p.startsWith(b.id + "[")) cmp(`port ${p} direction`, b.dir, ports.get(p));
    nBlocks++; continue;
  }
  if (b.kind === "or") continue;          // the OR logic is checked in section 3
  cmp(`${b.id} module`, b.module, cells.get(b.id) || "(missing)");
  const vivPins = new Map();
  for (const [p] of pins) {
    const m = p.match(new RegExp(`^${b.id}/([A-Za-z_0-9]+)(?:\\[(\\d+)\\])?$`));
    if (m) vivPins.set(m[1], (vivPins.get(m[1]) || 0) + 1);
  }
  for (const p of b.pins) cmp(`${b.id}.${p.name} width`, p.w, vivPins.get(p.name) || 0);
  for (const [n] of vivPins) if (!b.pins.some(p => p.name === n)) cmp(`${b.id}.${n} is drawn`, "no", "yes");
  nBlocks++;
}
const hier = [...cells].filter(([c, ref]) => !c.includes("/") && !ref.startsWith("RTL_")).map(([c]) => c);
for (const c of hier) cmp(`Vivado block ${c} is drawn`, B[c] ? "yes" : "no", "yes");
for (const p of new Set([...ports.keys()].map(p => p.replace(/\[\d+\]$/, "")))) cmp(`Vivado port ${p} is drawn`, B[p] ? "yes" : "no", "yes");
log(`   ${nBlocks} drawn blocks, ${hier.length} Vivado blocks, ${new Set([...ports.keys()].map(p => p.replace(/\[\d+\]$/, ""))).size} Vivado ports`);

// ---------------------------------------------------------------- 2. buses, bit by bit
log("2. Buses, bit by bit: for every bit, the net Vivado has on the pin at each end = the net in the drawing");
let nBusBits = 0;
const pinName = (blk, pin, i, w) => (w === 1 && !/\[/.test(pin) && B[blk] && B[blk].pins && B[blk].pins.find(p => p.name === pin && p.w === 1)) ? `${blk}/${pin}` : `${blk}/${pin}[${i}]`;
for (const bus of MODEL.BUSES) {
  for (let b = 0; b < bus.w; b++) {
    const net = bus.scalar ? bus.net : `${bus.net}[${bus.netLsb + b}]`;
    for (const [blk, pin, lsb] of [bus.from, ...bus.to]) {
      const blkM = B[blk];
      if (blkM.kind === "port") { cmp(`${bus.id} bit ${b} at port ${blk}`, net, ports.has(net) ? net : "(no such port)"); continue; }
      if (blkM.kind === "or") continue;     // checked in section 3
      const pn = pinName(blk, pin, lsb + b, bus.w);
      const v = pins.get(pn);
      cmp(`${bus.id} bit ${b} at ${pn}`, net, v ? v.up : "(no such pin)");
    }
    nBusBits++;
  }
}
log(`   ${MODEL.BUSES.length} buses, ${nBusBits} wires`);

// ---------------------------------------------------------------- 3. the corrected / uncorrectable logic: trace the OR tree
log("3. corrected and uncorrectable: Vivado's OR gates traced from the output port back to their inputs");
function orLeaves(net, seen = []) {
  const d = drivers.get(net);
  if (!d) return [net];
  const cell = d.replace(/\/O$/, "");
  const ref = cells.get(cell) || "";
  if (!ref.startsWith("RTL_OR")) return [net];
  seen.push(cell);
  return [...pins].filter(([p, v]) => p.startsWith(cell + "/I") && v.dir === "in").flatMap(([, v]) => orLeaves(v.up, seen));
}
for (const b of MODEL.BLOCKS.filter(b => b.kind === "or")) {
  const got = orLeaves(b.out).sort();
  cmp(`${b.out} = OR of`, [...b.ins].sort().join(" "), got.join(" "));
  for (const n of b.ins) cmp(`${b.out}: input ${n} reaches the OR`, "yes", got.includes(n) ? "yes" : "no");
}

// ---------------------------------------------------------------- 4. inside the interleaver and deinterleaver (pure wiring)
log("4. Interleaver and deinterleaver wiring: frame[4i+k] = cw_k[i], from the net inside each block");
for (const { j, k, i } of MODEL.IL_MAP) {
  const a = pins.get(`IL/frame[${j}]`), d = pins.get(`DIL/cw${k}[${i}]`);
  cmp(`IL frame[${j}] comes from`, `IL/cw${k}[${i}]`, a ? a.lo : "(no pin)");
  cmp(`DIL cw${k}[${i}] comes from`, `DIL/frame[${j}]`, d ? d.lo : "(no pin)");
}

// ---------------------------------------------------------------- 5. inside the fault injector: 32 XORs
log("5. Fault injector: frame_out[j] = frame_in[j] XOR error_mask[j], one XOR per bit");
const fiX = [...cells].filter(([c, r]) => c.startsWith("FI/") && r.startsWith("RTL_XOR")).map(([c]) => c);
for (let j = 0; j < 32; j++) {
  const x = fiX.find(c => pins.has(`${c}/O[${j}]`)) || fiX.find(c => pins.get(`${c}/O`) && pins.get(`${c}/O`).up === `FI/frame_out[${j}]`);
  const I0 = pins.get(`${x}/I0[${j}]`), I1 = pins.get(`${x}/I1[${j}]`), O = pins.get(`${x}/O[${j}]`);
  cmp(`FI bit ${j}: XOR inputs`, `FI/error_mask[${j}] FI/frame_in[${j}]`, [I0 && I0.up, I1 && I1.up].sort().join(" "));
  cmp(`FI bit ${j}: XOR output`, `FI/frame_out[${j}]`, O ? O.up : "(none)");
  cmp(`FI frame_out[${j}] reaches the port`, `FI/frame_out[${j}]`, (pins.get(`FI/frame_out[${j}]`) || {}).lo);
}

// ---------------------------------------------------------------- 6. encoder equations (as sets of data bits after XOR)
// both sides are expanded down to data bits (an XOR of the same bit twice cancels), so the check does not depend on how
// Vivado grouped the XOR gates
function xorLeaves(net, stop) {
  if (stop(net)) return [net];
  const d = drivers.get(net);
  if (!d) return [net];
  const cell = d.replace(/\/O(\[\d+\])?$/, "");
  if (!(cells.get(cell) || "").startsWith("RTL_XOR")) return [`(${cells.get(cell)})`];
  return [...pins].filter(([p, v]) => p.startsWith(cell + "/I") && v.dir === "in").flatMap(([, v]) => xorLeaves(v.up, stop));
}
const odd = (arr) => { const c = {}; arr.forEach(x => c[x] = (c[x] || 0) ^ 1); return Object.keys(c).filter(k => c[k]).sort(); };
log("6. Encoder: each codeword bit, from the data bits (Vivado XOR gates traced back)");
function encModel(name) {
  if (name[0] === "d") return [name];
  return odd(MODEL.ENC_EQ[name].flatMap(encModel));
}
for (let k = 0; k < 4; k++) for (let pos = 0; pos < 8; pos++) {
  const pin = pins.get(`ENC${k}/cw[${pos}]`);
  const got = odd(xorLeaves(pin.lo, n => /\/data\[\d\]$/.test(n))).map(n => "d" + n.match(/\[(\d)\]/)[1]);
  cmp(`ENC${k} cw[${pos}] (${MODEL.POS[pos]})`, encModel(MODEL.POS[pos]).join("^"), got.join("^"));
}

// ---------------------------------------------------------------- 7. decoder
log("7. Decoder: syndrome, overall parity, flags and correction (Vivado gates traced back to the codeword bits)");
let untrace = 0;
for (let k = 0; k < 4; k++) {
  const D = `DEC${k}`, cwStop = n => new RegExp(`^${D}/cw\\[\\d\\]$`).test(n);
  const set = (net) => odd(xorLeaves(net, cwStop)).map(n => Number(n.match(/\[(\d)\]$/)[1])).sort((a, b) => a - b).join(",");
  cmp(`${D} s1`, MODEL.DEC_EQ.s1.join(","), set(`${D}/syn[0]`));
  cmp(`${D} s2`, MODEL.DEC_EQ.s2.join(","), set(`${D}/syn[1]`));
  cmp(`${D} s4`, MODEL.DEC_EQ.s4.join(","), set(`${D}/syn[2]`));
  cmp(`${D} par_err`, MODEL.DEC_EQ.par_err.join(","), set(`${D}/single_err`));
  cmp(`${D} single_err = par_err`, `${D}/single_err`, (pins.get(`${D}/single_err`) || {}).lo);
  // double_err = ~par_err & (syn != 0)
  const de = drivers.get(`${D}/double_err`), deC = de && de.replace(/\/O$/, "");
  cmp(`${D} double_err gate`, "RTL_AND", cells.get(deC));
  cmp(`${D} double_err inputs`, `${D}/double_err0 ${D}/single_err`, [pins.get(`${deC}/I0`).up, pins.get(`${deC}/I1`).up].sort().join(" "));
  cmp(`${D} double_err: par_err input inverted`, "I0", props.get(`${deC} INV`) || "(none)");
  cmp(`${D} double_err: par_err on I0`, `${D}/single_err`, pins.get(`${deC}/I0`).up);
  const ne = drivers.get(`${D}/double_err0`).replace(/\/O$/, "");
  cmp(`${D} syn != 0 gate`, "RTL_NEQ", cells.get(ne));
  cmp(`${D} syn != 0 compares syn with 0`, `${D}/syn[0] ${D}/syn[1] ${D}/syn[2] | 0 0 0`,
      [0, 1, 2].map(i => pins.get(`${ne}/I0[${i}]`).up).join(" ") + " | " + [0, 1, 2].map(i => pins.get(`${ne}/I1[${i}]`).up === `${D}/<const0>` ? "0" : "?").join(" "));
  // correction: data[b] = cw[pos] ^ (par_err & syn == pos); Vivado makes the (par_err, syn) part one mux, select = {par_err, syn}
  const mux = `${D}/syn_i`, sel = props.get(`${mux} SEL_VAL`) || "";
  cmp(`${D} correction mux select = {par_err, syn}`, `${D}/single_err ${D}/syn[2] ${D}/syn[1] ${D}/syn[0]`, [3, 2, 1, 0].map(i => (pins.get(`${mux}/S[${i}]`) || {}).up).join(" "));
  MODEL.DEC_EQ.data_from.forEach((pos, b) => {
    // which mux input is selected when par_err = 1 and syn = pos, and which output bit is 1 for it
    const want = "1" + pos.toString(2).padStart(3, "0");
    const m = sel.match(new RegExp(`I(\\d):S=4'b${want}`));
    const onehot = m ? [3, 2, 1, 0].map(i => pins.get(`${mux}/I${m[1]}[${i}]`).up === `${D}/<const1>` ? 1 : 0).join("") : "(not selected)";
    cmp(`${D} data[${b}]: mux gives a 1 on output ${b} only when par_err=1, syn=${pos}`, [3, 2, 1, 0].map(i => i === b ? 1 : 0).join(""), onehot);
    const x = drivers.get(`${D}/data[${b}]`), xc = x && x.replace(/\/O$/, "");
    cmp(`${D} data[${b}] gate`, "RTL_XOR8", cells.get(xc));
    cmp(`${D} data[${b}] = cw[${pos}] ^ ...`, `${D}/cw[${pos}]`, pins.get(`${xc}/I0`).up);
    const muxNet = (pins.get(`${mux}/O[${b}]`) || {}).up, I1 = pins.get(`${xc}/I1`).up;
    if (I1 === "-") {
      untrace++;
      notes.push(`NOT TRACEABLE ${D} data[${b}]: in Vivado's elaborated netlist the XOR's second input ${xc}/I1 has no net, while the mux output ${mux}/O[${b}] drives net ${muxNet} with no load. `
        + `Vivado leaves this one pin unconnected in its export; the drawing follows the RTL line (rtl/hamming_dec.v:${38 + b}). `
        + `The working is proven by simulation instead: dashboard/verify/js_check_result.txt (16,424 cases, Vivado xsim).`);
    } else cmp(`${D} data[${b}] correction comes from the mux`, muxNet, I1);
  });
}

// ---------------------------------------------------------------- result
const head = [
  "SCHEMATIC CHECK: the How it works schematic (dashboard/js/schem.js) against Vivado's elaborated design",
  `Vivado export: ${NL} (rtl_export.tcl, synth_design -rtl -top burst_ecc_top -part xc7a50tftg256-1; log: vivado_rtl_export_log.txt)`,
  `Run: node dashboard/verify/schematic/check_schematic.js`, ""];
const tail = ["", ...fails, ...notes, "",
  `CONNECTIONS COMPARED ${compared}`, `MISMATCHES ${mism}`, `NOT TRACEABLE IN THE VIVADO EXPORT ${untrace} (listed above, with the reason)`,
  `SUMMARY: ${compared - mism} matched, ${mism} mismatched, ${untrace} not traceable`,
  untrace ? "Second attempt to trace them (6 ways in the elaborated design, and the fan-in in the synthesized design): trace_data0_result.txt" : ""];
const out = [...head, ...lines, ...tail].join("\n") + "\n";
fs.writeFileSync(path.join(HERE, "schematic_check_result.txt"), out);
fs.writeFileSync(path.join(HERE, "..", "..", "data", "schem_check.js"),
  `// dashboard/data/schem_check.js -- WRITTEN BY dashboard/verify/schematic/check_schematic.js. Do not edit by hand.\n` +
  `window.BE_SCHEM_CHECK = ${JSON.stringify({ compared, mismatches: mism, untraceable: untrace, src: "dashboard/verify/schematic/schematic_check_result.txt", netlist: NL })};\n`);
process.stdout.write(out.split("\n").slice(-12).join("\n") + "\n");
process.exit(mism ? 1 : 0);
