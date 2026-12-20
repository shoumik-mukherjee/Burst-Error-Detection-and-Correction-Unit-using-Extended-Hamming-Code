// dashboard/js/pipeline.js -- Pipeline page: step through ONE real run of burst_ecc_top at your own speed.
// "How it works" explains; this page replays one run, signal by signal, in RTL order (rtl/burst_ecc_top.v):
// data_in -> ENC0..3 -> interleaver -> fault injector (error_mask) -> deinterleaver -> DEC0..3 -> flags and data_out.
// Every bit, syndrome, flag and verdict comes from js/ecc.js (the JavaScript copy of the RTL, checked against Vivado
// xsim); nothing is typed by hand. The design is purely combinational: the steps show the signal path, not clock cycles.
// The player is the reference dashboard's: the whole page is a pure function of the time T, so Play, Pause, Step,
// Back, Restart and the speed control are exact, and prefers-reduced-motion shows each step as a still frame.
// Deep link (checks and screenshots): #/pipeline?run=4&step=5&p=1 (run: 0, 4, 8, 12 or demo; step 1-9; p 0..1), paused.
// Exposed as window.BEPIPE.
(function (root) {
  "use strict";
  const reduce = root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const LABEL = { board: "board", vivado: "Vivado report", sim: "simulation", computed: "computed", design: "design" };
  const tag = (kind, src) => `<span class="mtag ${kind}"${src ? ` title="${esc(src)}"` : ""}>${LABEL[kind]}</span>`;
  const SIM_SRC = "js/ecc.js, the JavaScript copy of rtl/*.v; checked against Vivado xsim on 16,424 cases with 0 mismatches (dashboard/verify/js_check_result.txt)";
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const bit = (v, i) => (v >>> i) & 1;
  const hx = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
  const pop = (v) => { let n = 0; v >>>= 0; while (v) { n += v & 1; v >>>= 1; } return n; };
  const XOR = "\u2295";
  const K = [0, 1, 2, 3];
  const POSN = ["p0", "p1", "p2", "d0", "p4", "d1", "d2", "d3"];   // codeword positions 0..7 (rtl/hamming_enc.v)
  const DPOS = [3, 5, 6, 7];                                         // data[b] comes from cw[DPOS[b]] (rtl/hamming_dec.v:38-41)

  // ---------------------------------------------------------------- the run, all from js/ecc.js
  const RUNS = [["0", "No burst", 0], ["4", "4-bit burst", 4], ["8", "8-bit burst", 8], ["12", "12-bit burst", 12], ["demo", "Use my Demo input", null]];
  const EX_DATA = 0xA3C5, EX_START = 12;       // the same examples as the Demo page's buttons (js/demo.js EXAMPLES)
  function makeRunFrom(data, len, start) {
    const E = root.BEECC, mask = E.burstMask(len, start), r = E.top(data, mask);
    return { id: "check", data, len, start, mask, r, v: E.verdict(data, r), hit: K.map(k => (r.cw[k] ^ r.rcw[k]) & 0xFF) };
  }
  function makeRun(id) {
    const E = root.BEECC;
    let data = EX_DATA, len, start = EX_START;
    if (id === "demo") {
      const i = root.BEDEMO && root.BEDEMO.input ? root.BEDEMO.input() : { word: EX_DATA, len: 4, start: EX_START };
      data = i.word & 0xFFFF; len = i.len; start = i.start;
    } else len = Number(id);
    const mask = E.burstMask(len, start);
    const r = E.top(data, mask);
    const v = E.verdict(data, r);
    // trace of every bit the burst flipped: frame bit j -> codeword k = j % 4, position i = j >> 2 (rtl/deinterleaver.v)
    const hit = K.map(k => (r.cw[k] ^ r.rcw[k]) & 0xFF);
    return { id, data, len, start: len ? Math.min(start, E.maxStart(len)) : start, mask, r, v, hit };
  }

  // ---------------------------------------------------------------- bit cells
  // o: the moment (0..1 of the step) at which a new cell appears; cls: one | par | chg | bad | fix | k0..k3
  function cell(b, cls = "", o = null, lab = "", title = "") {
    return `<i class="b${b ? " one" : ""}${cls ? " " + cls : ""}${o !== null ? " nw" : ""}"${o !== null ? ` style="--o:${o.toFixed(3)}"` : ""}${title ? ` title="${esc(title)}"` : ""}>${b}${lab ? `<small>${lab}</small>` : ""}</i>`;
  }
  // a row of n bits, bit n-1 on the left; f(i) -> [cls, o, lab, title]; a gap every grp bits
  function bits(v, n, f = () => [], grp = 4) {
    let s = "";
    for (let i = n - 1; i >= 0; i--) {
      const [c = "", o = null, lab = "", t = ""] = f(i);
      s += cell(bit(v, i), c + (i % grp === 0 && i ? " gap" : ""), o, lab, t);
    }
    return `<span class="pcells c${n}">${s}</span>`;
  }
  const row = (lab, body, note = "", cls = "") =>
    `<div class="pr ${cls}"><span class="pr-l">${lab}</span><div class="pr-b">${body}</div>${note ? `<span class="pr-n">${note}</span>` : ""}</div>`;
  const posLab = (i) => POSN[i];
  // where a codeword bit came from in the frame, for the tooltips of red bits
  const traceT = (k, i) => `frame bit ${4 * i + k} -> codeword ${k}, position ${i} (${POSN[i]})`;

  // what each decoder does, from its flags only (rtl/hamming_dec.v): par_err = 1 flips the data bit at position syn, if there is one
  function action(d) {
    if (d.double_err) return { t: "two errors: detect only (uncorrectable = 1)", c: "det" };
    if (!d.single_err) return { t: "no error seen: nothing changed", c: "" };
    if (DPOS.includes(d.syn)) return { t: `treated as one error: flips data bit d${DPOS.indexOf(d.syn)} (position ${d.syn})`, c: "fx" };
    return { t: `treated as one error: position ${d.syn} is check bit ${POSN[d.syn]}, so no data bit is changed`, c: "fx" };
  }
  // the 4 data bits a decoder outputs, each traced to its true cause:
  //   bad  = wrong because the burst flipped it and nobody flipped it back (label: the frame bit, fN)
  //   mis  = wrong because the DECODER flipped it; the burst never touched it (miscorrection, label "dec")
  //   fix  = the burst flipped it and the decoder flipped it back (gold, "fixed")
  function dataTrace(R, k) {
    const d = R.r.dec[k], want = (R.data >>> (4 * k)) & 15;
    return [3, 2, 1, 0].map(b => {
      const pos = DPOS[b], wasHit = bit(R.hit[k], pos), flipped = d.single_err && d.syn === pos;
      const wrong = bit(d.data, b) !== bit(want, b);
      if (wrong && wasHit) return ["bad", `f${4 * pos + k}`, `wrong: ${traceT(k, pos)}, not repaired`];
      if (wrong && flipped) return ["mis", "dec", `wrong: flipped by the decoder. The burst never touched this bit; syn = ${d.syn} points at the wrong place`];
      if (flipped && wasHit) return ["fix", "fixed", `repaired: ${traceT(k, pos)}, flipped back by DEC${k}`];
      return ["", "", ""];
    });
  }

  // ---------------------------------------------------------------- the 9 steps, in RTL order
  const STEPS = [
    { id: "split",  blk: ["din"], title: "data_in is split into 4 nibbles" },
    { id: "parity", blk: ["enc"], title: "ENC0-3 make the parity bits" },
    { id: "cw",     blk: ["enc"], title: "the 4 codewords" },
    { id: "il",     blk: ["il"],  title: "the interleaver builds the 32-bit frame" },
    { id: "fi",     blk: ["fi"],  title: "error_mask XOR frame" },
    { id: "dil",    blk: ["dil"], title: "the deinterleaver rebuilds the 4 received codewords" },
    { id: "syn",    blk: ["dec"], title: "syndrome and overall parity in DEC0-3" },
    { id: "fix",    blk: ["dec"], title: "correct or flag" },
    { id: "out",    blk: ["or", "dout"], title: "data_out, both flags and the verdict" }
  ];
  const DUR = 3.4;                                   // seconds per step at 1x (the run itself has no clock)
  const TOTAL = STEPS.length * DUR;
  const BLOCKS = [["din", "data_in", "16 bits"], ["enc", "ENC0-3", "Hamming (8,4)"], ["il", "Interleaver", "32-bit frame"],
                  ["fi", "Fault injector", "XOR error_mask"], ["dil", "Deinterleaver", "4 codewords"], ["dec", "DEC0-3", "syndrome, parity"],
                  ["or", "OR gates", "2 flags"], ["dout", "data_out", "16 bits"]];

  // one short sentence per step, from the run's own values
  function sentence(R, i) {
    const r = R.r, nb = pop(R.mask);
    const perCw = K.map(k => pop(R.hit[k]));
    switch (STEPS[i].id) {
      case "split":  return `Bits 4k+3..4k of data_in go to encoder ENCk: ${K.map(k => `ENC${k} gets ${hx((R.data >>> (4 * k)) & 15, 1)}`).join(", ")}.`;
      case "parity": return `Each encoder adds 4 check bits to its 4 data bits: p1, p2, p4 from three data bits each, p0 over all seven.`;
      case "cw":     return `Each codeword is 8 bits, d3 d2 d1 p4 d0 p2 p1 p0: ${K.map(k => `cw${k} = ${hx(r.cw[k], 2)}`).join(", ")}.`;
      case "il":     return `frame[4i + k] = cw_k[i]: bit i of all 4 codewords sit side by side, so frame_tx = ${hx(r.frame_tx, 8)}.`;
      case "fi":     return nb ? `The ${nb} ones of error_mask flip frame bits ${R.start + R.len - 1}..${R.start}: frame_rx = ${hx(r.frame_rx, 8)}.`
                               : `error_mask is 0, so no bit is flipped: frame_rx = frame_tx.`;
      case "dil":    return nb ? `Each bit goes back to its codeword: the burst is now spread out, ${perCw.join(" / ")} wrong bits in rcw0 / rcw1 / rcw2 / rcw3.`
                               : `Each bit goes back to its codeword: the 4 received codewords equal the sent ones.`;
      case "syn":    return `Each decoder computes syn = {s4, s2, s1} and par_err, the XOR of all 8 bits: ${K.map(k => `DEC${k} syn ${r.dec[k].syn}, par_err ${r.dec[k].par}`).join("; ")}.`;
      case "fix":    return `par_err 1: treated as one error, flip the data bit at position syn, if there is one. par_err 0 and syn not 0: two errors, detect only. Both 0: no error seen.`;
      case "out": {
        const wrong = pop((r.data_out ^ R.data) & 0xFFFF);
        const L = { "NO ERROR": "No bit was flipped and no flag is raised.", "CORRECTED": "Every data bit the burst flipped was flipped back: data_out equals data_in.",
                    "DETECTED": "uncorrectable = 1: always flagged, so never silent. The data itself can be wrong, so do not use it.",
                    "SILENT ERROR": `No double-error flag, yet ${wrong} of 16 bits are wrong: the burst passes silently.` };
        return `corrected = OR of the four single_err, uncorrectable = OR of the four double_err. ${L[R.v]}`;
      }
    }
    return "";
  }

  // the bits that changed in this step, in words
  function changed(R, i) {
    const r = R.r, nb = pop(R.mask);
    switch (STEPS[i].id) {
      case "split":  return "4 nibbles leave data_in.";
      case "parity": return `16 new check bits: ${K.map(k => `ENC${k} p4 p2 p1 p0 = ${[4, 2, 1, 0].map(p => bit(r.cw[k], p)).join("")}`).join(", ")}.`;
      case "cw":     return "4 codewords of 8 bits, check bits in their positions 0, 1, 2 and 4.";
      case "il":     return "All 32 frame bits are placed, 4 bits from every codeword in each nibble of the frame.";
      case "fi":     return nb ? `${nb} frame bits flipped (red): bits ${R.start + R.len - 1}..${R.start}.` : "No bit changed.";
      case "dil":    return nb ? `The red bits now sit in ${K.filter(k => R.hit[k]).map(k => `rcw${k} (${pop(R.hit[k])})`).join(", ")}.` : "No bit changed.";
      case "syn":    return `New signals: syn and par_err of each decoder.`;
      case "fix": {
        const f = K.filter(k => r.dec[k].single_err && DPOS.includes(r.dec[k].syn));
        return `${f.length ? `Flipped: ${f.map(k => `DEC${k} d${DPOS.indexOf(r.dec[k].syn)}`).join(", ")}. ` : "No data bit flipped. "}` +
               `single_err = ${K.map(k => r.dec[k].single_err).join("")}, double_err = ${K.map(k => r.dec[k].double_err).join("")} (DEC0..DEC3).`;
      }
      case "out":    return `data_out = ${hx(r.data_out, 4)}, corrected = ${r.corrected}, uncorrectable = ${r.uncorrectable}.`;
    }
    return "";
  }

  // the panel for step i: the signals at this point of the path; new cells appear during the step (class nw, --o)
  function panel(R, i) {
    const r = R.r, id = STEPS[i].id;
    const st = (j, n) => .05 + .4 * j / Math.max(1, n - 1);           // stagger of new cells over the first ~45% of the step
    const tint = (k) => `k${k}`;
    const redRcw = (k, newCells) => (p) => {
      const h = bit(R.hit[k], p);
      return [(h ? "bad " : "") + (POSN[p][0] === "p" ? "par " : "") + tint(k), newCells ? st(7 - p, 8) : null, h ? `f${4 * p + k}` : posLab(p), h ? traceT(k, p) : ""];
    };
    const dataRow = `${hx(R.data, 4)}`;
    switch (id) {
      case "split":
        return row("data_in", bits(R.data, 16, (b) => [tint(b >> 2)]), dataRow) +
          `<div class="pr-grid">${K.map(k => row(`nibble ${k} &rarr; ENC${k}`, bits((R.data >>> (4 * k)) & 15, 4, (b) => [`chg ${tint(k)}`, st(3 - k, 4), "d" + b]), hx((R.data >>> (4 * k)) & 15, 1))).join("")}</div>`;
      case "parity":
        return `<p class="pr-eq">p1 = d0 ${XOR} d1 ${XOR} d3 &nbsp;&middot;&nbsp; p2 = d0 ${XOR} d2 ${XOR} d3 &nbsp;&middot;&nbsp; p4 = d1 ${XOR} d2 ${XOR} d3 &nbsp;&middot;&nbsp; p0 = XOR of the other 7 bits</p>
          <div class="pr-grid">${K.map(k => {
            const c = r.cw[k], d = (R.data >>> (4 * k)) & 15, par = (bit(c, 4) << 3) | (bit(c, 2) << 2) | (bit(c, 1) << 1) | bit(c, 0);
            return row(`ENC${k}`, bits(d, 4, (b) => [tint(k), null, "d" + b]) + `<span class="pr-plus">+</span>` +
              bits(par, 4, (j) => ["par chg " + tint(k), st(3 - j + k * .25, 5), ["p0", "p1", "p2", "p4"][j]]), "");
          }).join("")}</div>`;
      case "cw":
        return `<div class="pr-grid">${K.map(k => row(`cw${k}`, bits(r.cw[k], 8, (p) => [(POSN[p][0] === "p" ? "par " : "") + "chg " + tint(k), st(7 - p, 8), POSN[p]], 8), hx(r.cw[k], 2))).join("")}</div>`;
      case "il":
        return `<div class="pr-grid">${K.map(k => row(`cw${k}`, bits(r.cw[k], 8, (p) => [tint(k) + " dim", null, POSN[p]], 8), hx(r.cw[k], 2))).join("")}</div>` +
          row("frame_tx", bits(r.frame_tx, 32, (j) => [`chg ${tint(j % 4)}`, st(j, 32)]), hx(r.frame_tx, 8), "wide") +
          `<p class="pr-key"><i class="sw k0"></i>cw0 <i class="sw k1"></i>cw1 <i class="sw k2"></i>cw2 <i class="sw k3"></i>cw3 &nbsp; frame bit 4i + k comes from bit i of cw k</p>`;
      case "fi":
        return row("frame_tx", bits(r.frame_tx, 32, (j) => [tint(j % 4)]), hx(r.frame_tx, 8), "wide") +
          row(`${XOR} error_mask`, bits(R.mask, 32, (j) => [bit(R.mask, j) ? "msk" : "dim"]), hx(R.mask, 8), "wide") +
          row("= frame_rx", bits(r.frame_rx, 32, (j) => bit(R.mask, j) ? ["bad", st(j - R.start, Math.max(2, R.len)), "", `frame bit ${j} flipped by error_mask`] : [tint(j % 4)]), hx(r.frame_rx, 8), "wide");
      case "dil":
        return row("frame_rx", bits(r.frame_rx, 32, (j) => [bit(R.mask, j) ? "bad" : tint(j % 4), null, "", bit(R.mask, j) ? `frame bit ${j}` : ""]), hx(r.frame_rx, 8), "wide") +
          `<div class="pr-grid">${K.map(k => row(`rcw${k}`, bits(r.rcw[k], 8, redRcw(k, true), 8), `${hx(r.rcw[k], 2)} &middot; <b class="${R.hit[k] ? "al" : ""}">${pop(R.hit[k])} wrong</b>`)).join("")}</div>`;
      case "syn":
        return `<div class="pr-grid">${K.map(k => {
          const d = r.dec[k];
          return row(`DEC${k}`, bits(r.rcw[k], 8, redRcw(k, false), 8) +
            `<span class="pr-sig nw chg" style="--o:${st(k, 4).toFixed(3)}">s4 s2 s1 = ${bit(d.syn, 2)}${bit(d.syn, 1)}${bit(d.syn, 0)} &rarr; <b>syn ${d.syn}</b></span>` +
            `<span class="pr-sig nw chg" style="--o:${(st(k, 4) + .08).toFixed(3)}">par_err <b>${d.par}</b></span>`, "");
        }).join("")}</div>`;
      case "fix":
        return `<div class="pr-grid">${K.map(k => {
          const d = r.dec[k], a = action(d), tr = dataTrace(R, k);
          return row(`DEC${k}`, `<span class="pr-act ${a.c} nw" style="--o:${st(k, 4).toFixed(3)}">${a.t}</span>` +
            `<span class="pr-out">data ${bits(d.data, 4, (b) => { const [c, lab, t] = tr[3 - b]; return [(c || "") + " " + tint(k), st(k, 4) + .1, lab || "d" + b, t]; })}</span>`,
            `single_err ${d.single_err} &middot; double_err ${d.double_err}${tr.map((x, j) => x[0] === "mis" ? ` &middot; <b class="al">d${3 - j} flipped by the decoder</b>` : "").join("")}`);
        }).join("")}</div>`;
      case "out": {
        const wrongMask = (r.data_out ^ R.data) & 0xFFFF;
        const all = K.map(k => dataTrace(R, k));
        const V = { "NO ERROR": "ok", "CORRECTED": "ok", "DETECTED": "det", "SILENT ERROR": "bad" };
        return row("data_in", bits(R.data, 16, (b) => [tint(b >> 2)]), hx(R.data, 4)) +
          row("data_out", bits(r.data_out, 16, (b) => { const [c, lab, t] = all[b >> 2][3 - (b & 3)]; return [(c || "") + " " + tint(b >> 2), st(15 - b, 16), lab, t]; }),
            `${hx(r.data_out, 4)} &middot; <b class="${wrongMask ? "al" : ""}">${pop(wrongMask)} of 16 wrong</b>`) +
          `<div class="pr-flags nw" style="--o:.5">
             <span class="pr-flag ${r.corrected ? "on" : ""}">corrected = ${r.corrected}<small>single_err of DEC0-3: ${K.map(k => r.dec[k].single_err).join(" ")}</small></span>
             <span class="pr-flag ${r.uncorrectable ? "on det" : ""}">uncorrectable = ${r.uncorrectable}<small>double_err of DEC0-3: ${K.map(k => r.dec[k].double_err).join(" ")}</small></span>
             <span class="pr-verdict ${V[R.v]}" id="pp-verdict">${R.v}</span>
           </div>`;
      }
    }
    return "";
  }

  // ---------------------------------------------------------------- player state
  let R = null, runId = "4", T = 0, playing = false, speed = 1, raf = 0, lastTs = 0, cur = -1;
  let fresh = true;            // page just opened, nothing pressed yet: step 1 is shown complete, Play then runs it from its start
  const EL = {};
  const stepAt = (t) => clamp(Math.floor(t / DUR), 0, STEPS.length - 1);

  function render(force) {
    if (!EL.panel) return;
    const i = stepAt(T);
    const p = reduce || (fresh && T === 0) ? 1 : clamp((T - i * DUR) / DUR);
    if (i !== cur || force) {
      cur = i;
      const s = STEPS[i];
      EL.cap.innerHTML = `<p class="pp-cap-h"><b>${i + 1}</b>/${STEPS.length} &middot; ${s.title}</p><p class="pp-say">${sentence(R, i)}</p><p class="pp-chg"><span>Changed:</span> ${changed(R, i)}</p>`;
      EL.panel.innerHTML = panel(R, i);
      EL.panel.dataset.step = s.id;
      EL.blocks.forEach(b => {
        const ix = STEPS.findIndex(x => x.blk.includes(b.dataset.b));
        const last = STEPS.length - 1 - [...STEPS].reverse().findIndex(x => x.blk.includes(b.dataset.b));
        b.classList.toggle("on", s.blk.includes(b.dataset.b));
        b.classList.toggle("past", last < i);
        b.classList.toggle("todo", ix > i);
        if (s.blk.includes(b.dataset.b)) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      EL.prog.forEach((b, j) => { b.classList.toggle("on", j === i); b.classList.toggle("past", j < i); b.setAttribute("aria-current", j === i ? "step" : "false"); });
    }
    EL.panel.style.setProperty("--p", p.toFixed(3));
    EL.fill.style.width = (100 * T / TOTAL).toFixed(2) + "%";
  }
  function loop(ts) {
    raf = 0;
    if (!playing) return;
    const dt = lastTs ? Math.min(.1, (ts - lastTs) / 1000) : 0; lastTs = ts;
    T = Math.min(TOTAL, T + dt * speed);
    if (T >= TOTAL) setPlaying(false);
    render();
    if (playing) raf = requestAnimationFrame(loop);
  }
  function setPlaying(on) {
    playing = on; lastTs = 0;
    if (on) fresh = false;
    const b = $("#pp-play");
    if (b) { b.firstChild.textContent = on ? "Pause" : (T >= TOTAL ? "Replay" : "Play"); b.setAttribute("aria-pressed", on); }
    if (on && !raf) raf = requestAnimationFrame(loop);
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  // the player (blocks, controls, caption, signals) is brought fully into view when it is used, below the bar and the SIMULATION strip
  function toPlayer() {
    const pl = $("#pp-player"); if (!pl) return;
    const f = $(".pp .sim-flag"), b = $("#bar");
    const free = Math.ceil(Math.max(f ? f.getBoundingClientRect().bottom : 0, b ? b.getBoundingClientRect().bottom : 0));
    const r = pl.getBoundingClientRect();
    if (r.top >= free - 1 && r.bottom <= innerHeight + 1) return;
    if (r.top >= free - 1 && r.top - free < 8) return;          // already at the top: a tall player simply scrolls on
    root.scrollTo({ top: Math.max(0, scrollY + r.top - free - 10), behavior: reduce ? "auto" : "smooth" });
  }
  function play() { if (T >= TOTAL) T = 0; setPlaying(!playing); render(); if (playing) toPlayer(); }
  // Step: the finished frame of the next step (at step 9: the end). Back: the finished frame of the previous step.
  const fin = (j) => (j + 1) * DUR - 1e-6;
  function step(dir) {
    fresh = false;
    const i = stepAt(T);
    if (dir > 0) T = i === STEPS.length - 1 ? TOTAL : fin(i + 1);
    else T = fin(Math.max(0, i - 1));
    setPlaying(false);          // also sets the label: Replay at the end
    render();
  }
  function restart() { T = 0; cur = -1; render(); setPlaying(!reduce); }
  // a step button: playing goes on from the start of that step; paused shows its finished frame
  function jump(i) { fresh = false; T = playing && !reduce ? i * DUR : fin(i); lastTs = 0; render(); if (!playing) setPlaying(false); }
  function setSpeed(s) {
    speed = s;
    document.querySelectorAll(".pp-speed button").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.s) === s)));
  }
  // a new run keeps the current step and position, so the same step can be compared across bursts
  function choose(id) {
    runId = id; R = makeRun(id);
    document.querySelectorAll(".pp-choose button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.run === id)));
    $("#pp-run").innerHTML = runLine(R);
    render(true);
  }
  function runLine(R) {
    return `Run: data_in <b>${hx(R.data, 4)}</b> &middot; ${R.len ? `<b>${R.len}-bit burst</b> at bits ${R.start + R.len - 1}..${R.start}` : "<b>no burst</b>"} &middot; error_mask <b>${hx(R.mask, 8)}</b>
      ${tag("sim", SIM_SRC)}`;
  }

  // ---------------------------------------------------------------- page
  const page = {
    render() {
      if (!root.BEECC) return `<section class="page pp"><p class="kicker">Pipeline</p><h1 class="pp-title">js/ecc.js is not loaded.</h1></section>`;
      R = makeRun(runId);
      return `
      <section class="page pp" aria-labelledby="pp-title">
        <p class="sim-flag" role="status"><i></i>SIMULATION MODE &ndash; no board</p>
        <div class="pp-top">
          <p class="kicker">Pipeline &middot; one real run, step by step</p>
          <h1 class="pp-title" id="pp-title">Follow every bit through the design.</h1>
        </div>
        <p class="pp-banner" role="note"><b>Steps show the signal path. The real logic has no clock:</b> every output follows its inputs at once.
          Each value below is computed by the JavaScript copy of the RTL.</p>
        <div class="pp-choose" role="group" aria-label="Choose the run">
          ${RUNS.map(([id, n]) => `<button class="btn btn-ghost btn-xs" type="button" data-run="${id}" aria-pressed="${id === runId}">${n}<span class="pulse"></span></button>`).join("")}
        </div>
        <p class="pp-run" id="pp-run">${runLine(R)}</p>
        <div class="pp-player" id="pp-player">
        <ol class="pp-strip" aria-label="Blocks of burst_ecc_top in signal order">
          ${BLOCKS.map(([id, n, sub]) => `<li class="pp-blk" data-b="${id}"><b>${n}</b><small>${sub}</small></li>`).join("")}
        </ol>
        <div class="pp-bar">
          <div class="pp-ctl">
            <button class="btn btn-sm" id="pp-play" type="button" aria-pressed="false">Play<span class="pulse"></span></button>
            <button class="btn btn-ghost btn-sm" id="pp-back" type="button" aria-label="Back one step">Back<span class="pulse"></span></button>
            <button class="btn btn-ghost btn-sm" id="pp-step" type="button" aria-label="Forward one step">Step<span class="pulse"></span></button>
            <button class="btn btn-ghost btn-sm" id="pp-restart" type="button">Restart<span class="pulse"></span></button>
            <div class="pp-speed" role="group" aria-label="Speed">${[0.5, 1, 2].map(s => `<button type="button" data-s="${s}" aria-pressed="${s === speed}">${s}&times;</button>`).join("")}</div>
          </div>
          <div class="pp-prog" role="group" aria-label="Steps"><i class="pp-fill" id="pp-fill"></i>
            ${STEPS.map((s, i) => `<button type="button" data-i="${i}" title="${i + 1}. ${esc(s.title)}" aria-label="Step ${i + 1}: ${esc(s.title)}"><span>${i + 1}</span></button>`).join("")}</div>
        </div>
        <div class="pp-cap" id="pp-cap" aria-live="polite"></div>
        <div class="pp-panel" id="pp-panel"></div>
        </div>
        <p class="pp-legend"><i class="sw bad"></i>flipped by the burst, followed to the end (fN = frame bit N) &nbsp; <i class="sw mis"></i>dec = flipped by the decoder, a bit the burst never touched &nbsp; <i class="sw fix"></i>flipped back by a decoder
          &nbsp; <i class="sw par"></i>check bit</p>
        <p class="hw-foot">Press Play, or step at your own speed. Space plays or pauses, the arrow keys step back and forward. A new run keeps the current step.
          ${reduce ? "Reduced motion is on: each step is shown as a still frame." : ""} No cycle counts: the design is purely combinational.</p>
      </section>`;
    },
    enter() {
      if (!root.BEECC) return null;
      EL.panel = $("#pp-panel"); EL.cap = $("#pp-cap"); EL.fill = $("#pp-fill");
      EL.blocks = [...document.querySelectorAll(".pp-blk")]; EL.prog = [...document.querySelectorAll(".pp-prog button")];
      $("#pp-play").addEventListener("click", play);
      $("#pp-step").addEventListener("click", () => { step(1); toPlayer(); });
      $("#pp-back").addEventListener("click", () => { step(-1); toPlayer(); });
      $("#pp-restart").addEventListener("click", () => { restart(); toPlayer(); });
      document.querySelectorAll(".pp-speed button").forEach(b => b.addEventListener("click", () => setSpeed(Number(b.dataset.s))));
      EL.prog.forEach(b => b.addEventListener("click", () => { jump(Number(b.dataset.i)); toPlayer(); }));
      document.querySelectorAll(".pp-choose button").forEach(b => b.addEventListener("click", () => { choose(b.dataset.run); toPlayer(); }));
      const qs = new URLSearchParams((location.hash.split("?")[1]) || "");
      const q = qs.get("run");
      if (q && RUNS.some(x => x[0] === q)) { runId = q; R = makeRun(q); document.querySelectorAll(".pp-choose button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.run === q))); $("#pp-run").innerHTML = runLine(R); }
      cur = -1; T = 0; fresh = true; setSpeed(speed);
      const sN = Number(qs.get("step"));
      if (sN >= 1 && sN <= STEPS.length) {
        T = (sN - 1) * DUR + clamp(Number(qs.has("p") ? qs.get("p") : 1), 0, .9999) * DUR;
        render(); setPlaying(false);
      } else { T = 0; render(); setPlaying(false); }       // starts paused: Play runs the steps from step 1
      return null;
    },
    leave() { setPlaying(false); if (raf) cancelAnimationFrame(raf); raf = 0; cur = -1; EL.panel = null; },
    key(e) {
      if (!R || !EL.panel) return;
      if (e.key === " ") { if (e.target.closest && e.target.closest("button, a")) return; e.preventDefault(); play(); }   // Space on a button presses that button
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); toPlayer(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); toPlayer(); }
    },
    // for the checks: the cause shown for every output bit, and the panel HTML of any run and step, from the same code as the page
    causes: (data, len, start) => { const s = makeRunFrom(data, len, start); return K.map(k => dataTrace(s, k).map(x => x[0] ? [x[0], x[1]] : null).reverse()); },
    panelFor: (data, len, start, step) => panel(makeRunFrom(data, len, start), step - 1),
    // for the checks: the state of the player and the run
    state: () => ({ T, step: stepAt(T) + 1, playing, speed, run: runId, data_in: R && R.data, data_out: R && R.r.data_out,
                    corrected: R && R.r.corrected, uncorrectable: R && R.r.uncorrectable, verdict: R && R.v, total: TOTAL, dur: DUR })
  };
  root.BEPIPE = page;
})(window);
