// dashboard/js/live.js -- the connection mode and the run history of this visit, shared by the Demo and Hardware pages.
//   mode: "none" (not connected), "sim" (simulation: js/ecc.js computes every value) or "board" (the EDGE Artix 7 over
//   UART, js/board.js; the values are the board's reply to command 02, syn and par_err computed from the returned rcw). Simulation and board results are NEVER mixed: changing the mode clears the history,
//   and add() refuses a run whose source is not the current mode.
//   Each run is the result object of the Demo page: { src, data_in, mask, len, start, r, verdict } with r = BEECC.top(...)
//   in simulation. model() turns the history into a waveform model for js/waveview.js: one step per run, the axis is the
//   run number, the signals and groups are named as in the Vivado recording (data/wave_data.js).
// Kept in memory only: a reload starts again at "none" with an empty history. Registers window.BELIVE.
(function (root) {
  "use strict";
  const subs = new Set();
  const L = { mode: "none", runs: [] };
  const emit = (why) => subs.forEach(f => { try { f(why); } catch (e) { console.error(e); } });
  const bin = (v, w) => (v >>> 0).toString(2).padStart(32, "0").slice(32 - w);

  const api = {
    mode: () => L.mode,
    runs: () => L.runs.slice(),
    count: () => L.runs.length,
    // a new mode clears everything that belonged to the old one
    connect(mode) {
      if (!["none", "sim", "board"].includes(mode)) throw new Error("unknown mode " + mode);
      if (mode === L.mode) return;
      L.mode = mode; L.runs = []; emit("mode");
    },
    disconnect() { api.connect("none"); },
    add(res) {
      if (L.mode === "none") throw new Error("not connected");
      if (res.src !== L.mode) throw new Error(`a ${res.src} result cannot go into the ${L.mode} history`);
      L.runs.push(res); emit("run");
    },
    clear() { if (L.runs.length) { L.runs = []; emit("clear"); } },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    // the waveform model of the history (null before the first run)
    model() {
      const R = L.runs; if (!R.length) return null;
      const board = L.mode === "board";
      const plumb = board && root.BEBOARD && root.BEBOARD.kind() === "plumbing";
      const where = board ? (plumb ? "replayed xsim bytes from the plumbing-test stub, not a board" : "returned by the board") : "computed by js/ecc.js";
      const sig = (name, width, get, path, how) => {
        const changes = [];
        R.forEach((res, k) => { const v = bin(get(res), width); if (!changes.length || changes[changes.length - 1][1] !== v) changes.push([k, v]); });
        return { name, width, changes, path: `${path || name} (${how || where})` };
      };
      const computed = board ? "computed from board values: the returned rcw" : null;   // the board does not send syn / par_err
      const dec = (k) => ({ name: "DEC" + k, desc: `decoder ${k}: syndrome, overall parity and flags`, rows: [
        sig("syn", 3, x => x.r.dec[k].syn, `DEC${k}.syn`, computed), sig("par_err", 1, x => x.r.dec[k].par, `DEC${k}.par_err`, computed),
        sig("single_err", 1, x => x.r.dec[k].single_err, `DEC${k}.single_err`), sig("double_err", 1, x => x.r.dec[k].double_err, `DEC${k}.double_err`)] });
      return {
        end: R.length,
        cases: R.map((res, k) => ({ t: k, name: `${res.len ? res.len + "-bit burst at bit " + res.start : "no burst"} on 0x${res.data_in.toString(16).toUpperCase().padStart(4, "0")}: ${res.verdict}` })),
        main: [sig("data_in", 16, x => x.data_in), sig("error_mask", 32, x => x.mask), sig("data_out", 16, x => x.r.data_out),
               sig("corrected", 1, x => x.r.corrected), sig("uncorrectable", 1, x => x.r.uncorrectable),
               sig("frame_tx", 32, x => x.r.frame_tx), sig("frame_rx", 32, x => x.r.frame_rx)],
        groups: [
          { name: "cw0-3", desc: "the 4 codewords from ENC0-3", rows: [0, 1, 2, 3].map(k => sig("cw" + k, 8, x => x.r.cw[k])) },
          { name: "rcw0-3", desc: "the 4 received codewords from the deinterleaver", rows: [0, 1, 2, 3].map(k => sig("rcw" + k, 8, x => x.r.rcw[k])) },
          dec(0), dec(1), dec(2), dec(3)]
      };
    }
  };
  // ---------------------------------------------------------------- the live waveform panel (Demo and Hardware)
  // mount(host, { p, demoLink }): the heading with its badge, Clear, and the viewer (js/waveview.js) or the empty message.
  // It follows the history: every run, Clear and mode change redraws it. Returns { unmount, viewer }.
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  function badge() {
    const j = root.BE_HW && root.BE_HW.jsCheck;
    if (L.mode === "board") {
      const S = root.BEBOARD && root.BEBOARD.source();
      if (S && S.tag === "plumbing") return `<span class="mtag plumbing" title="replayed Vivado xsim reply bytes from the test stub in dashboard/verify/board, not a board">plumbing test, not a board</span>`;
      return `<span class="mtag board" title="values returned by the EDGE Artix 7 over UART (command 02)">measured on the board</span>`;
    }
    return `<span class="mtag sim" title="${esc("computed in this page by js/ecc.js, the JavaScript copy of the RTL" + (j ? `; ${j.mismatches} mismatches against Vivado xsim on ${j.cases.toLocaleString("en-US")} cases (${j.src})` : ""))}">simulation</span>`;
  }
  api.mount = function (host, o = {}) {
    const p = o.p || "lv";
    let viewer = null, zoom = 1, open = [];
    function paint(why) {
      const m = api.model(), n = L.runs.length;
      if (viewer) { const s = viewer.state(); zoom = s.z; open = s.open; }
      const head = `<div class="lw-head">
          <p class="lw-label">${L.mode === "board" ? (root.BEBOARD && root.BEBOARD.kind() === "plumbing" ? "<b>PLUMBING TEST: replayed Vivado xsim bytes, not a board.</b>" : "<b>Live board: values returned by the EDGE Artix&nbsp;7.</b>") : "<b>Simulation: the faults injected in this visit.</b>"}
            ${L.mode === "none" ? "" : badge()} <span class="lw-n" id="${p}-n">${n} run${n === 1 ? "" : "s"}</span></p>
        </div>`;
      if (!m) {
        viewer = null;
        host.innerHTML = head + `<p class="lw-empty" id="${p}-empty">${L.mode === "none" ? "Connect on the Demo page, then run a burst to see its waveform." : "Run a burst to see its waveform."}${o.demoLink ? ` <a href="#/demo">Go to the Demo</a>` : ""}</p>`;
        return;
      }
      if (viewer && why === "run") { host.querySelector(".lw-n").textContent = `${n} runs`; viewer.setModel(m); return; }
      host.innerHTML = head + `<div class="lw-view" id="${p}-view"></div>`;
      viewer = root.BEWAVE.create(host.querySelector(".lw-view"), m, { p, axis: "run", zoom, open, label: "Live waveform, one step per run",
        tools: `<button class="btn btn-ghost btn-xs" type="button" id="${p}-clear">Clear<span class="pulse"></span></button>`,
        note: "One step per run: the axis is the run number, not time. The design has no clock. Click or drag in the waves to move the cursor." +
          (L.mode === "board" ? " Board values come from command 02: cw, frames, rcw and the decoder flags are read from a structural copy of the rtl/ blocks in the wrapper, checked against burst_ecc_top's real output (flags bit 2 = 0 when they agree). syn and par_err are computed from board values (the returned rcw)." : "") });
      host.querySelector(`#${p}-clear`).addEventListener("click", () => api.clear());
      viewer.jumpCase(m.cases.length - 1);
    }
    const off = api.on(paint);
    paint("mount");
    return { unmount: () => { off(); viewer = null; }, viewer: () => viewer, redraw: () => { if (viewer) viewer.recentre(); } };
  };
  root.BELIVE = api;
})(window);
