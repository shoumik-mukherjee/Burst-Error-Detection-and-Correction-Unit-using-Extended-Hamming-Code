// dashboard/js/ecc.js -- a JavaScript copy of the RTL in rtl/, line for line. No clock: every function is pure logic.
// Used by the Demo page in SIMULATION MODE. Checked bit by bit against Vivado xsim by dashboard/verify/check_js.js
// (result in dashboard/verify/js_check_result.txt). Browser: window.BEECC. Node: module.exports (for the check).
(function (root) {
  "use strict";
  const bit = (v, i) => (v >>> i) & 1;

  // rtl/hamming_enc.v -- position: 7 6 5 4 3 2 1 0 = d3 d2 d1 p4 d0 p2 p1 p0
  function enc(data) {
    const d0 = bit(data, 0), d1 = bit(data, 1), d2 = bit(data, 2), d3 = bit(data, 3);
    const p1 = d0 ^ d1 ^ d3;                       // assign p1 = data[0] ^ data[1] ^ data[3];
    const p2 = d0 ^ d2 ^ d3;                       // assign p2 = data[0] ^ data[2] ^ data[3];
    const p4 = d1 ^ d2 ^ d3;                       // assign p4 = data[1] ^ data[2] ^ data[3];
    const p0 = p1 ^ p2 ^ d0 ^ p4 ^ d1 ^ d2 ^ d3;   // assign p0 = p1 ^ p2 ^ data[0] ^ p4 ^ data[1] ^ data[2] ^ data[3];
    return (d3 << 7) | (d2 << 6) | (d1 << 5) | (p4 << 4) | (d0 << 3) | (p2 << 2) | (p1 << 1) | p0;   // assign cw = {...};
  }

  // rtl/hamming_dec.v
  function dec(cw) {
    const c = (i) => bit(cw, i);
    const s1 = c(1) ^ c(3) ^ c(5) ^ c(7);
    const s2 = c(2) ^ c(3) ^ c(6) ^ c(7);
    const s4 = c(4) ^ c(5) ^ c(6) ^ c(7);
    const syn = (s4 << 2) | (s2 << 1) | s1;
    const par = c(0) ^ c(1) ^ c(2) ^ c(3) ^ c(4) ^ c(5) ^ c(6) ^ c(7);
    const single_err = par;
    const double_err = (par ^ 1) & (syn !== 0 ? 1 : 0);
    const fix = (pos) => par & (syn === pos ? 1 : 0);
    const data = (c(3) ^ fix(3)) | ((c(5) ^ fix(5)) << 1) | ((c(6) ^ fix(6)) << 2) | ((c(7) ^ fix(7)) << 3);
    return { data, single_err, double_err, syn, par };
  }

  // rtl/interleaver.v: frame[4*i + k] = cw_k[i]
  function interleave(cw) {
    let f = 0;
    for (let i = 0; i < 8; i++) for (let k = 0; k < 4; k++) f += bit(cw[k], i) * 2 ** (4 * i + k);
    return f >>> 0;
  }
  // rtl/deinterleaver.v: cw_k[i] = frame[4*i + k]
  function deinterleave(frame) {
    const cw = [0, 0, 0, 0];
    for (let i = 0; i < 8; i++) for (let k = 0; k < 4; k++) cw[k] |= bit(frame, 4 * i + k) << i;
    return cw;
  }
  // rtl/fault_injector.v: frame_out = frame_in ^ error_mask
  const inject = (frame, mask) => (frame ^ mask) >>> 0;

  // rtl/burst_ecc_top.v -- also returns every internal signal, for the page and the check
  function top(data_in, error_mask) {
    data_in &= 0xFFFF; error_mask >>>= 0;
    const cw = [0, 1, 2, 3].map(k => enc((data_in >>> (4 * k)) & 15));        // ENC0..ENC3
    const frame_tx = interleave(cw);                                          // IL
    const frame_rx = inject(frame_tx, error_mask);                            // FI
    const rcw = deinterleave(frame_rx);                                       // DIL
    const d = rcw.map(dec);                                                   // DEC0..DEC3
    const data_out = d.reduce((v, r, k) => v | (r.data << (4 * k)), 0);
    return { data_in, error_mask, cw, frame_tx, frame_rx, rcw, dec: d, data_out,
             corrected: d.some(r => r.single_err) ? 1 : 0, uncorrectable: d.some(r => r.double_err) ? 1 : 0 };
  }

  // system B of tb/tb_burst.v (no interleaving): frame = {cw3, cw2, cw1, cw0}; used only to check the counts
  function topNoInterleave(data_in, error_mask) {
    data_in &= 0xFFFF;
    const cw = [0, 1, 2, 3].map(k => enc((data_in >>> (4 * k)) & 15));
    const frame = ((cw[3] << 24) | (cw[2] << 16) | (cw[1] << 8) | cw[0]) >>> 0;
    const bad = inject(frame, error_mask >>> 0);
    const d = [0, 1, 2, 3].map(k => dec((bad >>> (8 * k)) & 0xFF));
    const data_out = d.reduce((v, r, k) => v | (r.data << (4 * k)), 0);
    return { data_out, corrected: d.some(r => r.single_err) ? 1 : 0, uncorrectable: d.some(r => r.double_err) ? 1 : 0 };
  }

  // burst mask as in tb/tb_burst.v: mask = ((1 << len) - 1) << start. Length 0 gives 0.
  // The start is limited so the burst never runs past bit 31: start <= 32 - len.
  function burstMask(len, start) {
    len = Math.max(0, Math.min(32, len | 0));
    if (len === 0) return 0;
    start = Math.max(0, Math.min(32 - len, start | 0));
    return ((2 ** len - 1) * 2 ** start) >>> 0;
  }
  const maxStart = (len) => (len <= 0 ? 31 : 32 - len);

  // verdict, same rules as tb/tb_burst.v (uncorrectable first, then data compare), with NO ERROR split out of
  // "data correct" when neither flag is set
  function verdict(data_in, r) {
    if (r.uncorrectable) return "DETECTED";
    if (r.data_out === (data_in & 0xFFFF)) return r.corrected ? "CORRECTED" : "NO ERROR";
    return "SILENT ERROR";
  }

  const api = { enc, dec, interleave, deinterleave, inject, top, topNoInterleave, burstMask, maxStart, verdict };
  root.BEECC = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
