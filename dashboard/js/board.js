// dashboard/js/board.js -- the board link (part g): the EDGE Artix 7 running board/burst_ecc_uart_top.v, over the USB
// UART with Web Serial (Chrome or Edge), 115200 8N1. Protocol (board/burst_ecc_uart_top.v; replies checked in Vivado xsim,
// board/uart_frames.txt): chk = sum of the bytes after the marker, mod 256; data and mask most significant byte first.
//   ping   A5 00 00                          -> 5A 00 42 45 01 88
//   run    A5 01 dH dL m3 m2 m1 m0 chk       -> 5A status doH doL flags chk                       (6 bytes)
//   detail A5 02 dH dL m3 m2 m1 m0 chk       -> 5A status doH doL flags cw0..3 ftx(4) frx(4) rcw0..3 sede chk (23 bytes)
//   errors 5A 01 00 00 00 01 (bad checksum), 5A 02 00 00 00 02 (unknown command)
//   flags bit 0 corrected, bit 1 uncorrectable (burst_ecc_top), bit 2 = the wrapper's structural copy disagrees.
// Board values are never mixed with model values: every result keeps the board's values in r and the model's
// (js/ecc.js) in expected, and says MATCH or MISMATCH. syn and par_err are not sent by the board: they are computed here
// from the returned rcw ("computed from board values").
// A test stub may replace navigator.serial ONLY in the checks (a file under dashboard/verify/board/, never loaded by
// index.html); it marks itself with __plumbingTest, and then every label says "plumbing test", never "measured on the board".
// Pure parts (frame, parse) also run in Node for the checks. Browser: window.BEBOARD.
(function (root) {
  "use strict";
  const E = () => root.BEECC || (typeof require === "function" ? require("./ecc.js") : null);
  const BAUD = 115200, TIMEOUT_MS = 500, QUIET_MS = 100;
  const hex = (a) => Array.from(a || []).map((b) => b.toString(16).padStart(2, "0")).join(" ");
  const sum8 = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s = (s + a[i]) & 0xFF; return s; };

  // ---------------------------------------------------------------- frames and replies (pure)
  function frame(cmd, data, mask) {
    const f = cmd === 0 ? [0xA5, 0x00]
      : [0xA5, cmd, (data >>> 8) & 0xFF, data & 0xFF, (mask >>> 24) & 0xFF, (mask >>> 16) & 0xFF, (mask >>> 8) & 0xFF, mask & 0xFF];
    f.push(sum8(f, 1, f.length));
    return Uint8Array.from(f);
  }
  const PING_REPLY = [0x5A, 0x00, 0x42, 0x45, 0x01, 0x88];
  const replyLen = (cmd) => (cmd === 2 ? 23 : 6);
  // how many bytes the reply to cmd has, from what arrived so far (an error status makes it 6)
  const want = (cmd, b) => (b.length >= 2 && b[0] === 0x5A && b[1] !== 0 ? 6 : replyLen(cmd));
  const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

  // parse(cmd, bytes): { ok, err } plus the reply fields. Every way a reply can be wrong gives ok = false and says why.
  function parse(cmd, bytes) {
    const b = Array.from(bytes || []), out = { ok: false, bytes: b };
    if (!b.length) return { ...out, err: "no reply within " + TIMEOUT_MS + " ms" };
    if (b[0] !== 0x5A) return { ...out, err: `the reply starts with 0x${b[0].toString(16).padStart(2, "0")}, not 0x5a` };
    const n = want(cmd, b);
    if (b.length < n) return { ...out, err: `half reply: ${b.length} of ${n} bytes` };
    if (b.length > n) return { ...out, err: `${b.length} bytes, expected ${n}` };
    if (sum8(b, 1, n - 1) !== b[n - 1]) return { ...out, err: `bad checksum in the reply (0x${b[n - 1].toString(16).padStart(2, "0")}, computed 0x${sum8(b, 1, n - 1).toString(16).padStart(2, "0")})` };
    out.status = b[1];
    if (b[1] === 1) return { ...out, err: "the board reports a bad checksum in the frame it received (status 01)" };
    if (b[1] === 2) return { ...out, err: "the board reports an unknown command (status 02)" };
    if (b[1] !== 0) return { ...out, err: `unknown status 0x${b[1].toString(16).padStart(2, "0")}` };
    if (cmd === 0) {
      const same = PING_REPLY.every((x, i) => b[i] === x);
      return same ? { ...out, ok: true, version: b[4] } : { ...out, err: `wrong ping reply ${hex(b)} (expected ${hex(PING_REPLY)})` };
    }
    const flags = b[4];
    if (flags & 0xF8) return { ...out, err: `flags 0x${flags.toString(16).padStart(2, "0")}: bits 7..3 must be 0` };
    Object.assign(out, { ok: true, data_out: (b[2] << 8) | b[3], flags, corrected: flags & 1, uncorrectable: (flags >> 1) & 1, copyDiffers: (flags >> 2) & 1 });
    if (cmd === 2) {
      out.cw = b.slice(5, 9); out.frame_tx = be32(b, 9); out.frame_rx = be32(b, 13); out.rcw = b.slice(17, 21);
      out.sede = b[21]; out.se = [0, 1, 2, 3].map((k) => (b[21] >> k) & 1); out.de = [0, 1, 2, 3].map((k) => (b[21] >> (4 + k)) & 1);
    }
    return out;
  }

  // a Demo result from a parsed detailed reply: board values in r, the model in expected, and the differences
  function result(p, data, mask, len, start) {
    const M = E(), exp = M.top(data, mask);
    const dec = [0, 1, 2, 3].map((k) => { const c = M.dec(p.rcw[k]);       // syn / par: computed from board values
      return { data: (p.data_out >>> (4 * k)) & 15, single_err: p.se[k], double_err: p.de[k], syn: c.syn, par: c.par }; });
    const r = { data_in: data, error_mask: mask >>> 0, cw: p.cw, frame_tx: p.frame_tx, frame_rx: p.frame_rx, rcw: p.rcw, dec,
      data_out: p.data_out, corrected: p.corrected, uncorrectable: p.uncorrectable };
    const diffs = [];
    // hex for words (digits = width / 4), plain 0 / 1 for flags
    const f = (v, d) => (d ? "0x" + (v >>> 0).toString(16).toUpperCase().padStart(d, "0") : String(v));
    const cmp = (name, a, b, d) => { if (a !== b) diffs.push(`${name}: board ${f(a, d)}, model ${f(b, d)}`); };
    cmp("data_out", r.data_out, exp.data_out, 4); cmp("corrected", r.corrected, exp.corrected); cmp("uncorrectable", r.uncorrectable, exp.uncorrectable);
    for (let k = 0; k < 4; k++) { cmp("cw" + k, r.cw[k], exp.cw[k], 2); cmp("rcw" + k, r.rcw[k], exp.rcw[k], 2);
      cmp(`single_err${k}`, p.se[k], exp.dec[k].single_err); cmp(`double_err${k}`, p.de[k], exp.dec[k].double_err); }
    cmp("frame_tx", r.frame_tx, exp.frame_tx, 8); cmp("frame_rx", r.frame_rx, exp.frame_rx, 8);
    if (p.copyDiffers) diffs.push("flags bit 2 = 1: the wrapper's structural copy disagrees with burst_ecc_top");
    return { src: "board", kind: kind(), data_in: data, len, start, mask: mask >>> 0, r, verdict: M.verdict(data, r),
      expected: exp, expVerdict: M.verdict(data, exp), match: diffs.length === 0, diffs, copyDiffers: p.copyDiffers };
  }

  // ---------------------------------------------------------------- labels
  const plumbing = () => !!(root.navigator && root.navigator.serial && root.navigator.serial.__plumbingTest);
  function kind() { return plumbing() ? "plumbing" : "board"; }
  const SOURCE = {
    board: { tag: "board", text: "measured on the board", long: "Measured on the board: the EDGE Artix\u00a07 over UART" },
    plumbing: { tag: "plumbing", text: "plumbing test, not a board", long: "PLUMBING TEST: replayed Vivado xsim reply bytes from a test stub, not a board" }
  };
  const source = () => SOURCE[kind()];

  // ---------------------------------------------------------------- the serial link
  const L = { port: null, reader: null, buf: [], wake: null, busy: false, quietUntil: 0, info: null };
  const S = { ping: null, runs: 0, matches: 0, mismatches: 0, failures: 0, long: null };      // this visit, in memory only
  const subs = new Set();
  const emit = (why) => subs.forEach((f) => { try { f(why); } catch (e) { console.error(e); } });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const supported = () => !!(root.navigator && root.navigator.serial);

  function startReader() {
    (async () => {
      while (L.port && L.port.readable) {
        const r = L.port.readable.getReader(); L.reader = r;
        try { for (;;) { const { value, done } = await r.read(); if (done) break; if (value) { for (const x of value) L.buf.push(x); if (L.wake) L.wake(); } } }
        catch (e) { break; }
        finally { try { r.releaseLock(); } catch (e) {} }
        if (!L.port) break;
      }
    })();
  }
  // send bytes, collect the reply of cmd (or what came before the timeout); one exchange at a time
  async function exchange(bytes, cmd) {
    if (!L.port) throw new Error("not connected");
    while (L.busy) await sleep(5);
    L.busy = true;
    try {
      const wait = L.quietUntil - performance.now(); if (wait > 0) await sleep(wait);
      L.buf = [];
      const w = L.port.writable.getWriter();
      try { await w.write(bytes); } finally { w.releaseLock(); }
      const t0 = performance.now();
      while (L.buf.length < want(cmd, L.buf) && performance.now() - t0 < TIMEOUT_MS) await new Promise((r) => { L.wake = r; setTimeout(r, 25); });
      L.wake = null;
      const got = L.buf.slice(0, Math.max(want(cmd, L.buf), 0) + 8);   // a few extra bytes are kept, so "too many" shows
      const p = parse(cmd, got);
      if (!p.ok) L.quietUntil = performance.now() + QUIET_MS;          // after an error the board may still be dropping bytes
      return { got, p, ms: Math.round(performance.now() - t0) };
    } finally { L.busy = false; }
  }
  async function close() {
    const port = L.port; L.port = null;
    try { if (L.reader) await L.reader.cancel(); } catch (e) {}
    try { if (port) await port.close(); } catch (e) {}
    L.reader = null; L.buf = [];
  }

  // connect(): port picker, open, ping. { ok } or { ok: false, step, msg, ping }. Never falls back to simulation.
  async function connect() {
    if (!supported()) return { ok: false, step: "nosupport", msg: "This browser has no Web Serial. Use Chrome or Edge." };
    let port;
    try { port = await root.navigator.serial.requestPort(); }
    catch (e) { return e && e.name === "NotFoundError" ? { ok: false, step: "noport", msg: "No serial port was chosen." }
      : { ok: false, step: "picker", msg: `The serial-port picker did not open (${e && e.name}: ${e && e.message}).` }; }
    try { await port.open({ baudRate: BAUD, dataBits: 8, stopBits: 1, parity: "none", flowControl: "none" }); }
    catch (e) { return { ok: false, step: "open", msg: `The port could not be opened (${e && e.message}). Close any other program that uses it (ping.ps1, a terminal) and try again.` }; }
    L.port = port; L.info = port.getInfo ? port.getInfo() : null; startReader();
    const ping = frame(0);
    const { got, p, ms } = await exchange(ping, 0);
    S.ping = { tx: hex(ping), rx: hex(got), ms, ok: p.ok, err: p.err || "", kind: kind(), info: L.info, at: new Date().toISOString() };
    if (!p.ok) { await close(); emit("ping"); return { ok: false, step: "ping", msg: `The board did not answer the ping correctly: ${p.err}.`, ping: S.ping }; }
    emit("ping");
    return { ok: true, ping: S.ping };
  }
  if (supported() && root.navigator.serial.addEventListener) {
    root.navigator.serial.addEventListener("disconnect", (e) => { if (L.port && e.target === L.port) { close(); emit("unplugged"); } });
  }

  // one Demo run on the board (detailed reply, cmd 02)
  async function run(data, mask, len, start) {
    const f = frame(2, data, mask);
    const { got, p, ms } = await exchange(f, 2);
    S.runs++;
    if (!p.ok) { S.failures++; emit("run"); return { src: "board", kind: kind(), failed: true, err: p.err, tx: hex(f), rx: hex(got), ms, data_in: data, mask: mask >>> 0, len, start }; }
    const res = Object.assign(result(p, data, mask, len, start), { tx: hex(f), rx: hex(got), ms });
    if (res.match) S.matches++; else S.mismatches++;
    emit("run");
    return res;
  }

  // the long test: the 7,840 cases of tb/tb_burst.v (data/burst_seq.js, read from the xsim run), cmd 01, each reply
  // compared with js/ecc.js. onStep(state) after every case; stop() ends it early.
  let stopLong = false;
  async function longTest(onStep) {
    const Q = root.BE_SEQ, M = E();
    if (!Q || !Q.cases) throw new Error("data/burst_seq.js is not loaded");
    const n = Q.cases.length / 3, k0 = kind();
    const T = S.long = { kind: k0, label: SOURCE[k0].text, total: n, done: 0, mismatches: 0, linkErrors: 0, verdicts: {}, perLen: {},
      started: new Date().toISOString(), finished: null, stopped: false, src: Q.src, log: [], first: [] };
    stopLong = false;
    for (let i = 0; i < n && !stopLong && L.port; i++) {
      const len = Q.cases[3 * i], start = Q.cases[3 * i + 1], data = Q.cases[3 * i + 2], mask = M.burstMask(len, start);
      const f = frame(1, data, mask), { got, p } = await exchange(f, 1);
      const exp = M.top(data, mask), ev = M.verdict(data, exp);
      let line = `${i + 1} len=${len} start=${start} data=${data.toString(16).padStart(4, "0")} mask=${mask.toString(16).padStart(8, "0")} TX ${hex(f)} RX ${hex(got)}`;
      if (!p.ok) { T.linkErrors++; line += ` LINK ERROR: ${p.err}`; }
      else {
        const v = M.verdict(data, { data_out: p.data_out, corrected: p.corrected, uncorrectable: p.uncorrectable });
        const same = p.data_out === exp.data_out && p.corrected === exp.corrected && p.uncorrectable === exp.uncorrectable && !p.copyDiffers;
        if (!same) T.mismatches++;
        T.verdicts[v] = (T.verdicts[v] || 0) + 1;
        const pl = T.perLen[len] = T.perLen[len] || { n: 0, CORRECTED: 0, "NO ERROR": 0, DETECTED: 0, "SILENT ERROR": 0 };
        pl.n++; pl[v]++;
        line += ` board ${v} model ${ev} ${same ? "MATCH" : "MISMATCH"}`;
      }
      if ((!p.ok || line.endsWith("MISMATCH")) && T.first.length < 20) T.first.push(line);
      T.log.push(line); T.done = i + 1;
      if (onStep && (i % 20 === 0 || i === n - 1)) onStep(T);
    }
    T.stopped = T.done < n; T.finished = new Date().toISOString();
    if (onStep) onStep(T);
    emit("long");
    return T;
  }
  function longLog() {
    const T = S.long; if (!T) return "";
    const lenRows = Object.keys(T.perLen).map(Number).sort((a, b) => a - b).map((l) => { const x = T.perLen[l];
      return `  ${String(l).padStart(2)}  ${String(x.n).padStart(4)}  corrected ${x.CORRECTED}  no error ${x["NO ERROR"]}  detected ${x.DETECTED}  silent ${x["SILENT ERROR"]}`; });
    return [
      "# Long test on the board -- written by dashboard/js/board.js",
      `# SOURCE: ${SOURCE[T.kind].long}`,
      `# sequence: the ${T.total} cases of tb/tb_burst.v (data values from ${T.src}); command 01 (6-byte reply), 115200 8N1`,
      `# expected values: dashboard/js/ecc.js (the JavaScript copy of rtl/, checked against Vivado xsim)`,
      `# ping: TX ${S.ping ? S.ping.tx : "-"} RX ${S.ping ? S.ping.rx : "-"}${L.info && L.info.usbVendorId ? ` (USB ${L.info.usbVendorId.toString(16)}:${(L.info.usbProductId || 0).toString(16)})` : ""}`,
      `# started ${T.started}, finished ${T.finished || "-"}${T.stopped ? " (STOPPED EARLY)" : ""}`,
      `CASES ${T.done} of ${T.total}`, `MISMATCHES ${T.mismatches}`, `LINK ERRORS ${T.linkErrors}`,
      `VERDICTS (board) ${Object.entries(T.verdicts).map(([k, v]) => `${k} ${v}`).join(", ")}`,
      "per burst length (board verdicts):", ...lenRows, "", ...T.log, ""].join("\n");
  }

  const api = { frame, parse, result, replyLen, PING_REPLY, hex, sum8, BAUD, TIMEOUT_MS,
    supported, connect, close, run, longTest, stop: () => { stopLong = true; }, longLog, connected: () => !!L.port,
    kind, source, state: () => S, busy: () => L.busy, on: (f) => { subs.add(f); return () => subs.delete(f); } };
  root.BEBOARD = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
