// dashboard/js/how.js -- "How it works": the animated schematic of burst_ecc_top (js/schem.js), then six short chapters
// that each animate once as they scroll into view (same pattern as the reference dashboard).
// ONE example runs through every chapter: data_in 0xA3C5, burst starting at bit 12. Every bit and value shown is computed
// by js/ecc.js (the JavaScript copy of the RTL, checked against Vivado xsim); nothing is typed by hand.
// The burst table in chapter 6 comes from data/burst_table.js (written from dashboard/verify/xsim_tb_burst.txt).
// Deep links (for checks and screenshots): #/how?fin=1 (all chapters finished), #/how?blk=DEC0 (open a block's inside view),
// #/how?ch=3 (finished, scrolled to chapter 3). Exposed as window.BEHOW.
(function (root) {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const G = root.gsap;
  const reduceMQ = root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const LABEL = { board: "board", vivado: "Vivado report", sim: "simulation", computed: "computed", design: "design" };
  const tag = (kind, src) => `<span class="mtag ${kind}"${src ? ` title="${esc(src)}"` : ""}>${LABEL[kind]}</span>`;
  const SIM_SRC = "js/ecc.js, the JavaScript copy of rtl/*.v; checked against Vivado xsim on 16,424 cases with 0 mismatches (dashboard/verify/js_check_result.txt)";
  const bit = (v, i) => (v >>> i) & 1;
  const hx = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
  const pop = (v) => { let n = 0; v >>>= 0; while (v) { n += v & 1; v >>>= 1; } return n; };
  const XOR = "\u2295";
  const K = [0, 1, 2, 3];
  const DATA = 0xA3C5, START = 12;
  const DPOS = [3, 5, 6, 7];                       // rtl/hamming_dec.v:38-41: data[b] comes from cw[3], cw[5], cw[6], cw[7]
  const POSN = ["p0", "p1", "p2", "d0", "p4", "d1", "d2", "d3"];
  // what a decoder does with its flags: only a data bit at position syn can be flipped (par_err = 1); a check-bit position changes nothing
  const flips = (d, i) => d.single_err === 1 && d.syn === i && DPOS.includes(i);
  const doesText = (d) => d.double_err ? "flag (uncorrectable)" : !d.single_err ? "nothing (no error seen)"
    : DPOS.includes(d.syn) ? `flip data bit d${DPOS.indexOf(d.syn)} (position ${d.syn})` : `no data bit changed (position ${d.syn} is ${POSN[d.syn]})`;

  // ---------------------------------------------------------------- the example, from js/ecc.js
  function example() {
    const E = root.BEECC;
    const mk = (len) => {
      const mask = E.burstMask(len, START), r = E.top(DATA, mask), n = E.topNoInterleave(DATA, mask);
      return { len, mask, r, v: E.verdict(DATA, r), noil: n, vNo: E.verdict(DATA, n) };
    };
    return { b4: mk(4), b12: mk(12), b8: mk(8) };
  }

  // a row of bit cells, bit (n-1) on the left; cls(i) adds classes, gap every `grp` bits
  function cells(v, n, cls = () => "", grp = 4, lab = null, attr = () => "") {
    let s = "";
    for (let i = n - 1; i >= 0; i--) s += `<i class="b ${bit(v, i) ? "one" : ""} ${cls(i)}${i % grp === 0 && i ? " gap" : ""}" data-i="${i}"${attr(i)}>${bit(v, i)}${lab ? `<small>${lab(i)}</small>` : ""}</i>`;
    return `<span class="cells c${n}">${s}</span>`;
  }

  // ---------------------------------------------------------------- chapter art
  const art = {
    problem(ex) {
      const e = ex.b4, frame = ((e.r.cw[3] << 24) | (e.r.cw[2] << 16) | (e.r.cw[1] << 8) | e.r.cw[0]) >>> 0;
      const hitCw = Math.floor(START / 8);
      return `<div class="ha-art">
        <p class="ha-cap">No mixing: the codewords are sent one after another, frame = {cw3, cw2, cw1, cw0}</p>
        <div class="cwbands">${[3, 2, 1, 0].map(k => `<span class="${k === hitCw ? "hit" : ""}">cw${k}</span>`).join("")}</div>
        <div class="frame-row">${cells(frame, 32, (i) => (bit(e.mask, i) ? "burst " : "") + `k${Math.floor(i / 8)}`, 8)}</div>
        <p class="ha-cap">A 4-bit burst at bit ${START} flips bits ${START + 3}..${START}: <b class="al">all ${pop(e.mask)} land in cw${hitCw}</b>.
          One codeword can fix 1 error and spot 2, not ${pop(e.mask)}.</p>
        <p class="ha-res">Result without interleaving: <b class="${e.vNo === "SILENT ERROR" ? "al" : e.vNo === "DETECTED" ? "det" : "ok"}">${e.vNo}</b>
          ${tag("sim", SIM_SRC + "; frame = {cw3, cw2, cw1, cw0} as system B of tb/tb_burst.v")}</p>
      </div>`;
    },
    encode(ex, S) {
      const r = ex.b4.r, POS = S.MODEL.POS, EQ = S.MODEL.ENC_EQ;
      const nib0 = DATA & 15, cw0 = r.cw[0];
      const val = (n) => n[0] === "d" ? bit(nib0, Number(n[1])) : bit(cw0, POS.indexOf(n));
      return `<div class="ha-art">
        <p class="ha-cap">data_in = ${hx(DATA, 4)}, split into 4 nibbles; each one gets its own encoder</p>
        <div class="enc-rows">${K.map(k => { const nib = (DATA >>> (4 * k)) & 15;
          return `<div class="enc-row k${k}"><span class="lab">ENC${k}</span>${cells(nib, 4, () => "", 4, (i) => "d" + i)}<i class="arr" aria-hidden="true"></i>
            ${cells(r.cw[k], 8, (i) => POS[i][0] === "p" ? "par" : "", 8, (i) => POS[i])}<b class="hexv">${hx(r.cw[k], 2)}</b></div>`; }).join("")}</div>
        <table class="eqt"><caption>ENC0: nibble ${hx(nib0, 1)} ${tag("design", "rtl/hamming_enc.v")}</caption><tbody>
          ${["p1", "p2", "p4", "p0"].map(p => `<tr><th>${p}</th><td>= ${EQ[p].join(` ${XOR} `)}</td><td>= ${EQ[p].map(val).join(` ${XOR} `)} = <b>${val(p)}</b></td></tr>`).join("")}
        </tbody></table>
      </div>`;
    },
    interleave(ex, S) {
      const r = ex.b4.r;
      let frame = "";
      for (let j = 31; j >= 0; j--) { const m = S.MODEL.IL_MAP[j]; frame += `<i class="b k${m.k} ${bit(r.frame_tx, j) ? "one" : ""}${j % 4 === 0 && j ? " gap" : ""}" data-j="${j}" title="frame[${j}] = cw${m.k}[${m.i}]">${bit(r.frame_tx, j)}</i>`; }
      return `<div class="ha-art">
        <div class="il-cws">${K.map(k => `<div class="il-cw k${k}"><span class="lab">cw${k}</span>${cells(r.cw[k], 8, () => `k${k}`, 8)}</div>`).join("")}</div>
        <i class="arr down" aria-hidden="true"></i>
        <div class="frame-row il"><span class="cells c32">${frame}</span></div>
        <p class="ha-cap">frame_tx = ${hx(r.frame_tx, 8)}. Read it in groups of 4: one bit from cw0, cw1, cw2, cw3, then the next bit of each.</p>
      </div>`;
    },
    burst(ex) {
      const e = ex.b4, r = e.r, red = (i) => bit(e.mask, i) ? "burst" : "";
      return `<div class="ha-art">
        <div class="xor-rows">
          <div class="xr"><span class="lab">frame_tx</span>${cells(r.frame_tx, 32)}</div>
          <div class="xr op"><span class="lab">${XOR} error_mask</span>${cells(e.mask, 32, red)}</div>
          <div class="xr res"><span class="lab">= frame_rx</span>${cells(r.frame_rx, 32, red)}</div>
        </div>
        <p class="ha-cap">error_mask = ${hx(e.mask, 8)}: ${e.len} ones in a row from bit ${START}. Where the mask is 1, the bit flips.</p>
      </div>`;
    },
    decode(ex) {
      const e = ex.b4, r = e.r;
      const act = doesText;
      return `<div class="ha-art">
        <div class="dec-rows">${K.map(k => { const d = r.dec[k], bad = (r.cw[k] ^ r.rcw[k]) & 0xFF;
          return `<div class="dec-row k${k}"><span class="lab">rcw${k}</span>${cells(r.rcw[k], 8, (i) => (bit(bad, i) ? "burst" : "") + (flips(d, i) ? " flip" : ""), 8, null, (i) => flips(d, i) ? ` data-to="${bit(r.rcw[k], i) ^ 1}"` : "")}
            <span class="dk">syn <b>${d.syn}</b></span><span class="dk">par_err <b>${d.par}</b></span><span class="dk act ${d.double_err ? "det" : d.single_err ? "ok" : ""}">${act(d)}</span></div>`; }).join("")}</div>
        <p class="ha-res">data_out = <b class="${e.v === "CORRECTED" ? "ok" : "al"}">${hx(r.data_out, 4)}</b> &middot; corrected = ${r.corrected} &middot; uncorrectable = ${r.uncorrectable}
          &middot; <b class="ok">${e.v}</b> ${tag("sim", SIM_SRC)}</p>
      </div>`;
    },
    limits(ex) {
      const T = root.BE_BURST;
      if (!T) return `<p class="ha-cap">Burst table not available yet: run <code>node dashboard/verify/make_burst_data.js</code>.</p>`;
      const pct = (n, t) => 100 * n / t;
      const bar = (s, t, len, kind) => `<span class="sbar" role="img" aria-label="${len} bits ${kind}: ${s.corr} corrected, ${s.det} detected, ${s.wrong} silent of ${t}">
          ${[["corr", "corrected"], ["det", "detected"], ["wrong", "silent"]].map(([k, n]) => s[k] ? `<i class="sg ${k}" style="--w:${pct(s[k], t).toFixed(2)}%" data-tip="${len}-bit burst, ${kind}: ${s[k]} of ${t} ${n} (${pct(s[k], t).toFixed(0)}%)"></i>` : "").join("")}</span>`;
      const rows = T.rows.map(r => `<div class="lim-row${r.len === 12 ? " twelve" : ""}" data-len="${r.len}"><span class="ll">${r.len}</span>${bar(r.il, r.trials, r.len, "with interleaving")}${bar(r.noil, r.trials, r.len, "without")}</div>`).join("");
      const tbl = `<table class="lim-tab"><thead><tr><th rowspan="2">burst</th><th rowspan="2">trials</th><th colspan="3">with interleaving</th><th colspan="3">without</th></tr>
        <tr><th>corr.</th><th>det.</th><th>silent</th><th>corr.</th><th>det.</th><th>silent</th></tr></thead><tbody>
        ${T.rows.map(r => `<tr><td>${r.len}</td><td>${r.trials}</td><td>${r.il.corr}</td><td>${r.il.det}</td><td>${r.il.wrong}</td><td>${r.noil.corr}</td><td>${r.noil.det}</td><td>${r.noil.wrong}</td></tr>`).join("")}</tbody></table>`;
      return `<div class="ha-art lim">
        <div class="lim-legend"><span><i class="sw corr"></i>corrected</span><span><i class="sw det"></i>detected</span><span><i class="sw wrong"></i>silent error</span>
          ${tag("sim", T.src + " (" + T.tb + ": every start position, 20 words each)")}</div>
        <div class="lim-head"><span class="ll">bits</span><span>with interleaving</span><span>without</span></div>
        <div class="lim-rows">${rows}</div>
        <div class="lim-tip" id="lim-tip" hidden></div>
        <button class="btn btn-ghost btn-xs" type="button" id="lim-tbl-b" aria-expanded="false" aria-controls="lim-tbl">Show the table<span class="pulse"></span></button>
        <div class="lim-tbl" id="lim-tbl" hidden>${tbl}</div>
      </div>`;
    }
  };

  // the 12-bit case, explained with the example word (every value from js/ecc.js)
  function twelve(ex) {
    const e = ex.b12, r = e.r;
    const rows = K.map(k => { const d = r.dec[k], bad = (r.cw[k] ^ r.rcw[k]) & 0xFF, n = pop(bad), nib = (DATA >>> (4 * k)) & 15;
      return `<tr><td>cw${k}</td><td>${n}</td><td>${d.par}</td><td>${d.syn}</td><td>${doesText(d)}</td><td class="${d.data !== nib ? "al" : ""}">${hx(d.data, 1)} ${d.data !== nib ? "(should be " + hx(nib, 1) + ")" : ""}</td></tr>`; }).join("");
    const syn0 = r.dec[0].syn, allSame = r.dec.every(d => d.syn === syn0);
    return `<div class="how-aside"><p><b>Why 12 bits always fails.</b> 12 neighbouring bits put exactly 3 errors in every codeword.
      3 is an odd number, so the overall parity says &ldquo;one error&rdquo; and double_err stays 0. The syndrome points at a wrong place,
      so the decoder changes the wrong data bit or nothing at all. The decoder only ever flips data bits (positions 3, 5, 6, 7).
      ${allSame && !DPOS.includes(syn0) ? `Here every syndrome is ${syn0}, which is check bit ${POSN[syn0]}, so no data bit is changed and the wrong data passes straight through.` : ""}</p>
      <table class="tw-tab"><caption>data_in ${hx(DATA, 4)}, 12-bit burst at bit ${START} ${tag("sim", SIM_SRC)}</caption>
        <thead><tr><th></th><th>errors</th><th>par_err</th><th>syn</th><th>decoder does</th><th>data out</th></tr></thead><tbody>${rows}</tbody></table>
      <p>Result: data_out ${hx(r.data_out, 4)} instead of ${hx(DATA, 4)}, corrected = ${r.corrected}, uncorrectable = ${r.uncorrectable}: <b>${e.v}</b>.
      <p>13&ndash;16 bits: Some codewords now get 4 errors. The parity looks fine, so only the syndrome can catch them.
      For some burst positions the syndrome is also 0, and the burst passes silently.
      ${tag("computed", "js/ecc.js over every start position of 13-16-bit bursts: a burst is flagged exactly when one of its 4-error codewords has syndrome not 0; times 20 data words this gives the xsim counts (13: 160 flagged / 240 silent, 16: 280 / 60). Checked by dashboard/verify/how/run_how_check.mjs")}</p></div>`;
  }

  function chapters(ex, S) {
    const T = root.BE_BURST, row = (n) => T && T.rows.find(r => r.len === n);
    const r12 = row(12), r3 = row(3);
    // chapter 6 lines, every number read from data/burst_table.js (xsim): ranges where every trial with interleaving was
    // corrected / detected / silent, and the lengths where only some were detected
    const rng = (f) => { const L = T ? T.rows.filter(f).map(r => r.len) : []; return L.length ? [Math.min(...L), Math.max(...L)] : null; };
    const span = (a) => a && (a[0] === a[1] ? `${a[0]}` : `${a[0]}&ndash;${a[1]}`);
    const allC = rng(r => r.il.corr === r.trials), allD = rng(r => r.il.det === r.trials), part = rng(r => r.il.det > 0 && r.il.wrong > 0);
    const limits = T ? [
      `<span class="ch-line"><b class="nw">${span(allC)} bits</b> corrected</span>`,
      `<span class="ch-line"><b class="nw">${span(allD)} bits</b> detected (always flagged, the data can be wrong)</span>`,
      `<span class="ch-line"><b class="nw">12 bits</b> silent, ${r12.il.wrong} of ${r12.trials}</span>`,
      `<span class="ch-line"><b class="nw">${span(part)} bits</b> only partly detected</span>`,
      `<span class="ch-line ch-after">Without interleaving, ${r3.noil.wrong} of ${r3.trials} three-bit bursts are already silent. ${tag("sim", T.src + " (" + T.tb + ": every start position, 20 words each)")}</span>`].join("")
      : "Burst results not available yet.";
    return [
      ["problem", "A burst flips neighbours.",
        `A scratch or a spike of noise lasts longer than one bit, so bits next to each other go wrong <b>together</b>. That is a burst error.
         A Hamming code fixes 1 wrong bit in a codeword and spots 2. A burst puts more than that into one codeword.`],
      ["encode", "4 bits become 8.",
        `Each encoder adds 3 check bits (p1, p2, p4), each an XOR of 3 data bits, and one overall parity bit p0 that makes the XOR of all 8 bits 0.
         This is extended Hamming (8,4), also called SECDED: it corrects a single error and detects a double error.`],
      ["interleave", "Mix the codewords.",
        `The interleaver is only wires. Bit i of codeword k goes to frame bit 4i + k, so the 32-bit frame takes one bit from each codeword in turn.
         Neighbouring frame bits now belong to <b>different</b> codewords.`],
      ["burst", "The burst hits.",
        `The fault injector XORs the frame with error_mask: 32 XOR gates, one per bit. A 1 in the mask flips that bit.
         Here a 4-bit burst flips frame bits ${START + 3}..${START}, which is what a real burst would do on a wire.`],
      ["decode", "Spread out, then fixed.",
        `The deinterleaver puts the bits back into 4 codewords. The 4 flipped bits are now shared out: <b>one per codeword</b>.
         Each decoder recomputes the checks. The syndrome {s4, s2, s1} gives the position of the wrong bit; the overall parity says whether the number of errors is odd.
         Parity wrong: treated as one error, flip the data bit at position syn, if there is one. Parity right but syndrome not 0: 2 errors, flag them. Both 0: no error seen.`],
      ["limits", "Where it works, and where it fails.",
        limits, twelve(ex)]
    ];
  }

  // ---------------------------------------------------------------- per-chapter animation, played once on scroll
  const play = {
    problem(el) {
      return G.timeline().from(el.querySelectorAll(".frame-row .b"), { autoAlpha: 0, y: -8, duration: .2, stagger: .02 })
        .add(() => el.querySelectorAll(".b.burst").forEach(b => b.classList.add("hit")), "+=.2")
        .from(el.querySelectorAll(".b.burst"), { scale: 1.5, duration: .35, stagger: .08 }, "<")
        .from(el.querySelectorAll(".ha-cap, .ha-res"), { autoAlpha: 0, y: 10, duration: .4, stagger: .15 });
    },
    encode(el) {
      const tl = G.timeline();
      el.querySelectorAll(".enc-row").forEach((r, n) => {
        tl.from(r.querySelectorAll(".cells")[0].children, { autoAlpha: 0, x: -10, duration: .2, stagger: .05 }, n * .35)
          .from(r.querySelector(".arr"), { scaleX: 0, transformOrigin: "left", duration: .25 }, n * .35 + .2)
          .from(r.querySelectorAll(".cells")[1].children, { autoAlpha: 0, scale: .5, duration: .2, stagger: .04 }, n * .35 + .4);
      });
      return tl.from(el.querySelectorAll(".eqt tr"), { autoAlpha: 0, x: 14, duration: .3, stagger: .15 }, 1.7);
    },
    interleave(el) {
      const tl = G.timeline().from(el.querySelectorAll(".il-cw"), { autoAlpha: 0, x: -14, duration: .3, stagger: .1 });
      const fr = [...el.querySelectorAll(".frame-row.il .b")].sort((a, b) => a.dataset.j - b.dataset.j);
      return tl.from(fr, { autoAlpha: 0, y: -24, duration: .25, stagger: .045 }, .6).from(el.querySelector(".ha-cap"), { autoAlpha: 0, duration: .4 });
    },
    burst(el) {
      const rows = el.querySelectorAll(".xr");
      return G.timeline().from(rows[0], { autoAlpha: 0, y: 10, duration: .3 })
        .from(rows[1], { autoAlpha: 0, y: 10, duration: .3 }, .4)
        .from(rows[2].querySelectorAll(".b"), { autoAlpha: 0, duration: .15, stagger: .02 }, .9)
        .from(rows[2].querySelectorAll(".b.burst"), { scale: 1.6, duration: .35, stagger: .08 })
        .from(el.querySelector(".ha-cap"), { autoAlpha: 0, duration: .4 });
    },
    decode(el) {
      return G.timeline().from(el.querySelectorAll(".dec-row"), { autoAlpha: 0, x: -14, duration: .3, stagger: .15 })
        .from(el.querySelectorAll(".dec-row .b.burst"), { scale: 1.6, duration: .3, stagger: .1 })
        .from(el.querySelectorAll(".dk"), { autoAlpha: 0, duration: .25, stagger: .05 })
        .add(() => fixBits(el))
        .from(el.querySelector(".ha-res"), { autoAlpha: 0, y: 10, duration: .4 });
    },
    limits(el) {
      return G.timeline().from(el.querySelectorAll(".sbar"), { scaleX: 0, transformOrigin: "left", duration: .5, stagger: .03, ease: "power2.out" })
        .from(el.querySelectorAll(".how-aside"), { autoAlpha: 0, y: 20, duration: .5 }, .6);
    }
  };
  function finish(a) {
    a.querySelectorAll(".b.burst").forEach(b => b.classList.add("hit"));
    fixBits(a);
  }
  // the bit each decoder flips (position syn, when par_err = 1) shows its new value; values from js/ecc.js
  function fixBits(a) {
    // gold "fixed" only when the burst had flipped that bit; a bit the burst never touched is flipped wrong (miscorrection)
    a.querySelectorAll(".dec-row .b.flip").forEach(b => { b.firstChild.textContent = b.dataset.to;
      if (b.classList.contains("burst")) { b.classList.add("fixed"); b.title = "the decoder flips this bit back"; }
      else { b.classList.add("mis"); b.title = "flipped by the decoder: the burst never touched this bit"; } });
  }

  // ---------------------------------------------------------------- page
  let io = null, onScroll = null, sch = null;
  const param = (k) => { const m = location.hash.match(new RegExp(`[?&]${k}=([\\w.]+)`)); return m ? m[1] : null; };
  const page = {
    render() {
      const S = root.BESCHEM, ex = example(), ch = chapters(ex, S), C = root.BE_SCHEM_CHECK;
      const check = C ? `<p class="sc-check">Compared with Vivado's elaborated design: <b>${C.compared - C.mismatches} matched, ${C.mismatches} mismatched, ${C.untraceable} not traceable</b>
          ${tag("vivado", C.src + " (Vivado export: " + C.netlist + ")")}
          ${C.untraceable ? `<button class="linkish" type="button" id="sc-more" aria-expanded="false" aria-controls="sc-more-t">Show details</button>` : ""}</p>
          ${C.untraceable ? `<p class="sc-more-t" id="sc-more-t" hidden>Not traceable: in all 4 decoders, Vivado's elaborated design leaves one pin with no net, the second input
            of the XOR that corrects data[0] (DECk/data0_i/I1). Six different ways of tracing it in Vivado all find no net, so these ${C.untraceable} are counted apart, not as matches.
            The drawing follows the RTL line (rtl/hamming_dec.v:38). In the fully synthesized design each decoder's data[0] depends on all 8 bits of its codeword,
            which needs the correction term (without it, only 1 bit) ${tag("vivado", "dashboard/verify/schematic/trace_data0_result.txt (trace_data0.tcl; log: trace_data0_vivado_log.txt)")};
            simulation shows the correction works ${tag("sim", "dashboard/verify/js_check_result.txt: 16,424 cases, Vivado xsim")}.</p>` : ""}`
        : `<p class="sc-check">Schematic check not available yet: run <code>node dashboard/verify/schematic/check_schematic.js</code>.</p>`;
      return `
      <section class="page how" aria-labelledby="how-title">
        <div class="how-rail" aria-hidden="true"><span class="how-fill" id="how-fill"></span>
          ${[0, ...ch.map((c, i) => i + 1)].map((c, i) => `<i style="top:${(100 * i / ch.length).toFixed(1)}%"></i>`).join("")}</div>
        <header class="how-head">
          <p class="kicker">How it works &middot; one circuit, six steps</p>
          <h1 class="hw-title" id="how-title">Spread the burst out.<br><span>Fix it one bit at a time.</span></h1>
          <p class="how-lead">One example all the way through: data_in ${hx(DATA, 4)}, a burst starting at bit ${START}.</p>
          <div class="how-scroll" aria-hidden="true"><i></i></div>
        </header>
        <section class="sc-sec" aria-labelledby="sc-title">
          <div class="sc-top">
            <div>
              <h2 class="ch-h sc-h" id="sc-title">The circuit, block by block.</h2>
              <p class="sc-note">Drawn from the RTL. The logic has no clock; the animation timing is only for viewing.</p>
            </div>
            <button class="btn btn-ghost btn-xs" type="button" id="sc-replay">Replay<span class="pulse"></span></button>
          </div>
          ${check}
          <div class="sc-host" id="sc-host"></div>
        </section>
        ${ch.map(([k, title, body, extra], i) => `
        <article class="ch ${i % 2 ? "flip" : ""}" data-k="${k}" id="ch-${i + 1}" aria-labelledby="ch-${k}">
          <div class="ch-copy">
            <p class="ch-num">${String(i + 1).padStart(2, "0")}</p>
            <h2 class="ch-h" id="ch-${k}">${title}</h2>
            <p class="ch-body">${body}</p>
            ${extra || ""}
          </div>
          <div class="ch-art">${art[k](ex, S)}</div>
        </article>`).join("")}
        <footer class="how-end">
          <h2 class="ch-h">Now try it yourself.</h2>
          <div class="how-cta">
            <a class="btn" href="#/demo">Aim a burst<span class="pulse"></span></a>
            <a class="btn btn-ghost" href="#/hardware">See the numbers<span class="pulse"></span></a>
          </div>
        </footer>
      </section>`;
    },
    enter() {
      const fin = reduceMQ || !G || !("IntersectionObserver" in root) || param("fin") || param("ch") || param("blk");
      // schematic
      sch = root.BESCHEM.create($("#sc-host"));
      const replay = $("#sc-replay");
      // Replay: the whole drawing is brought into view (it fits below the bar at 1280 x 800), then the animation runs
      replay.addEventListener("click", () => {
        const st = $("#sc-host .sc-stage"), r = st && st.getBoundingClientRect(), bar = document.querySelector(".bar").getBoundingClientRect().bottom;
        if (r && (r.top < bar || r.bottom > innerHeight)) scrollTo({ top: r.top + scrollY - bar - 10, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        sch.replay();
      });
      if (fin) sch.replay(true); else {
        // play the schematic when it first comes into view
        const so = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { so.disconnect(); sch.replay(); } }, { threshold: .3 });
        so.observe($("#sc-host"));
        page._so = so;
      }
      const more = $("#sc-more");
      if (more) more.addEventListener("click", () => { const t = $("#sc-more-t"), open = t.hidden; t.hidden = !open; more.setAttribute("aria-expanded", String(open)); more.textContent = open ? "Hide details" : "Show details"; });
      // chapter 6: table toggle and bar tooltips
      const tb = $("#lim-tbl-b");
      if (tb) tb.addEventListener("click", () => { const t = $("#lim-tbl"), open = t.hidden; t.hidden = !open; tb.setAttribute("aria-expanded", String(open)); tb.firstChild.textContent = open ? "Hide the table" : "Show the table"; });
      const tip = $("#lim-tip"), rowsEl = document.querySelector(".lim-rows");
      if (tip && rowsEl) {
        rowsEl.addEventListener("pointermove", (e) => {
          const s = e.target.closest(".sg");
          if (!s) { tip.hidden = true; return; }
          const box = rowsEl.parentElement.getBoundingClientRect();
          tip.textContent = s.dataset.tip; tip.hidden = false;
          tip.style.left = Math.min(box.width - tip.offsetWidth - 8, Math.max(8, e.clientX - box.left + 14)) + "px";
          tip.style.top = (e.clientY - box.top - 44) + "px";
        });
        rowsEl.addEventListener("pointerleave", () => { tip.hidden = true; });
      }
      // chapters
      const arts = document.querySelectorAll(".ch");
      if (fin) arts.forEach(a => finish(a));
      else {
        io = new IntersectionObserver((es) => es.forEach(e => {
          if (!e.isIntersecting || e.target.dataset.state === "done") return;
          const a = e.target; a.dataset.state = "done"; io.unobserve(a);
          G.from(a.querySelectorAll(".ch-copy > *"), { y: 30, autoAlpha: 0, duration: .6, stagger: .08, ease: "power3.out" });
          const tl = play[a.dataset.k] && play[a.dataset.k](a);
          if (tl) tl.delay(.25);
        }), { threshold: .3 });
        arts.forEach(a => io.observe(a));
        G.from(".how-head > *", { y: 30, autoAlpha: 0, duration: .7, stagger: .1, ease: "power3.out" });
      }
      const fill = $("#how-fill");
      onScroll = () => {
        const max = document.documentElement.scrollHeight - innerHeight;
        if (fill) fill.style.height = (max > 0 ? 100 * scrollY / max : 0).toFixed(1) + "%";
      };
      addEventListener("scroll", onScroll, { passive: true }); onScroll();
      // deep links for checks and screenshots
      const blk = param("blk"), chN = param("ch");
      if (blk) setTimeout(() => sch.open(blk), 60);
      else if (chN) setTimeout(() => { const a = $("#ch-" + chN); if (a) scrollTo(0, a.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 76) - 10); }, 60);
      return true;
    },
    leave() {
      if (io) io.disconnect(); io = null;
      if (page._so) page._so.disconnect(); page._so = null;
      if (onScroll) removeEventListener("scroll", onScroll); onScroll = null;
      if (sch) sch.destroy(); sch = null;
    },
    schem: () => sch
  };
  root.BEHOW = page;
})(window);
