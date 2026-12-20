// dashboard/verify/board/serial_stub.js -- PLUMBING TEST ONLY. A stand-in for navigator.serial that replays the reply
// bytes Vivado xsim recorded for the UART wrapper (board/uart_frames.txt). It is NOT a board and never claims to be one:
// it sets navigator.serial.__plumbingTest, and js/board.js then labels every value "plumbing test, not a board".
// It is injected only by dashboard/verify/board/run_board_check.mjs (Chrome DevTools, before the page loads), together
// with window.__XSIM_REPLIES = { "<frame hex>": "<reply hex>" }. index.html never loads it.
// window.__stub.mode picks a fault, to test how the page shows it:
//   normal | noport (picker cancelled) | openfail | noreply | half (first 3 bytes) | badchk (last byte inverted)
//   | wrongping (ping reply with version 02) | mismatch (a real reply with data_out bit 0 inverted and the checksum
//   recomputed, so the page must show MISMATCH)
// __stub.unplug() fires the "disconnect" event for the open port. A frame not in the table gets no reply.
(function () {
  "use strict";
  const T = window.__XSIM_REPLIES || {};
  const S = window.__stub = { mode: "normal", writes: [], opened: null, closed: 0, port: null, unplug: null };
  const hex = (a) => Array.from(a).map((b) => b.toString(16).padStart(2, "0")).join(" ");
  const listeners = {};
  function makePort() {
    let ctrl = null;
    const port = { readable: null, writable: null, getInfo: () => ({}) };
    function reply(tx) {
      const rx = T[tx];
      if (rx === undefined) return;
      let b = rx.split(" ").filter(Boolean).map((h) => parseInt(h, 16));
      if (S.mode === "noreply") b = [];
      else if (S.mode === "half") b = b.slice(0, 3);
      else if (S.mode === "badchk") b[b.length - 1] ^= 0xFF;
      else if (S.mode === "wrongping" && tx === "a5 00 00") b = [0x5A, 0x00, 0x42, 0x45, 0x02, 0x89];
      else if (S.mode === "mismatch" && tx !== "a5 00 00") {
        b[3] ^= 0x01;
        let s = 0; for (let i = 1; i < b.length - 1; i++) s = (s + b[i]) & 0xFF;
        b[b.length - 1] = s;
      }
      if (!b.length) return;
      setTimeout(() => { if (ctrl) ctrl.enqueue(Uint8Array.from(b)); }, 2);
    }
    port.open = async (o) => {
      if (S.mode === "openfail") throw new DOMException("stub: the port is busy", "NetworkError");
      S.opened = o;
      port.readable = new ReadableStream({ start(c) { ctrl = c; }, cancel() { ctrl = null; } });
      port.writable = new WritableStream({ write(chunk) { const h = hex(chunk); S.writes.push(h); reply(h); } });
    };
    port.close = async () => { port.readable = null; port.writable = null; ctrl = null; S.closed++; };
    S.port = port;
    return port;
  }
  const serial = {
    __plumbingTest: true,
    async requestPort() { if (S.mode === "noport") throw new DOMException("stub: no port chosen", "NotFoundError"); return makePort(); },
    async getPorts() { return []; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener() {}
  };
  S.unplug = () => { const p = S.port; (listeners.disconnect || []).forEach((f) => f({ target: p })); };
  Object.defineProperty(Navigator.prototype, "serial", { get: () => serial, configurable: true });
})();
