// dashboard/js/schem.js -- the animated schematic of burst_ecc_top (How it works, first section).
// MODEL: every block, port, bus and bit mapping, and the equations inside the encoder and decoder, taken from rtl/*.v.
// dashboard/verify/schematic/check_schematic.js compares this MODEL bit by bit with Vivado's elaborated design
// (synth_design -rtl, exported by rtl_export.tcl to rtl_netlist.txt); its result is in data/schem_check.js.
// The drawing below is made only from MODEL; the example values come from js/ecc.js (BEECC).
// UMD: window.BESCHEM in the browser, module.exports in Node (the check uses MODEL).
(function (root, factory) {
  const m = factory(root);
  if (typeof module === "object" && module.exports) module.exports = m; else root.BESCHEM = m;
})(typeof window !== "undefined" ? window : this, function (root) {
  "use strict";
  const K = [0, 1, 2, 3];

  // ------------------------------------------------------------------ MODEL (from rtl/burst_ecc_top.v and the blocks)
  // Layout in a 1200 x 600 box, signal flow left to right. On narrow screens the drawing is transposed (top to bottom).
  const OY = 30;                                    // room above the blocks for error_mask and its label
  const ENC_Y = (k) => OY + 70 + k * 122, DEC_Y = ENC_Y;
  const BLOCKS = [
    { id: "data_in", kind: "port", dir: "in", w: 16, x: 20, y: OY + 291, bw: 96, bh: 34, rtl: "rtl/burst_ecc_top.v: input [15:0] data_in" },
    { id: "error_mask", kind: "port", dir: "in", w: 32, x: 512, y: 6, bw: 116, bh: 34, rtl: "rtl/burst_ecc_top.v: input [31:0] error_mask" },
    ...K.map(k => ({ id: `ENC${k}`, kind: "enc", module: "hamming_enc", x: 186, y: ENC_Y(k), bw: 118, bh: 80, k,
      pins: [{ name: "data", dir: "in", w: 4 }, { name: "cw", dir: "out", w: 8 }], rtl: `rtl/burst_ecc_top.v: hamming_enc ENC${k} (.data(data_in[${4 * k + 3}:${4 * k}]), .cw(cw${k}))` })),
    { id: "IL", kind: "il", module: "interleaver", x: 376, y: OY + 70, bw: 70, bh: 446,
      pins: [...K.map(k => ({ name: `cw${k}`, dir: "in", w: 8 })), { name: "frame", dir: "out", w: 32 }], rtl: "rtl/burst_ecc_top.v: interleaver IL (...frame(frame_tx))" },
    { id: "FI", kind: "fi", module: "fault_injector", x: 520, y: OY + 70, bw: 100, bh: 446,
      pins: [{ name: "frame_in", dir: "in", w: 32 }, { name: "error_mask", dir: "in", w: 32 }, { name: "frame_out", dir: "out", w: 32 }], rtl: "rtl/burst_ecc_top.v: fault_injector FI (.frame_in(frame_tx), .error_mask(error_mask), .frame_out(frame_rx))" },
    { id: "DIL", kind: "dil", module: "deinterleaver", x: 694, y: OY + 70, bw: 70, bh: 446,
      pins: [{ name: "frame", dir: "in", w: 32 }, ...K.map(k => ({ name: `cw${k}`, dir: "out", w: 8 }))], rtl: "rtl/burst_ecc_top.v: deinterleaver DIL (.frame(frame_rx), .cw0(rcw0) ... .cw3(rcw3))" },
    ...K.map(k => ({ id: `DEC${k}`, kind: "dec", module: "hamming_dec", x: 836, y: DEC_Y(k), bw: 118, bh: 80, k,
      pins: [{ name: "cw", dir: "in", w: 8 }, { name: "data", dir: "out", w: 4 }, { name: "single_err", dir: "out", w: 1 }, { name: "double_err", dir: "out", w: 1 }],
      rtl: `rtl/burst_ecc_top.v: hamming_dec DEC${k} (.cw(rcw${k}), .data(data_out[${4 * k + 3}:${4 * k}]), .single_err(se${k}), .double_err(de${k}))` })),
    { id: "ORC", kind: "or", module: "OR of 4", x: 1040, y: OY + 540, bw: 54, bh: 44, out: "corrected", ins: K.map(k => `se${k}`), rtl: "rtl/burst_ecc_top.v: assign corrected = se0 | se1 | se2 | se3;" },
    { id: "ORU", kind: "or", module: "OR of 4", x: 1040, y: OY + 600, bw: 54, bh: 44, out: "uncorrectable", ins: K.map(k => `de${k}`), rtl: "rtl/burst_ecc_top.v: assign uncorrectable = de0 | de1 | de2 | de3;" },
    { id: "data_out", kind: "port", dir: "out", w: 16, x: 1100, y: OY + 70, bw: 104, bh: 446, tallPort: true, rtl: "rtl/burst_ecc_top.v: output [15:0] data_out" },
    { id: "corrected", kind: "port", dir: "out", w: 1, x: 1116, y: OY + 545, bw: 150, bh: 34, short: "corr.", rtl: "rtl/burst_ecc_top.v: output corrected" },
    { id: "uncorrectable", kind: "port", dir: "out", w: 1, x: 1116, y: OY + 605, bw: 150, bh: 34, short: "uncorr.", rtl: "rtl/burst_ecc_top.v: output uncorrectable" }
  ];
  const B = Object.fromEntries(BLOCKS.map(b => [b.id, b]));
  const cy = (b, f = 0.5) => b.y + b.bh * f, rx = (b) => b.x + b.bw;
  // Buses: net (the wire in burst_ecc_top), netLsb..netLsb+w-1, from one end to the other ends. [block, pin, pin lsb]
  // Points are the drawing; the bit mapping is what the check compares with Vivado.
  const BUSES = [
    ...K.map(k => ({ id: `din${k}`, net: "data_in", netLsb: 4 * k, w: 4, from: ["data_in", "data_in", 4 * k], to: [[`ENC${k}`, "data", 0]],
      pts: [[rx(B.data_in), cy(B.data_in)], [132, cy(B.data_in)], [132, cy(B[`ENC${k}`])], [B[`ENC${k}`].x, cy(B[`ENC${k}`])]], labSeg: -1 })),
    ...K.map(k => ({ id: `cw${k}`, net: `cw${k}`, netLsb: 0, w: 8, from: [`ENC${k}`, "cw", 0], to: [["IL", `cw${k}`, 0]],
      pts: [[rx(B[`ENC${k}`]), cy(B[`ENC${k}`])], [B.IL.x, cy(B[`ENC${k}`])]] })),
    { id: "frame_tx", net: "frame_tx", netLsb: 0, w: 32, from: ["IL", "frame", 0], to: [["FI", "frame_in", 0]], pts: [[rx(B.IL), OY + 330], [B.FI.x, OY + 330]] },
    { id: "error_mask", net: "error_mask", netLsb: 0, w: 32, from: ["error_mask", "error_mask", 0], to: [["FI", "error_mask", 0]],
      pts: [[B.error_mask.x + B.error_mask.bw / 2, B.error_mask.y + B.error_mask.bh], [B.error_mask.x + B.error_mask.bw / 2, B.FI.y]], lab: 0.5, labSide: 1 },
    { id: "frame_rx", net: "frame_rx", netLsb: 0, w: 32, from: ["FI", "frame_out", 0], to: [["DIL", "frame", 0]], pts: [[rx(B.FI), OY + 330], [B.DIL.x, OY + 330]] },
    ...K.map(k => ({ id: `rcw${k}`, net: `rcw${k}`, netLsb: 0, w: 8, from: ["DIL", `cw${k}`, 0], to: [[`DEC${k}`, "cw", 0]],
      pts: [[rx(B.DIL), cy(B[`DEC${k}`])], [B[`DEC${k}`].x, cy(B[`DEC${k}`])]] })),
    ...K.map(k => ({ id: `dout${k}`, net: "data_out", netLsb: 4 * k, w: 4, from: [`DEC${k}`, "data", 0], to: [["data_out", "data_out", 4 * k]],
      pts: [[rx(B[`DEC${k}`]), cy(B[`DEC${k}`], .25)], [B.data_out.x, cy(B[`DEC${k}`], .25)]], labAt: 0.86 })),
    ...K.map(k => ({ id: `se${k}`, net: `se${k}`, scalar: true, netLsb: 0, w: 1, from: [`DEC${k}`, "single_err", 0], to: [["ORC", `se${k}`, 0]],
      pts: [[rx(B[`DEC${k}`]), cy(B[`DEC${k}`], .6)], [1022 - 6 * k, cy(B[`DEC${k}`], .6)], [1022 - 6 * k, B.ORC.y + 36 - 9 * k], [B.ORC.x + 8, B.ORC.y + 36 - 9 * k]] })),
    ...K.map(k => ({ id: `de${k}`, net: `de${k}`, scalar: true, netLsb: 0, w: 1, from: [`DEC${k}`, "double_err", 0], to: [["ORU", `de${k}`, 0]],
      pts: [[rx(B[`DEC${k}`]), cy(B[`DEC${k}`], .85)], [992 - 6 * k, cy(B[`DEC${k}`], .85)], [992 - 6 * k, B.ORU.y + 36 - 9 * k], [B.ORU.x + 8, B.ORU.y + 36 - 9 * k]] })),
    { id: "corrected", net: "corrected", scalar: true, netLsb: 0, w: 1, from: ["ORC", "out", 0], to: [["corrected", "corrected", 0]], pts: [[rx(B.ORC), cy(B.ORC)], [B.corrected.x, cy(B.ORC)]] },
    { id: "uncorrectable", net: "uncorrectable", scalar: true, netLsb: 0, w: 1, from: ["ORU", "out", 0], to: [["uncorrectable", "uncorrectable", 0]], pts: [[rx(B.ORU), cy(B.ORU)], [B.uncorrectable.x, cy(B.ORU)]] }
  ];
  // rtl/interleaver.v: frame[4*i + k] = cw_k[i]; rtl/deinterleaver.v: cw_k[i] = frame[4*i + k]. One entry per frame bit.
  const IL_MAP = Array.from({ length: 32 }, (_, j) => ({ j, k: j % 4, i: Math.floor(j / 4) }));
  // rtl/hamming_enc.v: codeword positions 7..0 = d3 d2 d1 p4 d0 p2 p1 p0, and the parity equations
  const POS = ["p0", "p1", "p2", "d0", "p4", "d1", "d2", "d3"];          // POS[i] = the bit at codeword position i
  const ENC_EQ = {                                                       // parity bit -> the bits XORed (as written in the RTL)
    p1: ["d0", "d1", "d3"], p2: ["d0", "d2", "d3"], p4: ["d1", "d2", "d3"], p0: ["p1", "p2", "d0", "p4", "d1", "d2", "d3"]
  };
  // rtl/hamming_dec.v: syndrome, overall parity, which codeword bit each data bit comes from, flags
  const DEC_EQ = {
    s1: [1, 3, 5, 7], s2: [2, 3, 6, 7], s4: [4, 5, 6, 7], par_err: [0, 1, 2, 3, 4, 5, 6, 7],
    data_from: [3, 5, 6, 7],               // data[b] = cw[data_from[b]] ^ (par_err & (syn == data_from[b]))
    single_err: "par_err", double_err: "~par_err & (syn != 0)"
  };
  const MODEL = { BLOCKS, BUSES, IL_MAP, POS, ENC_EQ, DEC_EQ, SIZE: [1300, 690], ORDER: ["data_in", "ENC0", "ENC1", "ENC2", "ENC3", "IL", "error_mask", "FI", "DIL", "DEC0", "DEC1", "DEC2", "DEC3", "ORC", "ORU", "data_out", "corrected", "uncorrectable"] };
  if (typeof document === "undefined") return { MODEL };

  // ------------------------------------------------------------------ drawing
  const G = root.gsap;
  const reduce = root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const bit = (v, i) => (v >>> i) & 1;
  const hx = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
  const XOR = "\u2295";
  // the example used everywhere on the page: data_in 0xA3C5, 4-bit burst starting at bit 12 (simulation, js/ecc.js)
  const example = () => { const E = root.BEECC, mask = E.burstMask(4, 12); return { data_in: 0xA3C5, len: 4, start: 12, mask, r: E.top(0xA3C5, mask) }; };

  function create(host, opts = {}) {
    const tall = () => host.clientWidth < 700;                      // narrow: draw top to bottom
    let T = tall(), tl = null, hl = null, sticky = null, detail = null, lastFocus = null;
    const ex = example();
    const P = (x, y) => T ? [y, x] : [x, y];                         // transpose for narrow screens
    const [VW, VH] = T ? [MODEL.SIZE[1], MODEL.SIZE[0]] : MODEL.SIZE;

    host.innerHTML = `
      <div class="sc-stage" id="sc-stage">
        <svg class="schem${T ? " tall" : ""}" id="schem" viewBox="0 0 ${VW} ${VH}" role="group" aria-label="Schematic of burst_ecc_top. Tab to a block to read about it; Enter opens its inside view."></svg>
        <div class="sc-info" id="sc-info" aria-live="polite"></div>
      </div>
      <div class="sc-detail" id="sc-detail" role="dialog" aria-modal="false" aria-labelledby="scd-title" hidden></div>`;
    const svg = host.querySelector("#schem"), info = host.querySelector("#sc-info"), dbox = host.querySelector("#sc-detail"), stage = host.querySelector("#sc-stage");
    const NS = "http://www.w3.org/2000/svg";
    const mk = (tag, attrs, parent, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; (parent || svg).appendChild(e); return e; };
    const layers = { bus: mk("g", { class: "sc-buses" }), blk: mk("g", { class: "sc-blocks" }), fx: mk("g", { class: "sc-fx" }) };

    // buses: one thick line per bus with its width ("8 bits"); the single wires are drawn too but shown only on hover
    const busEl = {};
    for (const b of BUSES) {
      const pts = b.pts.map(p => P(p[0], p[1]));
      const d = "M" + pts.map(p => p.join(" ")).join(" L");
      const g = mk("g", { class: `sc-bus${b.w > 1 ? " multi" : ""}`, "data-id": b.id, "data-ends": [b.from[0], ...b.to.map(t => t[0])].join(" ") }, layers.bus);
      const main = mk("path", { d, class: "sc-wire" }, g);
      // single wires: w thin lines, spread across the bus (shown on hover)
      if (b.w > 1) {
        const sw = mk("g", { class: "sc-bits" }, g);
        const n = b.w, gap = Math.min(1.6, 18 / n);
        for (let i = 0; i < n; i++) {
          const o = (i - (n - 1) / 2) * gap;
          const q = offsetPath(pts, o);
          mk("path", { d: "M" + q.map(p => p.join(" ")).join(" L"), class: "sc-bit" }, sw);
        }
      }
      // label at the middle of the longest straight piece (or at b.lab along the path)
      const lp = labelPoint(pts, b.lab, b.labSeg, b.labAt);
      let lab = null;
      if (b.w > 1) {
        const txt = b.id === "frame_tx" ? "frame_tx" : b.id === "frame_rx" ? "frame_rx" : `${b.w} bits`;
        lab = mk("text", { x: lp.x + (lp.vert ? 8 : 0), y: lp.y + (lp.vert ? 4 : -9), class: "sc-blab", "text-anchor": lp.vert ? "start" : "middle" }, g, txt);
        if (b.id === "frame_tx" || b.id === "frame_rx") mk("text", { x: lp.x + (lp.vert ? 8 : 0), y: lp.y + (lp.vert ? 22 : 22), class: "sc-blab sub", "text-anchor": lp.vert ? "start" : "middle" }, g, "32 bits");
      }
      busEl[b.id] = { g, main, lab, len: () => main.getTotalLength(), pts };
    }
    // blocks
    const blkEl = {};
    for (const b of BLOCKS) {
      const [x, y] = P(b.x, b.y), [w, h] = T ? [b.bh, b.bw] : [b.bw, b.bh];
      const name = b.id === "ORC" || b.id === "ORU" ? "OR" : b.id;
      const g = mk("g", { class: `sc-blk ${b.kind}`, "data-id": b.id, tabindex: "0", role: "button",
        "aria-label": `${b.id}${b.module ? ", " + b.module : ""}. ${portsText(b)} Press Enter to see inside.` }, layers.blk);
      if (b.kind === "or") {
        mk("path", { d: orPath(x, y, w, h), class: "sc-box" }, g);
        mk("text", { x: x + w / 2, y: y + h / 2 + 5, class: "sc-name sm", "text-anchor": "middle" }, g, "OR");
      } else if (b.kind === "port") {
        mk("rect", { x, y, width: w, height: h, rx: Math.min(w, h) / 2, class: "sc-box" }, g);
        const rot = h > w * 1.5 && !b.tallPort;          // narrow upright pill (top-to-bottom drawing): turn the name
        mk("text", { x: x + w / 2, y: y + h / 2 + 5, class: "sc-name port", "text-anchor": "middle", ...(rot ? { transform: `rotate(-90 ${x + w / 2} ${y + h / 2})` } : {}) }, g, b.id);
        if (b.tallPort) mk("text", { x: x + w / 2, y: y + h / 2 + 26, class: "sc-mod", "text-anchor": "middle" }, g, "16 bits");
      } else {
        mk("rect", { x, y, width: w, height: h, rx: 6, class: "sc-box" }, g);
        const tallBox = h > w * 2;
        mk("text", { x: x + w / 2, y: tallBox ? y + 28 : y + h / 2 - 2, class: "sc-name", "text-anchor": "middle" }, g, name);
        if (!tallBox || b.kind !== "il") mk("text", { x: x + w / 2, y: tallBox ? y + 48 : y + h / 2 + 18, class: "sc-mod", "text-anchor": "middle" }, g,
          b.kind === "enc" ? "4 \u2192 8" : b.kind === "dec" ? "8 \u2192 4" : b.kind === "fi" ? "32 XOR" : "");
      }
      // status badge used by the burst animation (hidden until then)
      // the value shown after the burst: below the block, or (top-to-bottom drawing, where wires run below) inside it / beside a port
      const sp = b.tallPort ? [x + w / 2, y + h / 2 + 52, "middle"] : !T ? [x + w / 2, y + h + 18, "middle"]
        : b.kind === "port" ? (b.dir === "out" ? [x + w / 2, y + h + 24, "middle"] : [x + w + 6, y + h / 2 + 5, "start"]) : b.kind === "or" ? [x + w + 4, y + h / 2 + 5, "start"] : [x + w / 2, y + h - 10, "middle"];
      const sb = mk("text", { x: sp[0], y: sp[1], class: "sc-stat", "text-anchor": sp[2] }, g, "");
      blkEl[b.id] = { g, stat: sb, box: g.querySelector(".sc-box") };
      // a pointer highlight dims the other blocks: not while the animation draws them (a page scrolled under a resting
      // mouse would otherwise fade the drawing), and it ends when the pointer leaves the block
      g.addEventListener("pointerenter", () => { if (!tl) highlight(b.id, true); });
      g.addEventListener("pointerleave", () => { if (hl === b.id && document.activeElement !== g) highlight(null); });
      g.addEventListener("focus", () => highlight(b.id, true));
      g.addEventListener("click", () => openDetail(b.id));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(b.id); } });
    }
    svg.addEventListener("pointerleave", () => highlight(null));
    host.addEventListener("focusout", (e) => { if (!host.contains(e.relatedTarget)) highlight(null); });
    showInfo(null);

    // ---------- hover / focus
    function highlight(id, keepInfo) {
      hl = id;
      svg.classList.toggle("hl", !!id);
      for (const k in blkEl) blkEl[k].g.classList.toggle("on", k === id);
      for (const b of BUSES) busEl[b.id].g.classList.toggle("on", !!id && (b.from[0] === id || b.to.some(t => t[0] === id)));
      if (id) { sticky = id; showInfo(id); }
    }
    function portsText(b) {
      if (b.kind === "port") return `${b.dir === "in" ? "Input" : "Output"}, ${b.w} bit${b.w > 1 ? "s" : ""}.`;
      if (b.kind === "or") return `Inputs ${b.ins.join(", ")} (1 bit each). Output ${b.out} (1 bit).`;
      const ins = b.pins.filter(p => p.dir === "in"), outs = b.pins.filter(p => p.dir === "out");
      return `In: ${ins.map(p => `${p.name} ${p.w} bit${p.w > 1 ? "s" : ""}`).join(", ")}. Out: ${outs.map(p => `${p.name} ${p.w} bit${p.w > 1 ? "s" : ""}`).join(", ")}.`;
    }
    function showInfo(id) {
      if (!id) { info.innerHTML = `<p class="sci-hint">Point at a block, or Tab to it, to see its inputs and outputs. Click or press Enter to look inside.</p>`; return; }
      const b = B[id];
      info.innerHTML = `<p class="sci-name"><b>${esc(b.id === "ORC" ? "corrected logic" : b.id === "ORU" ? "uncorrectable logic" : b.id)}</b>${b.module ? `<span>${esc(b.module)}</span>` : ""}</p>
        <p class="sci-io">${esc(portsText(b))}</p>
        <button class="btn btn-ghost btn-xs" type="button" id="sci-go">See details<span class="pulse"></span></button>`;
      info.querySelector("#sci-go").addEventListener("click", () => openDetail(id));
    }

    // ---------- detail view (replaces the drawing in the page flow; Esc or Back closes)
    function openDetail(id) {
      lastFocus = blkEl[id] ? blkEl[id].g : null;
      detail = id;
      dbox.innerHTML = detailHTML(id, ex);
      stage.hidden = true; dbox.hidden = false;
      const back = dbox.querySelector(".scd-back");
      back.addEventListener("click", closeDetail);
      back.focus({ preventScroll: true });
      const top = host.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 76) - 16;
      scrollTo({ top, behavior: "auto" });        // the inside view starts just under the fixed bar
      if (G && !reduce) G.fromTo(dbox.children, { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: .35, stagger: .05, clearProps: "opacity,transform,translate" });   // opacity only: Back stays focusable while it fades in
      if (opts.onDetail) opts.onDetail(id);
    }
    function closeDetail() {
      if (!detail) return;
      detail = null; dbox.hidden = true; dbox.innerHTML = ""; stage.hidden = false;
      if (lastFocus) lastFocus.focus({ preventScroll: false });
      if (opts.onDetail) opts.onDetail(null);
    }
    const onKey = (e) => { if (e.key === "Escape" && detail) { e.preventDefault(); closeDetail(); } };
    document.addEventListener("keydown", onKey);

    // ---------- animation: blocks in signal order, wires to the next block, then the 4-bit burst spreads (about 6 s)
    const r = ex.r;
    const hitK = K.map(k => { let v = (r.cw[k] ^ r.rcw[k]) & 0xFF, n = 0; while (v) { n += v & 1; v >>>= 1; } return n; });
    const flipped = (() => { let v = ex.mask, n = 0; while (v) { n += v & 1; v >>>= 1; } return n; })();
    function finalState(on) {
      host.classList.toggle("burst", on);
      busEl.error_mask.g.classList.toggle("red", on && ex.mask !== 0);
      busEl.frame_rx.g.classList.toggle("red", on && flipped > 0);
      K.forEach(k => {
        busEl[`rcw${k}`].g.classList.toggle("red", on && hitK[k] > 0);
        const d = r.dec[k], st = blkEl[`DEC${k}`].stat;
        // what this decoder did, from its flags (rtl/hamming_dec.v flips only a data bit at position syn: 3, 5, 6 or 7)
        st.textContent = on ? (d.double_err ? "flagged" : !d.single_err ? "no error seen"
          : MODEL.DEC_EQ.data_from.includes(d.syn) ? `flipped d${MODEL.DEC_EQ.data_from.indexOf(d.syn)}` : "no data bit changed") : "";
        st.setAttribute("class", "sc-stat" + (on ? (d.double_err ? " w" : d.single_err ? " ok" : "") : ""));
      });
      blkEl.FI.stat.textContent = on ? `${flipped} bits flipped` : "";
      blkEl.FI.stat.setAttribute("class", "sc-stat" + (on && flipped ? " al" : ""));
      blkEl.corrected.stat.textContent = on ? `= ${r.corrected}` : "";
      blkEl.uncorrectable.stat.textContent = on ? `= ${r.uncorrectable}` : "";
      blkEl.data_out.stat.textContent = on ? hx(r.data_out, 4) : "";
      blkEl.data_in.stat.textContent = on ? hx(ex.data_in, 4) : "";
      blkEl.error_mask.stat.textContent = "";
      for (const k of ["corrected", "uncorrectable", "data_out", "data_in"]) blkEl[k].stat.setAttribute("class", "sc-stat" + (on ? " ok" : ""));
    }
    // Every element the timeline animates, and a reset that removes all inline values it may have left.
    const animated = () => svg.querySelectorAll(".sc-blk, .sc-blab, .sc-stat");
    function clearInline() {
      if (G) { G.killTweensOf(animated()); G.set(animated(), { clearProps: "opacity,visibility,transform,translate,rotate,scale" }); }
      svg.querySelectorAll(".sc-wire").forEach(p => { if (G) G.killTweensOf(p); p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; });
      svg.querySelectorAll(".sc-dot").forEach(d => { if (G) G.killTweensOf(d); d.remove(); });
    }
    // The finished schematic, complete, whatever interrupted the animation (end, timer, hidden tab, Replay, leaving)
    let guard = 0;
    function settle() {
      clearTimeout(guard); guard = 0;
      if (tl) { const t = tl; tl = null; t.progress(1, true); t.kill(); }
      clearInline();
      finalState(true);
    }
    const onHide = () => { if (document.hidden && tl) settle(); };
    document.addEventListener("visibilitychange", onHide);
    function play(instant) {
      clearTimeout(guard); guard = 0;
      if (tl) { tl.kill(); tl = null; }
      clearInline();
      finalState(false);
      if (hl && !(instant || !G || reduce)) highlight(null);
      if (!G || reduce || instant || document.hidden) { finalState(true); return null; }
      tl = G.timeline({ onComplete: settle });
      const at = { data_in: 0, ENC0: .25, ENC1: .35, ENC2: .45, ENC3: .55, IL: .95, error_mask: 1.3, FI: 1.4, DIL: 1.85, DEC0: 2.2, DEC1: 2.3, DEC2: 2.4, DEC3: 2.5, ORC: 2.85, ORU: 2.95, data_out: 3.0, corrected: 3.2, uncorrectable: 3.3 };
      for (const id in at) tl.fromTo(blkEl[id].g, { autoAlpha: 0, y: T ? 0 : 8, x: T ? 8 : 0 }, { autoAlpha: 1, x: 0, y: 0, duration: .35, ease: "power2.out" }, at[id]);
      for (const b of BUSES) {
        const p = busEl[b.id].main, L = p.getTotalLength(), t0 = Math.max(at[b.from[0]] + .2, at[b.to[0][0]] - .3);
        tl.fromTo(p, { strokeDasharray: L, strokeDashoffset: L }, { strokeDashoffset: 0, duration: .35, ease: "none",
          onComplete: () => { p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; } }, t0);
        if (busEl[b.id].lab) tl.fromTo(busEl[b.id].g.querySelectorAll(".sc-blab"), { autoAlpha: 0 }, { autoAlpha: 1, duration: .25 }, t0 + .3);
      }
      // the burst: error_mask turns red, FI flips 4 bits, red bits run down the 4 rcw buses, each decoder fixes one
      tl.add(() => { busEl.error_mask.g.classList.add("red"); dots("error_mask", 4, "al"); }, 3.7)
        .add(() => { busEl.frame_rx.g.classList.add("red"); blkEl.FI.stat.textContent = `${flipped} bits flipped`; blkEl.FI.stat.setAttribute("class", "sc-stat al"); dots("frame_rx", flipped, "al"); }, 4.2)
        .add(() => K.forEach(k => { if (hitK[k]) { busEl[`rcw${k}`].g.classList.add("red"); dots(`rcw${k}`, hitK[k], "al"); } }), 4.75)
        .add(() => finalState(true), 5.5);
      tl.fromTo(host.querySelectorAll(".sc-stat"), { autoAlpha: 0 }, { autoAlpha: 1, duration: .3 }, 5.5);
      // a timer that does not depend on animation frames: if frames stall, the schematic is still completed
      guard = setTimeout(settle, (tl.duration() + 1.5) * 1000);
      return tl;
    }
    // small red dots that travel along a bus (n of them, one per flipped bit)
    function dots(id, n, cls) {
      if (!G || reduce) return;
      const p = busEl[id].main, L = p.getTotalLength();
      for (let i = 0; i < n; i++) {
        const c = mk("circle", { r: 5, class: `sc-dot ${cls}` }, layers.fx);
        const o = { s: 0 };
        G.to(o, { s: 1, duration: .55, delay: i * .08, ease: "power1.inOut", onUpdate: () => { const q = p.getPointAtLength(o.s * L); c.setAttribute("cx", q.x); c.setAttribute("cy", q.y); },
          onComplete: () => G.to(c, { autoAlpha: 0, duration: .25, onComplete: () => c.remove() }) });
      }
    }
    const api = {
      replay: (instant) => play(!!instant),
      open: openDetail, close: closeDetail, highlight,
      state: () => ({ detail, hl, tall: T }),
      settle,
      destroy() { clearTimeout(guard); document.removeEventListener("visibilitychange", onHide); if (tl) tl.kill(); document.removeEventListener("keydown", onKey); host.innerHTML = ""; }
    };
    return api;
  }

  // ------------------------------------------------------------------ geometry helpers
  function offsetPath(pts, o) {
    // shift each segment sideways by o (orthogonal segments only, which is all this drawing uses)
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(pts.length - 1, i + 1)];
      const n1 = norm(a, b), n2 = norm(b, c);
      const nx = (i === 0 ? n2 : i === pts.length - 1 ? n1 : [n1[0] + n2[0], n1[1] + n2[1]]);
      out.push([b[0] + nx[0] * o, b[1] + nx[1] * o]);
    }
    return out;
  }
  function norm(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }
  function labelPoint(pts, f, seg, at) {
    let best = null, total = 0;
    const segs = [];
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push([pts[i - 1], pts[i], l]); total += l; }
    if (seg != null || at != null) {
      const [a, b] = segs[seg == null ? 0 : (seg < 0 ? segs.length + seg : seg)], t = at == null ? .5 : at;
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, vert: Math.abs(b[0] - a[0]) < 1 };
    }
    if (f != null) {
      let d = f * total;
      for (const [a, b, l] of segs) { if (d <= l) { const t = d / l; return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, vert: Math.abs(b[0] - a[0]) < 1 }; } d -= l; }
    }
    for (const s of segs) if (!best || s[2] > best[2]) best = s;
    const [a, b] = best;
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, vert: Math.abs(b[0] - a[0]) < 1 };
  }
  function orPath(x, y, w, h) {
    return `M${x} ${y} Q${x + w * .35} ${y + h / 2} ${x} ${y + h} Q${x + w * .7} ${y + h} ${x + w} ${y + h / 2} Q${x + w * .7} ${y} ${x} ${y} Z`;
  }

  // ------------------------------------------------------------------ detail views (all values from js/ecc.js)
  function detailHTML(id, ex) {
    const b = B[id], r = ex.r;
    const cells = (v, n, cls = () => "", lab = null) => {
      let s = "";
      for (let i = n - 1; i >= 0; i--) s += `<i class="${bit(v, i) ? "on" : ""} ${cls(i)}${i % 4 === 0 && i ? " gap" : ""}" title="bit ${i}">${bit(v, i)}${lab ? `<small>${lab(i)}</small>` : ""}</i>`;
      return `<span class="cells c${n}">${s}</span>`;
    };
    const exNote = `<p class="scd-ex"><span class="mtag sim" title="js/ecc.js (checked against Vivado xsim: dashboard/verify/js_check_result.txt)">simulation</span>
      Example values: data_in ${hx(ex.data_in, 4)}, 4-bit burst at bit 12 (error_mask ${hx(ex.mask, 8)}).</p>`;
    const head = (title, sub) => `<div class="scd-head"><button class="btn btn-ghost btn-xs scd-back" type="button">Back to the schematic<span class="pulse"></span></button>
      <h3 class="scd-title" id="scd-title">${title}</h3><p class="scd-sub">${sub}</p></div>`;
    const src = (f) => `<p class="scd-src">From <code>${f}</code>. Esc or Back closes this view.</p>`;
    if (b.kind === "enc") {
      const k = b.k, nib = (ex.data_in >>> (4 * k)) & 15, cw = r.cw[k];
      const val = (n) => n[0] === "d" ? bit(nib, Number(n[1])) : bit(cw, POS.indexOf(n));
      const eq = (p) => `<tr><th>${p}</th><td>= ${ENC_EQ[p].join(` ${XOR} `)}</td><td>= ${ENC_EQ[p].map(val).join(` ${XOR} `)} = <b>${val(p)}</b></td></tr>`;
      return head(`ENC${k}: Hamming encoder`, `4 data bits in (data_in[${4 * k + 3}:${4 * k}]), 8-bit codeword out (cw${k}). Three check bits p1, p2, p4 and one overall parity bit p0.`) +
        `<div class="scd-row"><span class="scd-lab">data</span>${cells(nib, 4, () => "", (i) => "d" + i)}<b class="scd-hex">${hx(nib, 1)}</b></div>
         <div class="scd-row"><span class="scd-lab">cw${k}</span>${cells(cw, 8, (i) => POS[i][0] === "p" ? "par" : "", (i) => POS[i])}<b class="scd-hex">${hx(cw, 2)}</b></div>
         <table class="scd-eq"><tbody>${["p1", "p2", "p4", "p0"].map(eq).join("")}</tbody></table>
         <p class="scd-txt">Positions 7..0 hold d3 d2 d1 p4 d0 p2 p1 p0. p0 makes the XOR of all 8 bits equal 0.</p>` + exNote + src("rtl/hamming_enc.v");
    }
    if (b.kind === "il" || b.kind === "dil") {
      const isIL = b.kind === "il", fr = isIL ? r.frame_tx : r.frame_rx;
      let grid = "";
      for (let j = 31; j >= 0; j--) { const m = IL_MAP[j]; grid += `<i class="k${m.k}${bit(ex.mask, j) && !isIL ? " al" : ""}${j % 4 === 0 && j ? " gap" : ""}"><b>${bit(fr, j)}</b><small>${j}</small><em>cw${m.k}[${m.i}]</em></i>`; }
      const rows = K.map(k => `<div class="scd-row"><span class="scd-lab k${k}">${isIL ? "cw" : "rcw"}${k}</span>${cells(isIL ? r.cw[k] : r.rcw[k], 8, (i) => !isIL && bit(ex.mask, 4 * i + k) ? "al" : "")}<b class="scd-hex">${hx(isIL ? r.cw[k] : r.rcw[k], 2)}</b></div>`).join("");
      return head(isIL ? "IL: interleaver" : "DIL: deinterleaver", isIL ? "Only wires, no logic. frame[4i + k] = cw_k[i]: bit i of codeword k goes to frame bit 4i + k, so neighbouring frame bits come from different codewords."
                                                                      : "Only wires, no logic. It undoes the interleaver: rcw_k[i] = frame[4i + k]. A burst of neighbouring frame bits is shared out over the 4 codewords.") +
        (isIL ? rows : "") + `<p class="scd-cap">${isIL ? "frame_tx" : "frame_rx"}, bit 31 on the left. Each cell: the bit, its frame position, and the codeword bit it carries.</p>
        <div class="scd-map">${grid}</div>` + (isIL ? "" : rows) + exNote + src(isIL ? "rtl/interleaver.v" : "rtl/deinterleaver.v");
    }
    if (b.kind === "fi") {
      return head("FI: fault injector", "32 XOR gates, one per frame bit: frame_out[j] = frame_in[j] " + XOR + " error_mask[j]. Every 1 in the mask flips that bit; a 0 leaves it alone.") +
        `<div class="scd-row"><span class="scd-lab">frame_in</span>${cells(r.frame_tx, 32)}</div>
         <div class="scd-row"><span class="scd-lab">error_mask</span>${cells(ex.mask, 32, (i) => bit(ex.mask, i) ? "al" : "")}</div>
         <div class="scd-row"><span class="scd-lab">frame_out</span>${cells(r.frame_rx, 32, (i) => bit(ex.mask, i) ? "al" : "")}</div>
         <p class="scd-txt">In this design the mask is an input, so a test can put the burst anywhere. Bits ${ex.start + ex.len - 1}..${ex.start} are flipped here.</p>` + exNote + src("rtl/fault_injector.v");
    }
    if (b.kind === "dec") {
      const k = b.k, c = r.rcw[k], d = r.dec[k];
      const cv = (i) => bit(c, i);
      const sv = (n) => DEC_EQ[n].map(cv);
      const s1 = d.syn & 1, s2 = (d.syn >> 1) & 1, s4 = (d.syn >> 2) & 1;
      const row = (n, v) => `<tr><th>${n}</th><td>= ${DEC_EQ[n].map(i => "c" + i).join(` ${XOR} `)}</td><td>= ${sv(n).join(` ${XOR} `)} = <b>${v}</b></td></tr>`;
      const df = DEC_EQ.data_from, dec = d.par ? (df.includes(d.syn) ? `parity wrong, syn = ${d.syn}: treated as one error, data bit d${df.indexOf(d.syn)} (position ${d.syn}) is flipped`
                                                        : `parity wrong, syn = ${d.syn}: treated as one error, but position ${d.syn} is check bit ${POS[d.syn]}, so no data bit is changed`)
                        : d.syn ? `parity right but syn = ${d.syn}: two errors, flagged, not corrected` : "parity right and syn = 0: no error seen";
      return head(`DEC${k}: Hamming decoder`, `8-bit codeword in (rcw${k}), 4 data bits out (data_out[${4 * k + 3}:${4 * k}]) and two flags.`) +
        `<div class="scd-row"><span class="scd-lab">rcw${k}</span>${cells(c, 8, (i) => bit(r.cw[k] ^ c, i) ? "al" : "", (i) => "c" + i)}<b class="scd-hex">${hx(c, 2)}</b></div>
         <table class="scd-eq"><tbody>${row("s1", s1)}${row("s2", s2)}${row("s4", s4)}${row("par_err", d.par)}</tbody></table>
         <p class="scd-txt">syn = {s4, s2, s1} = <b>${d.syn}</b>. If there is exactly one error, this is its position.</p>
         <table class="scd-rule"><thead><tr><th>par_err</th><th>syn</th><th>meaning</th><th>flags</th></tr></thead><tbody>
           <tr class="${!d.par && !d.syn ? "now" : ""}"><td>0</td><td>0</td><td>no error seen</td><td>none</td></tr>
           <tr class="${d.par ? "now" : ""}"><td>1</td><td>any</td><td>treated as one error: flip the data bit at position syn, if there is one</td><td>single_err = 1</td></tr>
           <tr class="${!d.par && d.syn ? "now" : ""}"><td>0</td><td>not 0</td><td>two errors: detect only</td><td>double_err = 1</td></tr></tbody></table>
         <p class="scd-txt">Correction: data[b] = cw[pos] ${XOR} (par_err &amp; (syn == pos)), with pos = ${DEC_EQ.data_from.join(", ")} for data[0..3]. Only these data positions can be flipped.
           single_err = par_err; double_err = (not par_err) and syn &ne; 0.</p>
         <div class="scd-row"><span class="scd-lab">data</span>${cells(d.data, 4, (i) => bit(d.data, i) !== bit(ex.data_in, 4 * k + i) ? "al" : "", (i) => "d" + i)}<b class="scd-hex">${hx(d.data, 1)}</b>
           <span class="flag ${d.single_err ? "up" : ""}">single_err = ${d.single_err}</span><span class="flag ${d.double_err ? "up" : ""}">double_err = ${d.double_err}</span></div>
         <p class="scd-txt">This example: ${dec}.</p>` + exNote + src("rtl/hamming_dec.v");
    }
    if (b.kind === "or") {
      const isC = id === "ORC", fl = K.map(k => isC ? r.dec[k].single_err : r.dec[k].double_err);
      return head(isC ? "corrected flag" : "uncorrectable flag", `${b.out} = ${b.ins.join(" | ")}: 1 when any decoder ${isC ? "saw odd parity (single_err = 1, treated as one error)" : "saw even parity with a syndrome that is not 0 (double_err = 1)"}.`) +
        `<div class="scd-row">${b.ins.map((n, k) => `<span class="flag ${fl[k] ? "up" : ""}">${n} = ${fl[k]}</span>`).join("")}<span class="scd-arrow">&rarr;</span>
          <span class="flag ${(isC ? r.corrected : r.uncorrectable) ? "up" : ""}">${b.out} = ${isC ? r.corrected : r.uncorrectable}</span></div>
         <p class="scd-txt">${isC ? "Careful: corrected = 1 only says a decoder saw odd parity. With a long burst the syndrome points at a wrong place, so the decoder changes the wrong data bit or nothing at all, and the data can still be wrong (see chapter 6)." : "When this is 1 the data must not be used."}</p>` + exNote + src("rtl/burst_ecc_top.v");
    }
    // ports
    const v = id === "data_in" ? hx(ex.data_in, 4) : id === "error_mask" ? hx(ex.mask, 8) : id === "data_out" ? hx(r.data_out, 4) : String(r[id]);
    const what = { data_in: "The 16-bit word to protect. Each 4-bit nibble goes to its own encoder.", error_mask: "Which frame bits to flip. A burst of length L at start s is L ones in a row from bit s.",
                   data_out: "The 16 data bits after decoding: one nibble from each decoder.", corrected: "1 when any decoder saw odd parity and treated it as one error. It does not prove the data is right.", uncorrectable: "1 when any decoder found a double error." }[id];
    return head(`${id}`, `${b.dir === "in" ? "Input" : "Output"} of burst_ecc_top, ${b.w} bit${b.w > 1 ? "s" : ""}. ${what}`) +
      `<p class="scd-txt">In the example: <b>${id} = ${v}</b>.</p>` + exNote + src("rtl/burst_ecc_top.v");
  }

  return { MODEL, create, example };
});
