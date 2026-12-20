// dashboard/js/hardware.js -- Hardware tab: what the design does and what it costs, every number with its evidence badge.
// Part A "Simulation and Vivado reports": 1 summary cards, 2 burst results chart (+ table), 3 verification, 4 FPGA
// resources (+ timing and power), 5 live waveform (js/live.js), 6 Vivado simulation evidence (closed; js/waveview.js).
// Part B "Measured on the board": 7 on the real board, filled only by real board replies of this visit (js/board.js:
//   ping, Demo runs, long test, live board waveform); until then "not available yet". Part A numbers come only from files
//   written by scripts in dashboard/verify/: data/hw_data.js (make_hw_data.js), data/burst_table.js (make_burst_data.js),
//   data/wave_data.js (wave/vcd_to_js.js). Nothing here is typed by hand; a value with no file is "not available yet".
// The waveform viewers are laid out like Vivado's wave window (js/waveview.js).
// Deep link (checks and screenshots): #/hardware?sec=wave&case=1&zoom=2&open=DEC0,cw  (opens the evidence; case 0-4).
// Exposed as window.BEHWPAGE.
(function (root) {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const LABEL = { board: "measured on the board", plumbing: "plumbing test, not a board", vivado: "Vivado report", sim: "simulation", computed: "computed", design: "design" };
  const tag = (kind, src) => `<span class="mtag ${kind}"${src ? ` title="${esc(src)}"` : ""}>${LABEL[kind]}</span>`;
  const int = (n) => Math.round(n).toLocaleString("en-US");
  const reduce = root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NA = `<span class="na">not available yet</span>`;

  // ---------------------------------------------------------------- 1. summary cards
  function cards(H, B) {
    const b = H.burst, rng = (r) => r ? (r[0] === r[1] ? `${r[0]}` : `${r[0]}&ndash;${r[1]}`) : "&ndash;";
    const top = H.resources.rows[0];
    const card = (big, unit, what, badge, cls = "") => `<div class="hx-card ${cls}"><p class="hx-big">${big}${unit ? `<small>${unit}</small>` : ""}</p><p class="hx-what">${what}</p><p class="hx-src">${badge}</p></div>`;
    const bsrc = `${b.src} (${b.tb}: every start position, 20 words each, with interleaving)`;
    return `<div class="hx-cards">
      ${card(rng(b.allCorrected), "bits", "every burst <b>corrected</b>", tag("sim", bsrc), "ok")}
      ${card(rng(b.allDetected), "bits", "every burst <b>detected</b>: uncorrectable = 1, never silent", tag("sim", bsrc), "det")}
      ${card(b.someSilent ? `${b.someSilent[0]}+` : "&ndash;", "bits", `<b>not safe</b>: some bursts pass silently (tested up to ${b.maxLen} bits)`, tag("sim", bsrc), "bad")}
      ${card(`${H.hamming.pass}/${H.hamming.total}`, "", `codec test passed (${H.hamming.fail} failed)`, tag("sim", `${H.hamming.src} (${H.hamming.tb})`))}
      ${card(top.luts.used, "LUTs", `full design on ${H.resources.part}`, tag("vivado", top.luts.src))}
      ${card(top.regs.used, "registers", "purely combinational: no clock", tag("vivado", top.regs.src))}
    </div>`;
  }

  // ---------------------------------------------------------------- 2. burst results chart (100% stacked bars) + table
  function chart(B) {
    const seg = (n, t, cls, what, len, sys) => n ? `<i class="sg ${cls}" style="flex:${n}" title="${len} bits, ${sys}: ${what} ${n} of ${t}"></i>` : "";
    const bar = (r, sys) => `<div class="sbar" role="img" aria-label="${r.len} bits, ${sys}: corrected ${r.c}, detected ${r.d}, silent ${r.w} of ${r.t}">
        ${seg(r.c, r.t, "corr", "corrected", r.len, sys)}${seg(r.d, r.t, "det", "detected", r.len, sys)}${seg(r.w, r.t, "wrong", "silent error", r.len, sys)}</div>`;
    const rows = B.rows.map(x => ({ len: x.len, t: x.trials, il: x.il, no: x.noil }));
    const body = rows.map(r => `<div class="bc-row"><span class="bc-len">${r.len}</span>
        ${bar({ len: r.len, t: r.t, c: r.il.corr, d: r.il.det, w: r.il.wrong }, "with interleaving")}
        ${bar({ len: r.len, t: r.t, c: r.no.corr, d: r.no.det, w: r.no.wrong }, "without interleaving")}</div>`).join("");
    const half = (k, title) => `<table class="hx-tbl-half"><caption>${title}</caption><thead><tr><th>bits</th><th>trials</th><th>corrected</th><th>detected</th><th>silent</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${r.len}</th><td>${r.t}</td><td>${r[k].corr}</td><td>${r[k].det}</td><td>${r[k].wrong}</td></tr>`).join("")}</tbody></table>`;
    const tbl = `<table class="hx-tbl-wide"><thead><tr><th>burst bits</th><th>trials</th><th>with: corrected</th><th>detected</th><th>silent</th><th>without: corrected</th><th>detected</th><th>silent</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th>${r.len}</th><td>${r.t}</td><td>${r.il.corr}</td><td>${r.il.det}</td><td>${r.il.wrong}</td><td>${r.no.corr}</td><td>${r.no.det}</td><td>${r.no.wrong}</td></tr>`).join("")}</tbody></table>
      <div class="hx-tbl-narrow">${half("il", "With interleaving")}${half("no", "Without interleaving")}</div>`;
    return `<div class="hw-chart hx-chart">
      <p class="ch-title">Every burst of 1&ndash;16 bits at every start position <span>(share of trials)</span> ${tag("sim", B.src + " (" + B.tb + ")")}</p>
      <div class="legend"><span><i class="sw corr"></i>corrected</span><span><i class="sw det"></i>detected (uncorrectable = 1)</span><span><i class="sw wrong"></i>silent error</span></div>
      <div class="bc" role="group" aria-label="Burst results per length">
        <div class="bc-row bc-head"><span class="bc-len">bits</span><span>with interleaving</span><span>without interleaving</span></div>
        ${body}
      </div>
      <button class="linkish" type="button" id="hx-tbl-b" aria-expanded="false" aria-controls="hx-tbl">Show as a table</button>
      <div class="tview hx-tbl" id="hx-tbl" hidden>${tbl}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- 3. verification
  function verification(H) {
    const j = H.jsCheck, s = H.schem, h = H.hamming, b = H.burst;
    const row = (name, what, cases, mism, badge) => `<tr><th>${name}<small>${what}</small></th><td data-l="Cases"><span>${cases}</span></td><td data-l="Mismatches"><span>${mism}</span></td><td data-l="Source"><span>${badge}</span></td></tr>`;
    return `<div class="hw-chart hx-ver">
      <div class="tview open"><table>
        <thead><tr><th>Test</th><th>Cases</th><th>Mismatches</th><th>Source</th></tr></thead>
        <tbody>
          ${row("tb_hamming", "encoder + decoder: every data value with every 0-, 1- and 2-bit error", int(h.total), `<b class="${h.fail ? "al" : "ok"}">${h.fail}</b> failed`, tag("sim", `${h.src} (${h.tb})`))}
          ${row("tb_burst", "every burst length 1&ndash;16 at every start, with and without interleaving", `${int(b.trials)} trials per system`, `<span class="na">counts only, no pass/fail</span>`, tag("sim", `${b.src} (${b.tb})`))}
          ${row("JavaScript vs xsim", "js/ecc.js (used by every page) against the RTL in Vivado xsim", `${int(j.cases)} cases, ${int(j.values)} values${j.ruleCases ? `<small>+ ${int(j.ruleCases)} burst-mask rule cases</small>` : ""}`, `<b class="${j.mismatches ? "al" : "ok"}">${j.mismatches}</b>`, tag("sim", `${j.src} (${j.tb})`))}
          ${row("Schematic vs Vivado", "the How it works drawing against Vivado's elaborated netlist", `${int(s.compared)} connections`, `<b class="${s.mismatches ? "al" : "ok"}">${s.mismatches}</b>${s.untraceable ? `, <b class="warn">${s.untraceable} not traceable</b>` : ""}`, tag("vivado", s.src))}
        </tbody></table></div>
      ${s.untraceable ? `<p class="ch-note"><b>Not traceable (${s.untraceable}):</b> ${esc(s.why)}</p>` : ""}
    </div>`;
  }

  // ---------------------------------------------------------------- 4. FPGA resources
  function resources(H) {
    const R = H.resources, name = { burst_ecc_top: "Full design (burst_ecc_top)", hamming_enc: "Encoder (hamming_enc)", hamming_dec: "Decoder (hamming_dec)" };
    const cell = (c) => `${int(c.used)}<small>of ${int(c.avail)} (${c.pct}%)</small>`;
    return `<div class="hw-chart hx-res">
      <div class="tview open"><table>
        <thead><tr><th>${R.part}, after synthesis</th><th>LUTs</th><th>Registers</th><th>I/O pins</th><th>Source</th></tr></thead>
        <tbody>${R.rows.map(r => `<tr><th>${name[r.top] || r.top}</th><td data-l="LUTs"><span>${cell(r.luts)}</span></td><td data-l="Registers"><span>${cell(r.regs)}</span></td><td data-l="I/O pins"><span>${cell(r.iob)}</span></td><td data-l="Source"><span>${tag("vivado", r.file + " (lines " + [r.luts.src, r.regs.src, r.iob.src].map(x => x.split(":").pop()).join(", ") + ")")}</span></td></tr>`).join("")}</tbody>
      </table></div>
      <p class="ch-note">Encoder and decoder are each synthesized alone, as their own top module, with the same settings (${R.script}). Percentages are of the whole ${R.part}.</p>
      ${boardBuild(H.boardBuild)}
    </div>`;
  }
  // the bitstream build for the board (board/build.tcl): UART wrapper + burst_ecc_top, after place and route
  function boardBuild(b) {
    if (!b) return `<p class="ch-note">Board build (UART wrapper): ${NA}</p>`;
    const cell = (c) => `${int(c.used)}<small>of ${int(c.avail)} (${c.pct}%)</small>`;
    return `<div class="tview open hx-bb"><table>
        <thead><tr><th>${esc(b.device)}, board build, ${esc(b.state.toLowerCase())}</th><th>LUTs</th><th>Registers</th><th>I/O pins</th><th>Source</th></tr></thead>
        <tbody><tr><th>UART wrapper + design (${esc(b.top)})</th><td data-l="LUTs"><span>${cell(b.luts)}</span></td><td data-l="Registers"><span>${cell(b.regs)}</span></td><td data-l="I/O pins"><span>${cell(b.iob)}</span></td><td data-l="Source"><span>${tag("vivado", b.file + " (lines " + [b.luts.src, b.regs.src, b.iob.src].map(x => x.split(":").pop()).join(", ") + ")")}</span></td></tr></tbody>
      </table></div>
      <p class="ch-note">The board build adds the UART link (board/, ${esc(b.script)}) around burst_ecc_top, which is used unchanged: its registers are the UART, the frame buffer and a structural copy of the rtl/ blocks for the detailed reply. Messages: ${b.errors.n} errors, ${b.critical.n} critical warnings, ${b.warnings.n} warning ${tag("vivado", b.critical.src.replace(/:\d+$/, "") + ":" + b.errors.src.split(":").pop() + "-" + b.warnings.src.split(":").pop())}.</p>`;
  }

  // ---------------------------------------------------------------- timing and power (Vivado reports, none yet)
  function reports(H) {
    const li = (what, v, note) => `<tr><th>${what}</th><td data-l="Value"><span>${v}</span></td><td data-l="Status"><span>${note}</span></td></tr>`;
    return `<div class="hw-chart hx-board"><div class="tview open"><table>
      <thead><tr><th>Report</th><th>Value</th><th>Status</th></tr></thead><tbody>
      ${H.boardBuild ? li("Timing report (board build)", `WNS ${H.boardBuild.wns.ns} ns, WHS ${H.boardBuild.whs.ns} ns ${tag("vivado", H.boardBuild.wns.src)}`, `${H.boardBuild.setupFail.n} setup and ${H.boardBuild.holdFail.n} hold failing endpoints, ${esc(H.boardBuild.period)} ${tag("vivado", H.boardBuild.setupFail.src)}. burst_ecc_top alone has no clock, so it has no timing report of its own.`)
        : li("Timing report", H.timing ? H.timing.files.join(", ") : NA, H.timing ? "" : "no timing report in dashboard/verify yet")}
      ${li("Power report", H.power ? H.power.files.join(", ") : NA, H.power ? "" : "no power report in dashboard/verify yet; no estimate is shown")}
      </tbody></table></div></div>`;
  }
  // ---------------------------------------------------------------- B. measured on the board
  // filled only from js/board.js (real replies of this visit; a plumbing-test stub is labelled as such, never as the board)
  function board() {
    const li = (what, v, note) => `<tr><th>${what}</th><td data-l="Value"><span>${v}</span></td><td data-l="Status"><span>${note}</span></td></tr>`;
    const BB = root.BEBOARD, S = BB ? BB.state() : {}, mode = root.BELIVE ? root.BELIVE.mode() : "none";
    const need = "needs a run on the real board (Demo: Connect board)";
    const k = (x) => tag(x, "reply bytes read from the serial port by js/board.js in this visit");
    const P = S.ping, T = S.long;
    const any = !!(P && P.ok) || S.runs > 0 || !!T;
    const plumb = (P && P.kind === "plumbing") || (T && T.kind === "plumbing");
    const vt = (o) => Object.entries(o).map(([a, n]) => `${a.toLowerCase()} ${int(n)}`).join(", ");
    return `<div class="hw-chart hx-board"><div class="tview open"><table>
      <thead><tr><th>Measurement</th><th>Value</th><th>Status</th></tr></thead><tbody>
      ${li("Board link (ping)", P ? `sent <code>${P.tx}</code>, received <code>${P.rx || "nothing"}</code> (${P.ms} ms) ${k(P.kind)}` : NA, P ? (P.ok ? "answered correctly" : `<b class="al">failed</b>: ${esc(P.err)}`) : need)}
      ${li("Runs on the Demo page", S.runs ? `${int(S.runs)} runs: <b class="ok">${int(S.matches)} MATCH</b>, <b class="${S.mismatches ? "al" : "ok"}">${int(S.mismatches)} MISMATCH</b>, <b class="${S.failures ? "al" : "ok"}">${int(S.failures)} failed replies</b> ${k(BB.kind())}` : NA, S.runs ? "each board reply compared with js/ecc.js" : need)}
      ${li("Burst tests on the EDGE Artix 7", T ? `${int(T.done)} of ${int(T.total)} cases of tb_burst: <b class="${T.mismatches ? "al" : "ok"}">${int(T.mismatches)} mismatches</b>, <b class="${T.linkErrors ? "al" : "ok"}">${int(T.linkErrors)} link errors</b>; board verdicts: ${vt(T.verdicts)} ${k(T.kind)}` : NA,
          T ? (T.stopped ? "stopped early" : "every case compared with js/ecc.js") + "; the log is saved from the Demo page" : need)}
      ${li("Live board waveform", mode === "board" && root.BELIVE.count() ? "below" : NA, mode === "board" ? "board runs of this visit, below" : need + "; simulation runs are never shown here")}
      </tbody></table></div>
      <p class="ch-note">${!any ? "Nothing in this part was measured yet. The design has not run on the EDGE Artix 7."
        : plumb ? "<b>PLUMBING TEST:</b> these values are replayed Vivado xsim reply bytes from a test stub, not a board."
        : "Measured on the board in this visit: the EDGE Artix&nbsp;7 over UART. Reloading the page clears these values; the long-test log keeps them."}</p>
      ${mode === "board" ? `<div class="lw" id="hx-blive"></div>` : ""}</div>`;
  }

  // ---------------------------------------------------------------- the viewers (js/waveview.js, js/live.js)
  let W = null, ev = null, live = null, offs = [];
  // the live waveform: simulation runs in Part A (section 5), board runs in Part B (section 7); never both
  function mountLive() {
    if (live) live.unmount(); live = null;
    const board = root.BELIVE && root.BELIVE.mode() === "board", a = $("#hx-live"), b = $("#hx-blive");
    if (a) a.innerHTML = "";
    if (!root.BELIVE) return;
    if (board && b) live = root.BELIVE.mount(b, { p: "lv", demoLink: true });
    else if (!board && a) live = root.BELIVE.mount(a, { p: "lv", demoLink: true });
    if (board && a) a.innerHTML = `<p class="lw-empty">Board mode: the live waveform of the board runs is in Part B, section 7.</p>`;
  }
  function refreshBoard() { const h = $("#hx-board-body"); if (h) h.innerHTML = board(); mountLive(); }
  // only the table rows (the live panel keeps its viewer state)
  function refreshRows() {
    const h = $("#hx-board-body"); if (!h) return;
    const t = document.createElement("div"); t.innerHTML = board();
    const old = h.querySelector(".tview"), neu = t.querySelector(".tview"); if (old && neu) old.replaceWith(neu);
    const on = h.querySelector(".ch-note"), nn = t.querySelector(".ch-note"); if (on && nn) on.replaceWith(nn);
  }
  const EV_NOTE = "The design has no clock: each case is held 100 ns only to space the cases on the time axis. Click or drag in the waves to move the cursor.";
  function evidence() {
    if (!W) return `<p>${NA}</p>`;
    return `<details class="hx-ev" id="hx-ev"><summary><span class="hx-ev-t">Vivado simulation evidence</span>
        <span class="hx-ev-s">the recorded xsim run of 5 cases (not live) ${tag("sim", W.src + " (testbench " + W.tb + ", log " + W.log + "; converted by " + W.made_by + ")")}</span></summary>
      <div class="hx-ev-body"><p class="wv-label"><b>Simulation: recorded from Vivado xsim, not live.</b></p><div id="hx-ev-view"></div></div></details>`;
  }
  // open the evidence section and start its viewer (once)
  function openEvidence(qs) {
    const d = $("#hx-ev"); if (!d || !W) return;
    d.open = true;
    if (ev) return;
    ev = root.BEWAVE.create($("#hx-ev-view"), W, { p: "wv", axis: "ns", caseButtons: true, note: EV_NOTE, label: "Recorded Vivado waveforms",
      open: ((qs && qs.get("open")) || "").split(",").filter(Boolean), zoom: Number(qs && qs.get("zoom")) || 1 });
    const c = Number(qs && qs.get("case"));
    if (qs && qs.has("case") && W.cases[c]) ev.jumpCase(c); else ev.jumpCase(1);
  }

  // ---------------------------------------------------------------- page
  const page = {
    render() {
      const H = root.BE_HW, B = root.BE_BURST;
      W = root.BE_WAVE;
      if (!H || !B) return `<section class="page hw"><p class="kicker">Hardware</p><h1 class="hw-title">No data loaded.</h1>
        <p class="hw-lead">Run <code>node dashboard/verify/make_hw_data.js</code>, then reload.</p></section>`;
      const sec = (id, n, title, sub, body) => `<section class="hx-sec" id="hx-${id}" aria-labelledby="hx-${id}-h"><h2 class="hx-h" id="hx-${id}-h"><span>${n}</span>${title}</h2>${sub ? `<p class="hx-sub">${sub}</p>` : ""}${body}</section>`;
      const part = (id, cls, title, sub) => `<header class="hx-part ${cls}" id="hx-part-${id}"><p class="hx-part-k">${id === "sim" ? "Part A" : "Part B"}</p><h2 class="hx-part-h">${title}</h2><p class="hx-part-s">${sub}</p></header>`;
      return `
      <section class="page hw hx" aria-labelledby="hx-title">
        <div class="hx-top">
          <p class="kicker">Hardware &middot; verification and synthesis on ${esc(H.resources.part)} &middot; every number marked with its source</p>
          <h1 class="hw-title" id="hx-title">What the design does, <span>and what it costs.</span></h1>
          <p class="hw-lead">Results from Vivado: the xsim simulations and the synthesis reports. Hover a badge to see the file and line.
            Values measured on the board appear only in Part B, and only after a run on the real board.</p>
        </div>
        ${part("sim", "sim", "Simulation and Vivado reports", "Vivado xsim runs, synthesis reports, and the runs you make in simulation mode.")}
        ${sec("sum", 1, "Summary", "", cards(H, B))}
        ${sec("burst", 2, "Burst results", "With interleaving, a burst is spread over the 4 codewords; without it, a burst lands in one or two codewords.", chart(B))}
        ${sec("ver", 3, "Verification", "", verification(H))}
        ${sec("res", 4, "FPGA resources", "", resources(H) + reports(H))}
        ${sec("live", 5, "Live waveform", "Each run on the Demo page adds one step here and below the hologram.", `<div class="lw" id="hx-live"></div>`)}
        ${sec("wave", 6, "Vivado simulation evidence", "", evidence())}
        ${part("board", "board", "Measured on the board", "Values from the EDGE Artix&nbsp;7 itself, over the board link.")}
        ${sec("board", 7, "On the real board", "", `<div id="hx-board-body">${board()}</div>`)}
        <p class="hw-foot">Sources: data/hw_data.js (written by ${esc(H.made_by)}), data/burst_table.js, data/wave_data.js. Every badge names its file.</p>
      </section>`;
    },
    enter() {
      const b = $("#hx-tbl-b");
      if (b) b.addEventListener("click", () => { const t = $("#hx-tbl"), open = t.hidden; t.hidden = !open; b.setAttribute("aria-expanded", String(open)); b.textContent = open ? "Hide the table" : "Show as a table"; });
      mountLive();
      offs = [root.BELIVE ? root.BELIVE.on((why) => { if (why === "mode") refreshBoard(); else if (why === "run" || why === "clear") refreshRows(); }) : null,
              root.BEBOARD ? root.BEBOARD.on(() => refreshRows()) : null].filter(Boolean);
      const qs = new URLSearchParams((location.hash.split("?")[1]) || "");
      const d = $("#hx-ev");
      if (d) d.addEventListener("toggle", () => { if (d.open) openEvidence(null); });
      if (qs.get("sec") === "wave" || qs.has("case") || qs.has("zoom") || qs.has("open")) openEvidence(qs);
      if (qs.get("sec")) { const s = $("#hx-" + qs.get("sec")); if (s) setTimeout(() => root.scrollTo(0, s.getBoundingClientRect().top + scrollY - 100), 0); }
      return null;
    },
    leave() { ev = null; if (live) live.unmount(); live = null; offs.forEach(f => f()); offs = []; },
    resize() { if (ev && $("#wv")) ev.recentre(); if (live) live.redraw(); },
    // for the checks (the Vivado evidence viewer)
    wave: () => ev && ev.state(),
    openEvidence: () => openEvidence(new URLSearchParams()),
    liveViewer: () => live && live.viewer(),
    setCursor: (t) => ev.setCursor(t, true), zoomTo: (z) => ev.zoomTo(z), ZOOMS: [1, 2, 4, 8]
  };
  root.BEHWPAGE = page;
})(window);
