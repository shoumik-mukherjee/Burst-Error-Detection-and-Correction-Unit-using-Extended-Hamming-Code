// dashboard/js/demo.js -- the Demo page: data word + burst input (left), the hologram (right), the live waveform (below).
// Connect first: before that, Run is disabled ("Connect first") and the hologram shows the projector only. Connect board
// opens the browser's serial-port list (js/board.js, Web Serial) and pings the board. A good ping starts board mode
// (LIVE BOARD); anything else shows an error, no hologram and no answer, with a separate "Use simulation instead" button:
// there is never a silent fall-back to simulation. The mode and the run history live in js/live.js and are shared with
// the Hardware page. Changing the mode clears the result, the hologram answer and the history.
// Simulation: BEECC (js/ecc.js), the JavaScript copy of the RTL checked against Vivado xsim, computes the answer.
// Board: the board's reply (command 02) is the answer, and the model's answer is shown next to it with MATCH or MISMATCH.
// The hologram (js/holo.js, optional) replays the same result object; the written result is shown after the replay, on
// Skip, or at once when there is no hologram (no WebGL). Registers window.BEDEMO.
(function (root) {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const G = root.gsap;
  const reduce = root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const E = () => root.BEECC;
  const LABEL = { board: "measured on the board", plumbing: "plumbing test, not a board", vivado: "Vivado report", sim: "simulation", computed: "computed", design: "design" };
  const B = () => root.BEBOARD;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const tag = (kind, src) => `<span class="mtag ${kind}"${src ? ` title="${esc(src)}"` : ""}>${LABEL[kind]}</span>`;
  // the JS-vs-xsim check, read from data/hw_data.js (written by verify/make_hw_data.js from verify/js_check_result.txt)
  const CHECK = () => { const j = root.BE_HW && root.BE_HW.jsCheck; return j ? { cases: j.cases, mism: j.mismatches, src: `${j.src}: ${j.cases.toLocaleString("en-US")} cases, ${j.mismatches} mismatches against Vivado xsim` } : null; };
  const NOTE = () => { const c = CHECK(); return c ? `JS copy of the RTL: ${c.mism} mismatches vs Vivado xsim ${tag("sim", c.src)}` : "JS copy of the RTL: check against Vivado xsim not available yet"; };
  const RULE = "Verdict rules of tb/tb_burst.v: uncorrectable = 1 \u2192 DETECTED; otherwise data_out = data_in \u2192 CORRECTED (NO ERROR when neither flag is set); otherwise SILENT ERROR.";
  // the four examples (also the inputs of the part (f) waveform testbench): data 0xA3C5, burst starting at bit 12
  const EXAMPLES = [["No burst", 0, 0], ["4-bit burst", 4, 12], ["8-bit burst", 8, 12], ["12-bit burst", 12, 12]];

  let word = 0xA3C5, len = 4, start = 12, lastResult = null;
  let holo = null, pending = null;                                      // pending: the result being replayed
  let live = null, offLive = null, offBoard = null, formInstant = true;                     // the live waveform panel (js/live.js)
  let errRetry = null, boardBusy = false, longOn = false;
  const connected = () => root.BELIVE && root.BELIVE.mode() !== "none";
  const h4 = (v) => "0x" + (v & 0xFFFF).toString(16).toUpperCase().padStart(4, "0");
  const h8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
  const ones = (v) => { let n = 0; for (v >>>= 0; v; v >>>= 1) n += v & 1; return n; };

  // ---------------------------------------------------------------- page
  function render() {
    return `
    <section class="page demo" id="demo" aria-labelledby="d-title">
      <p class="sim-flag" id="d-flag" role="status" hidden><i></i><span id="d-flag-t">SIMULATION MODE &ndash; no board</span></p>
      <div class="d-top">
        <div class="d-left">
          <div class="draw-stage" id="draw-stage">
            <h1 class="d-title" id="d-title">Aim a burst at your data</h1>
            <div class="pad-wrap in-pad" id="in-pad">
              <div class="in-sec">
                <div class="in-head"><h2 class="in-h" id="w-h">data_in</h2>
                  <label class="hex-in"><span>hex</span><input id="w-hex" type="text" inputmode="text" maxlength="4" spellcheck="false" autocomplete="off" aria-label="data_in as four hex digits"></label></div>
                <div class="bitpad" id="w-bits" role="group" aria-labelledby="w-h"></div>
                <div class="nib-lab" aria-hidden="true"><span>ENC3</span><span>ENC2</span><span>ENC1</span><span>ENC0</span></div>
              </div>
              <div class="in-sec">
                <h2 class="in-h">Burst</h2>
                <label class="rng"><span>length</span><input id="b-len" type="range" min="0" max="32" step="1"><b id="b-len-v"></b></label>
                <label class="rng"><span>start bit</span><input id="b-start" type="range" min="0" max="31" step="1"><b id="b-start-v"></b></label>
                <p class="rng-note" id="b-note"></p>
              </div>
              <div class="in-sec">
                <div class="in-head"><h2 class="in-h">error_mask</h2><b class="mask-hex" id="m-hex"></b></div>
                <div class="maskrow live" id="m-row" aria-hidden="true"></div>
                <div class="mask-ends"><span>bit 31</span><span>bit 0</span></div>
              </div>
              <i class="fid f1"></i><i class="fid f2"></i><i class="fid f3"></i><i class="fid f4"></i>
            </div>
            <div class="ex-row" role="group" aria-label="Examples">
              ${EXAMPLES.map(([n], i) => `<button class="btn btn-ghost btn-xs" type="button" data-ex="${i}">${n}<span class="pulse"></span></button>`).join("")}
            </div>
            <div class="d-actions">
              <button class="btn btn-ghost" id="d-connect" type="button">Connect board<span class="pulse"></span></button>
              <button class="btn btn-ghost" id="d-clear" type="button">Reset<span class="pulse"></span></button>
              <button class="btn" id="d-ok" type="button" disabled>Connect first<span class="pulse"></span></button>
            </div>
            <p class="d-note" id="d-note" role="status"></p>
            <div class="d-err" id="d-err" role="alert" hidden>
              <p class="d-err-t" id="d-err-t"></p>
              <p class="d-err-d" id="d-err-d"></p>
              <div class="d-err-b"><button class="btn btn-ghost btn-xs" id="d-retry" type="button">Try again<span class="pulse"></span></button><button class="btn btn-ghost btn-xs" id="d-usesim" type="button">Use simulation instead<span class="pulse"></span></button></div>
            </div>
            <div class="d-long" id="d-long" hidden>
              <div class="d-long-b"><button class="btn btn-ghost btn-xs" id="d-long-go" type="button">Long test on the board<span class="pulse"></span></button><button class="btn btn-ghost btn-xs" id="d-long-stop" type="button" hidden>Stop<span class="pulse"></span></button><button class="btn btn-ghost btn-xs" id="d-long-save" type="button" hidden>Save log<span class="pulse"></span></button></div>
              <p class="d-long-s" id="d-long-s"></p>
              <div class="d-long-bar" aria-hidden="true"><i id="d-long-bar"></i></div>
            </div>
          </div>
          <div class="reveal" id="reveal" hidden></div>
        </div>
        <div class="d-right holo-wrap" id="d-holo-wrap">
          <div class="holo d-holo" id="d-holo" role="group" aria-label="Hologram of the board: a 3D model you can turn, and a slowed-down replay of the run, with the blocks inside the chip in signal order, not the silicon layout. The written result is shown beside it."></div>
          <div class="holo-foot">
            <p class="holo-sub">Slowed-down replay. The real logic has no clock.</p>
            <p class="holo-sub2">Inside the chip the blocks are drawn in signal order, not in their places on the silicon.</p>
            <span class="holo-btns"><button class="btn btn-ghost btn-xs" id="d-view" type="button" hidden title="Drag the board, or use the arrow keys, to turn it">Reset view<span class="pulse"></span></button><button class="btn btn-ghost btn-xs" id="d-skip" type="button" hidden>Skip<span class="pulse"></span></button><button class="btn btn-ghost btn-xs" id="d-replay" type="button" hidden>Replay<span class="pulse"></span></button></span>
          </div>
        </div>
      </div>
      <section class="d-wave" aria-labelledby="d-wave-h"><h2 class="d-wave-h" id="d-wave-h">Live waveform</h2><div class="lw" id="d-live"></div></section>
    </section>`;
  }

  function enter() {
    // test links (run=1, ht=, sim=1) connect in simulation mode first, as a click on Connect would, BEFORE the mode
    // listener exists (so only one hologram is made)
    if (/[?&](run|sim)=1|[?&]ht=/.test(location.hash) && root.BELIVE.mode() === "none") root.BELIVE.connect("sim");
    const bits = $("#w-bits");
    let h = "";
    for (let i = 15; i >= 0; i--) h += `<button type="button" class="wbit${i % 4 === 0 && i ? " gap" : ""}" data-i="${i}" aria-label="data_in bit ${i}"></button>`;
    bits.innerHTML = h;
    bits.addEventListener("click", (e) => { const b = e.target.closest(".wbit"); if (!b) return; word ^= 1 << Number(b.dataset.i); changed(); sync(); });
    const hx = $("#w-hex");
    hx.addEventListener("input", () => {
      const v = hx.value.trim();
      const ok = /^[0-9a-fA-F]{1,4}$/.test(v);
      hx.classList.toggle("bad", v !== "" && !ok);
      if (ok) { word = parseInt(v, 16); changed(); sync(true); }
    });
    hx.addEventListener("blur", () => { hx.classList.remove("bad"); sync(); });
    hx.addEventListener("keydown", (e) => { if (e.key === "Enter") { hx.blur(); run(); } });
    $("#b-len").addEventListener("input", (e) => { len = Number(e.target.value); changed(); sync(); });
    $("#b-start").addEventListener("input", (e) => { start = Number(e.target.value); changed(); sync(); });
    document.querySelectorAll("[data-ex]").forEach(b => b.addEventListener("click", () => {
      const [, L, s] = EXAMPLES[Number(b.dataset.ex)]; word = 0xA3C5; len = L; start = s; changed(); sync();
    }));
    $("#d-clear").addEventListener("click", () => { word = 0xA3C5; len = 4; start = 12; changed(); sync(); });
    $("#d-ok").addEventListener("click", () => run());
    $("#d-skip").addEventListener("click", () => { if (holo) holo.skip(); });
    $("#d-replay").addEventListener("click", () => { if (lastResult && !pending) replay(lastResult); });
    $("#d-view").addEventListener("click", () => { if (holo && holo.ok) holo.resetView(); });
    $("#d-connect").addEventListener("click", () => { if (root.BELIVE.mode() === "none") connectBoard(); else disconnect(); });
    $("#d-retry").addEventListener("click", () => { if (errRetry) errRetry(); });
    $("#d-usesim").addEventListener("click", () => { hideErr(); if (B()) B().close(); root.BELIVE.connect("sim"); });
    $("#d-long-go").addEventListener("click", () => longTest());
    $("#d-long-stop").addEventListener("click", () => B().stop());
    $("#d-long-save").addEventListener("click", () => saveLog());
    offLive = root.BELIVE.on((why) => { if (why === "mode") modeChanged(); });
    if (B()) offBoard = B().on((why) => { if (why === "unplugged" && root.BELIVE.mode() === "board") {
      root.BELIVE.connect("none"); showErr("The board link was lost", "The serial port closed: the USB cable was unplugged or the board was switched off.", connectBoard); } });
    live = root.BELIVE.mount($("#d-live"), { p: "dv" });
    const m = location.hash.match(/[?&]ex=(\d)/);                        // deep link for testing: #/demo?ex=2&run=1
    if (m && EXAMPLES[Number(m[1])]) { const [, L, s] = EXAMPLES[Number(m[1])]; word = 0xA3C5; len = L; start = s; }
    sync();
    // screenshots only: #/demo?ex=1&ht=4.2 holds the replay at 4.2 s (the page says so). Test links (run=1, ht=, sim=1)
    // connect in simulation mode first, as a click on Connect would.
    const ht = location.hash.match(/[?&]ht=([\d.]+)/), hold = ht ? Number(ht[1]) : null;
    startHolo(hold);
    modeUI();
    // the held result is the page's result too (BEDEMO.last()), so checks read the same object the hologram shows; it is
    // not added to the run history, because it is a held picture, not a run
    if (hold !== null && holo && holo.ok) setTimeout(() => { const res = makeResult(); lastResult = res; root.BELAST = res; holo.play(res); note(`Screenshot mode: the replay is held at ${hold} s. Remove ht= from the address to use the page.`); }, 50);
    else if (/[?&]run=1/.test(location.hash)) setTimeout(() => run(true), 50);
    return null;
  }
  function leave() {
    pending = null;
    if (offBoard) offBoard(); offBoard = null;
    if (offLive) offLive(); offLive = null;
    if (live) live.unmount(); live = null;
    removeEventListener("resize", fitHolo);
    if (holo) { try { holo.destroy(); } catch (e) {} }
    holo = null;
  }

  // ---------------------------------------------------------------- hologram (optional: the page works without it)
  function startHolo(hold) {
    const box = $("#d-holo"), wrap = $("#d-holo-wrap"), vb = $("#d-view");
    if (vb) vb.hidden = true;                                           // Reset view: only while the board is there to turn
    if (!box || !root.BEHOLO || typeof root.BEHOLO.create !== "function") { if (wrap) wrap.hidden = true; return; }
    try { holo = root.BEHOLO.create(box, { reduce, freezeT: hold, freezeAngle: hold !== null ? -0.35 : null }); }
    catch (e) { holo = null; box.innerHTML = `<div class="holo-msg err" data-on="1"><b>The hologram could not start.</b><br>${esc(e.message)}. The written result is shown as usual.</div>`; }
    if (!holo || !holo.ok) { wrap.classList.add("nogl"); return; }
    holo.on("done", (r) => { if (pending && r === pending) { const res = pending; pending = null; replayButtons(false); reveal(res, false, true); } });
    holo.on("state", (s) => { if (vb) vb.hidden = s === "off"; });
    if (connected()) holo.form({ instant: hold !== null || formInstant });
    formInstant = true;
    fitHolo();
    addEventListener("resize", fitHolo);
  }
  // size the hologram: as tall as the input column minus its note line below (at least 380 px), but never so tall that
  // the note or the top of the live waveform leaves the window (measured from the page top, so it does not depend on the
  // scroll). Nothing sits above the hologram: it starts level with the page title.
  function fitHolo() {
    const wrap = $("#d-holo-wrap"), box = $("#d-holo"), left = $(".d-left"), foot = $(".holo-foot");
    if (!wrap || !box || wrap.classList.contains("nogl")) return;
    if (innerWidth <= 760) { box.style.height = ""; return; }
    const top = box.getBoundingClientRect().top + scrollY, below = foot ? foot.getBoundingClientRect().height + 8 : 0;
    const room = innerHeight - top - below - 64;                       // 64 px: the waveform heading stays visible
    const want = left ? left.getBoundingClientRect().height - below : room;
    box.style.height = Math.round(Math.max(380, Math.min(room, want, 820))) + "px";
  }
  function replayButtons(on) {
    const ok = $("#d-ok"), sk = $("#d-skip"), rp = $("#d-replay");
    if (ok) ok.disabled = on || !connected() || boardBusy || longOn;
    if (sk) sk.hidden = !on;
    if (rp) rp.hidden = on || !lastResult || !holo || !holo.ok;
  }
  // the controls and the strip follow the mode: none (Connect first), sim (SIMULATION MODE), board (LIVE BOARD)
  function modeUI() {
    const m = root.BELIVE.mode(), f = $("#d-flag"), c = $("#d-connect"), ok = $("#d-ok");
    if (!f) return;
    f.hidden = m === "none"; f.classList.toggle("board", m === "board");
    const plumb = m === "board" && B() && B().kind() === "plumbing";
    f.classList.toggle("plumbing", plumb);
    $("#d-flag-t").innerHTML = m !== "board" ? "SIMULATION MODE &ndash; no board"
      : plumb ? "PLUMBING TEST &ndash; replayed Vivado xsim bytes, not a board" : "LIVE BOARD &ndash; EDGE Artix&nbsp;7";
    c.firstChild.nodeValue = m === "none" ? "Connect board" : "Disconnect";
    ok.firstChild.nodeValue = m === "none" ? "Connect first" : "Run it";
    replayButtons(!!pending);
    const lg = $("#d-long"); if (lg) { lg.hidden = m !== "board"; longUI(); }
    if (m !== "none") hideErr();
    note(m === "none" ? "Connect board opens the browser's list of serial ports (Chrome or Edge) and pings the board." : NOTE0());
  }
  // a new mode: nothing from the old one may stay on the page (result, hologram answer, history)
  function modeChanged() {
    pending = null; lastResult = null; root.BELAST = null;
    const rv = $("#reveal"), stage = $("#draw-stage");
    if (rv) { rv.hidden = true; rv.innerHTML = ""; } if (stage) stage.hidden = false;
    if (holo) { try { holo.destroy(); } catch (e) {} holo = null; }
    const box = $("#d-holo"); if (box) box.innerHTML = "";
    formInstant = reduce;                                              // a fresh Connect: the board forms by itself
    startHolo(null);
    modeUI();
  }
  const note = (s) => { const n = $("#d-note"); if (n) n.innerHTML = s; };
  const NOTE0 = () => {
    if (root.BELIVE.mode() !== "board" || !B()) return `${NOTE()}`;
    const P = B().state().ping;
    return P ? `Board link open: ping <code>${P.tx}</code> answered <code>${P.rx}</code> in ${P.ms} ms ${tag(B().source().tag, "reply read from the serial port by js/board.js")}` : "Board mode, but no board link is open: press Disconnect, then Connect board.";
  };

  // ---------------------------------------------------------------- the board link (js/board.js)
  function showErr(title, detail, retry) {
    const e = $("#d-err"); if (!e) return;
    $("#d-err-t").textContent = title; $("#d-err-d").innerHTML = detail;
    errRetry = retry || null; $("#d-retry").hidden = !retry;
    e.hidden = false;
  }
  function hideErr() { const e = $("#d-err"); if (e) e.hidden = true; errRetry = null; }
  const TITLE = { nosupport: "Use Chrome or Edge", noport: "No serial port chosen", picker: "The serial-port picker did not open", open: "The serial port could not be opened", ping: "The board did not answer the ping" };
  async function connectBoard() {
    hideErr();
    if (!B()) { showErr("No board link", "js/board.js is not loaded."); return; }
    const c = $("#d-connect");
    c.disabled = true; note("Choose the board's serial port in the browser's list.");
    let res;
    try { res = await B().connect(); } catch (e) { res = { ok: false, step: "open", msg: esc(e.message) }; }
    c.disabled = false;
    if (res.ok) { root.BELIVE.connect("board"); return; }
    const P = res.ping;
    showErr(TITLE[res.step] || "No board link", esc(res.msg) + (P ? `<br>Sent <code>${P.tx}</code>, received <code>${P.rx || "nothing"}</code>.` : "") +
      "<br>No hologram and no answer are shown. Simulation starts only if you choose it.", res.step === "nosupport" ? null : connectBoard);
    note("No board link.");
  }
  async function disconnect() {
    if (longOn) B().stop();
    if (B()) await B().close();
    root.BELIVE.connect("none");
  }
  // the long test: progress, counts, Save log
  function longUI(T) {
    T = T || (B() && B().state().long);
    const s = $("#d-long-s"), bar = $("#d-long-bar"); if (!s) return;
    const n = root.BE_SEQ ? root.BE_SEQ.cases.length / 3 : 0;
    $("#d-long-go").disabled = longOn || boardBusy || !!pending || !n; $("#d-long-stop").hidden = !longOn; $("#d-long-save").hidden = longOn || !T;
    if (!T) { s.innerHTML = n ? `${n.toLocaleString("en-US")} cases of tb/tb_burst.v sent to the board one by one; each reply is compared with js/ecc.js.` : "data/burst_seq.js is not loaded: the long test is not available."; bar.style.width = "0"; return; }
    bar.style.width = (100 * T.done / T.total).toFixed(1) + "%";
    s.innerHTML = `${T.done.toLocaleString("en-US")} of ${T.total.toLocaleString("en-US")} cases${longOn ? "" : T.stopped ? " (stopped)" : ""}: ` +
      `<b class="${T.mismatches ? "al" : "ok"}">${T.mismatches} mismatch${T.mismatches === 1 ? "" : "es"}</b>, <b class="${T.linkErrors ? "al" : "ok"}">${T.linkErrors} link error${T.linkErrors === 1 ? "" : "s"}</b> ` +
      tag(T.kind, "board replies compared with js/ecc.js by js/board.js") + (T.first.length && !longOn ? `<br><code>${esc(T.first[0])}</code>` : "");
  }
  async function longTest() {
    if (longOn || !B() || !B().connected()) { if (!B() || !B().connected()) note("No board link is open."); return; }
    longOn = true; $("#d-ok").disabled = true; longUI();
    try { await B().longTest((T) => longUI(T)); } catch (e) { note(esc(e.message)); }
    longOn = false; replayButtons(!!pending); longUI();
  }
  function saveLog() {
    const txt = B().longLog(); if (!txt) return;
    const T = B().state().long, a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain" }));
    a.download = `${T.kind === "board" ? "board" : "plumbing_test"}_long_test_${T.started.replace(/[:.]/g, "-")}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // any change of the input: a running replay stops (its answer would no longer match the input), an old final frame clears
  function changed() {
    if (pending) { pending = null; replayButtons(false); note("The input changed, so the replay stopped. Press <b>Run it</b> to see this burst."); }
    if (holo && holo.ok) holo.stop();
  }

  // keep every control and the live mask in step with the state; start is limited to 0..32-length
  function sync(fromHex) {
    word &= 0xFFFF;
    len = Math.max(0, Math.min(32, len));
    const mx = E().maxStart(len);
    start = len === 0 ? 0 : Math.max(0, Math.min(mx, start));
    document.querySelectorAll(".wbit").forEach(b => {
      const v = (word >> Number(b.dataset.i)) & 1;
      b.textContent = v; b.classList.toggle("on", !!v); b.setAttribute("aria-pressed", v ? "true" : "false");
    });
    const hx = $("#w-hex");
    if (hx && !fromHex) hx.value = (word).toString(16).toUpperCase().padStart(4, "0");
    $("#w-h").textContent = "data_in";
    const L = $("#b-len"), S = $("#b-start");
    L.value = len; S.max = String(len === 0 ? 0 : mx); S.value = start; S.disabled = len === 0;
    $("#b-len-v").textContent = len + (len === 1 ? " bit" : " bits");
    $("#b-start-v").textContent = len === 0 ? "\u2013" : "bit " + start;
    $("#b-note").textContent = len === 0 ? "Length 0: no bit is flipped."
      : `Flips frame bits ${start + len - 1} down to ${start}. Start goes up to ${mx}.`;
    const mask = E().burstMask(len, start);
    let cells = "";
    for (let i = 31; i >= 0; i--) cells += `<i class="${(mask >>> i) & 1 ? "hit" : ""}${i % 4 === 0 && i ? " gap" : ""}">${(mask >>> i) & 1}</i>`;
    $("#m-row").innerHTML = cells;
    $("#m-hex").textContent = h8(mask);
  }

  // ---------------------------------------------------------------- run: compute in this page (simulation), reveal
  // the true cause of each wrong output bit of decoder k, bit d3..d0 (null when the bit is right). Data bit b comes from codeword
  // position DPOS[b] (rtl/hamming_dec.v:38-41), which is frame bit 4*pos + k (rtl/deinterleaver.v)
  const DPOS = [3, 5, 6, 7];
  function causes(data_in, r, k) {
    const d = r.dec[k], want = (data_in >>> (4 * k)) & 15;
    return [3, 2, 1, 0].map(b => {
      if (((d.data ^ want) >> b & 1) === 0) return null;
      const pos = DPOS[b], hit = (r.cw[k] ^ r.rcw[k]) >> pos & 1;
      return hit ? `d${b} hit by the burst (frame bit ${4 * pos + k})` : `d${b} flipped by the decoder`;
    });
  }
  // simulation: js/ecc.js computes the result. Board mode: js/board.js fills r from the board's reply (see run()).
  function makeResult() {
    const mask = E().burstMask(len, start);
    const r = E().top(word, mask);
    return { src: "sim", data_in: word, len, start, mask, r, verdict: E().verdict(word, r) };
  }
  function run(instant) {
    if (pending || !connected() || boardBusy || longOn) return;        // a replay or a board exchange is running, or not connected
    if (root.BELIVE.mode() === "board") { runBoard(instant); return; }
    const res = makeResult();
    show(res, instant);
  }
  // board mode: the run goes to the board (command 02); a failed exchange is shown as an error, never as a result
  async function runBoard(instant) {
    if (!B() || !B().connected()) { showErr("No board link is open", "Press Disconnect, then Connect board.", null); return; }
    hideErr(); boardBusy = true; replayButtons(false); longUI(); note("Sending the run to the board.");
    let res;
    try { res = await B().run(word, E().burstMask(len, start), len, start); }
    catch (e) { res = { failed: true, err: e.message, tx: "", rx: "" }; }
    boardBusy = false; replayButtons(false); longUI();
    if (root.BELIVE.mode() !== "board") return;
    if (res.failed) {
      showErr("The board did not answer this run correctly", `${esc(res.err)}.<br>Sent <code>${res.tx}</code>, received <code>${res.rx || "nothing"}</code>. Nothing is shown as a result.`, () => run());
      note("No result: the reply was missing or wrong.");
      return;
    }
    show(res, instant);
  }
  function show(res, instant) {
    lastResult = res; root.BELAST = res;
    if (!holo || !holo.ok) { reveal(res, instant === true); return; }
    if (instant === true) { holo.stop(); holo.play(res, { jump: true }); reveal(res, true); return; }
    holo.stop();
    if (!holo.play(res)) { reveal(res, false); return; }               // the hologram refused: the written result at once
    pending = res; replayButtons(true);
    note("Replaying in the hologram. <b>Skip</b> (or Esc) shows the result now.");
  }
  // Replay: the same result again (it is already in the history, so it is not added twice)
  function replay(res) {
    if (!holo || !holo.ok || pending) return;
    holo.stop();
    if (!holo.play(res)) return;
    res.replay = true; pending = res; replayButtons(true);
    note("Replaying the last run. <b>Skip</b> (or Esc) shows the result now.");
  }

  const VCLS = { "NO ERROR": "ok", "CORRECTED": "ok", "DETECTED": "det", "SILENT ERROR": "bad" };
  const SRCLONG = (res) => res.kind === "plumbing" ? "PLUMBING TEST: replayed Vivado xsim reply bytes from a test stub, not a board." : "Measured on the board: the EDGE Artix 7 over UART.";
  // board mode: the model's answer next to the board's, and MATCH or MISMATCH (a mismatch is never hidden)
  function expectedHTML(res) {
    const x = res.expected;
    return `<div class="rv-block rv-exp" aria-label="Expected from the model">
      <div class="io-row"><span>expected</span><b>${h4(x.data_out)}</b><em>corrected = ${x.corrected}, uncorrectable = ${x.uncorrectable}, ${res.expVerdict} ${tag("computed", "expected from the model: js/ecc.js on the same data_in and error_mask (checked against Vivado xsim)")}</em></div>
      <div class="io-row"><span>compare</span><b class="cmp ${res.match ? "match" : "mismatch"}" id="rv-cmp">${res.match ? "MATCH" : "MISMATCH"}</b><em>${res.match ? "every board value equals the model (data_out, flags, cw, frames, rcw, single_err, double_err; copy agrees)" : esc(res.diffs.join("; "))}</em></div>
    </div>`;
  }
  const VLINE = {
    "NO ERROR": "No bit was flipped, no flag is set, and data_out equals data_in.",
    "CORRECTED": "The burst was spread over the codewords and each hit decoder treated it as one error: data_out equals data_in.",
    "DETECTED": "A decoder saw an even number of errors and raised uncorrectable: always flagged, so never silent. The data itself can be wrong.",
    "SILENT ERROR": "data_out is wrong and the uncorrectable flag is not set. The design missed this burst."
  };
  // 16 bits of data_out, the wrong ones marked
  function bitsHTML(v, ref, n) {
    let s = "";
    for (let i = n - 1; i >= 0; i--) {
      const b = (v >>> i) & 1, bad = ref != null && b !== ((ref >>> i) & 1);
      s += `<i class="${b ? "on" : ""}${bad ? " bad" : ""}${i % 4 === 0 && i ? " gap" : ""}">${b}</i>`;
    }
    return `<span class="obits">${s}</span>`;
  }
  function revealHTML(res) {
    const r = res.r, v = res.verdict, wrong = ones((r.data_out ^ res.data_in) & 0xFFFF);
    const flag = (n, b) => `<span class="flag ${b ? "up" : ""}">${n} = ${b}</span>`;
    return `
      <div class="rv-grid">
        <div class="rv-answer">
          <p class="rv-kicker">${res.src === "board" ? (res.kind === "plumbing" ? "The plumbing test gives" : "The board gives") : "The simulation gives"}</p>
          <div class="rv-glyph" id="rv-glyph"><span class="rv-verdict ${VCLS[v]}">${v}</span></div>
          <p class="rv-name" id="rv-name">data_out = ${h4(r.data_out)}${v === "DETECTED" ? `<span class="rv-warn">Error detected. Do not use this data.</span>` : ""}</p>
          <p class="rv-agree ${v === "SILENT ERROR" ? "warn" : ""}">${VLINE[v]}${wrong ? ` ${wrong} of 16 bits differ from data_in.` : ""}</p>
          ${res.src === "board" ? `<p class="rv-src"><span class="dot board"></span><span>${esc(SRCLONG(res))} ${tag(res.kind, `reply ${res.rx} to frame ${res.tx}, ${res.ms} ms`)}</span></p>`
            : `<p class="rv-src"><span class="dot sim"></span><span>Simulation, no board. ${NOTE()}</span></p>`}
        </div>
        <div class="rv-side">
          <div class="rv-block" aria-label="Exactly what the design outputs">
            <div class="io-row"><span>data_in</span><b>${h4(res.data_in)}</b>${bitsHTML(res.data_in, null, 16)}</div>
            <div class="io-row"><span>error_mask</span><b>${h8(res.mask)}</b><em>${res.len === 0 ? "no burst" : `${res.len}-bit burst, bits ${res.start + res.len - 1}..${res.start}`}</em></div>
            <div class="io-row"><span>data_out</span><b class="${wrong ? "al" : ""}">${h4(r.data_out)}</b>${bitsHTML(r.data_out, res.data_in, 16)}</div>
            <div class="io-row"><span>flags</span>${flag("corrected", r.corrected)}${flag("uncorrectable", r.uncorrectable)}</div>
          </div>
          ${res.src === "board" ? expectedHTML(res) : ""}
        </div>
        <div class="rv-details" id="rv-details" hidden>
          <p class="rv-rule">${esc(RULE)}</p>
          ${res.src === "board" ? `<p class="rv-rule">Values inside (cw, frame_tx, frame_rx, rcw, single_err, double_err) come from command 02: the wrapper wires a structural copy of the rtl/ blocks and checks it against burst_ecc_top's own output (flags bit 2 = ${res.copyDiffers}: ${res.copyDiffers ? "they DISAGREE" : "they agree"}). syn and par_err are computed from board values (the returned rcw).</p>` : ""}
          <h2 class="rv-h">Inside: where the burst landed after the deinterleaver</h2>
          ${r.dec.map((d, k) => {
            const hit = ones(r.cw[k] ^ r.rcw[k]), ok = d.data === ((res.data_in >>> (4 * k)) & 15);
            return `<div class="cw-row"><span>DEC${k}</span><i class="hits">${"<em class=\"x\"></em>".repeat(hit)}${"<em></em>".repeat(8 - hit)}</i>
              <span class="cw-n">${hit} bit${hit === 1 ? "" : "s"} hit</span>
              <span class="cw-flags">${flag("single_err", d.single_err)}${flag("double_err", d.double_err)}</span>
              <span class="cw-ok ${ok ? "" : "al"}">${ok ? "nibble right" : "nibble wrong: " + causes(res.data_in, r, k).filter(Boolean).join(", ")}</span></div>`; }).join("")}
        </div>
      </div>
      <div class="rv-actions">
        <button class="btn" id="rv-again" type="button">Try another burst<span class="pulse"></span></button>
        <button class="btn btn-ghost rv-more" id="rv-more" type="button" aria-expanded="false" aria-controls="rv-details">Show details<span class="pulse"></span></button>
        <button class="btn btn-ghost" id="rv-hw" type="button">All results<span class="pulse"></span></button>
      </div>`;
  }

  function reveal(res, instant, afterReplay) {
    const stage = $("#draw-stage"), rv = $("#reveal");
    if (!stage || !rv) return;
    note(NOTE0());
    if (!res.replay && !res.logged && root.BELIVE.mode() === res.src) { res.logged = true; root.BELIVE.add(res); }
    res.replay = false;
    replayButtons(false);
    rv.innerHTML = revealHTML(res);
    const wire = () => {
      $("#rv-again").addEventListener("click", () => {
        rv.hidden = true; stage.hidden = false;
        if (G && !reduce) G.from(stage.children, { y: 24, autoAlpha: 0, duration: .5, stagger: .08, ease: "power3.out" });
      });
      $("#rv-hw").addEventListener("click", () => setTimeout(() => root.BEAPP.go("hardware"), 260));
      $("#rv-more").addEventListener("click", (e) => {
        const box = $("#rv-details"), open = box.hidden;
        box.hidden = !open; e.currentTarget.setAttribute("aria-expanded", String(open));
        e.currentTarget.firstChild.nodeValue = open ? "Hide details" : "Show details";
        if (open && G && !reduce) G.from(box.querySelectorAll(".cw-row"), { y: 12, autoAlpha: 0, duration: .35, stagger: .05 });
      });
    };
    if (!G || reduce || instant) { stage.hidden = true; rv.hidden = false; wire(); return; }
    // the stage lifts away, then the verdict lands and the details slide in (the reference's reveal timeline)
    G.timeline({ defaults: { ease: "power3.out" } })
      .to(stage, { autoAlpha: 0, y: -16, duration: .3, ease: "power2.in" })
      .add(() => { stage.hidden = true; G.set(stage, { autoAlpha: 1, y: 0 }); rv.hidden = false; wire(); })
      .from("#rv-glyph", { scale: .3, autoAlpha: 0, duration: .8, ease: "back.out(1.6)" })
      .from(rv.querySelectorAll(".rv-answer > :not(#rv-glyph)"), { y: 20, autoAlpha: 0, duration: .5, stagger: .08 }, "-=.5")
      // (.rv-more sits in the .rv-actions row: it rises with that row, never slides sideways over "All results")
      .from(rv.querySelectorAll(".rv-block, .rv-rule"), { x: 40, autoAlpha: 0, duration: .6, stagger: .12 }, "-=.6")
      .from(".rv-actions", { y: 20, autoAlpha: 0, duration: .5 }, "-=.4");
  }

  function key(e) {
    if (pending) return;                                               // Esc during the replay is handled by the hologram
    if (!$("#reveal") || !$("#reveal").hidden) return;
    if (e.target.closest && e.target.closest("button, a")) return;   // Enter on a button presses that button
    if (e.key === "Enter") run();
  }

  // input(): what is set on the Demo page right now (also before Run), for the Pipeline page's "Use my Demo input"
  root.BEDEMO = { render, enter, leave, key, last: () => lastResult, boardBusy: () => boardBusy || longOn, input: () => ({ word, len, start }), causes, EXAMPLES, holo: () => holo, replaying: () => !!pending, liveViewer: () => live && live.viewer() };
})(window);
