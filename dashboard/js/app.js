// dashboard/js/app.js -- page shell: hash router, page transitions, shared button feel, and the Welcome page.
// Classic script (no modules) so the dashboard also runs straight from the file system.
// Every number on screen carries an evidence badge (measured on the board | Vivado report | simulation | computed | design)
// whose tooltip names the source file.
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const main = $("#main");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const G = window.gsap;
  const APP = "Burst ECC Demo";

  // ---------------------------------------------------------------- evidence badges (same classes as the other pages)
  const LABEL = { board: "measured on the board", vivado: "Vivado report", sim: "simulation", computed: "computed", design: "design" };
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const tag = (kind, src) => `<span class="mtag ${kind}"${src ? ` title="${esc(src)}"` : ""}>${LABEL[kind]}</span>`;
  const SRC = { burst: "dashboard/verify/xsim_tb_burst.txt (copy of sim_work/xsim.log, only the folder path shortened: verify/path_note.txt; testbench tb/tb_burst.v, Vivado 2026.1 xsim)" };
  // the Welcome summary, read from data/burst_table.js (xsim, with interleaving): every trial corrected / every trial
  // detected / every trial silent
  function burstSummary() {
    const T = window.BE_BURST; if (!T) return null;
    const rng = (f) => { const L = T.rows.filter(f).map(r => r.len); return L.length ? [Math.min(...L), Math.max(...L)] : null; };
    const span = (a) => a[0] === a[1] ? `${a[0]}` : `${a[0]}&ndash;${a[1]}`;
    const c = rng(r => r.il.corr === r.trials), d = rng(r => r.il.det === r.trials), w = T.rows.find(r => r.il.wrong === r.trials);
    return c && d && w ? { c: span(c), d: span(d), wLen: w.len, wN: w.il.wrong } : null;
  }

  // ---------------------------------------------------------------- pages
  const pages = {};

  pages.welcome = {
    render() {
      return `
      <section class="page welcome" aria-labelledby="w-title">
        <div class="fabric" id="fabric" aria-hidden="true"></div>
        <div class="welcome-copy">
          <h1 class="title" id="w-title">
            <span class="line"><span>A burst hits.</span></span>
            <span class="line"><span>Your bits survive.</span></span>
          </h1>
          ${(B => B ? `<p class="subtitle" id="w-sub">Bursts of ${B.c} bits corrected. ${B.d} bits detected.
            <span class="sub-note">${B.wLen} bits or more is not safe: all ${B.wN} bursts of ${B.wLen} bits gave wrong data with no flag ${tag("sim", SRC.burst)}</span></p>`
            : `<p class="subtitle" id="w-sub">Burst results not available yet.</p>`)(burstSummary())}
          <div class="welcome-actions" id="w-actions">
            <button class="btn" id="w-begin" type="button">Begin the demo<span class="pulse"></span></button>
            <p class="welcome-note">Set a 16&#8209;bit word, aim a burst at it, and see if the code catches it.</p>
          </div>
          <nav class="w-feats" id="w-feats" aria-label="Main features">
            <a class="w-feat" href="#/demo"><b>Hologram</b><span>Watch one run cross the board</span></a>
            <a class="w-feat" href="#/hardware?sec=live"><b>Live waveform</b><span>Every run you inject, as waves</span></a>
            <a class="w-feat" href="#/pipeline"><b>Pipeline</b><span>Follow each bit, block by block</span></a>
            <a class="w-feat" href="#/how"><b>Schematic</b><span>The RTL, checked against Vivado</span></a>
          </nav>
        </div>
      </section>`;
    },
    enter(first) {
      buildFabric();
      $("#w-begin").addEventListener("click", () => setTimeout(() => go("demo"), 260));
      const seen = sessionStorage.getItem("be_intro") === "1";
      if (!G || reduce || seen || !first) { settleFabric(); return null; }
      sessionStorage.setItem("be_intro", "1");
      return introTimeline();
    }
  };

  pages.demo     = window.BEDEMO;
  pages.hardware = window.BEHWPAGE;
  pages.how      = window.BEHOW;
  pages.pipeline = window.BEPIPE;

  // ---------------------------------------------------------------- welcome: the fabric takes a burst and recovers
  // Tiles light up in a wave and settle into a pattern of data bits (lit = 1). Then a burst hits one row: a run of
  // neighbouring tiles flips (red), and one by one they flip back (gold flash): the burst was corrected.
  // Decorative only: no real data. The burst is 4 tiles long, the longest burst the design always corrects.
  let keep = [], burst = [];
  function buildFabric() {
    const f = $("#fabric");
    if (!f) return;
    const w = f.clientWidth || innerWidth, h = f.clientHeight || innerHeight;
    const size = innerWidth < 760 ? 34 : 52;
    const cols = Math.max(8, Math.floor(w / size) & ~3), rows = Math.max(6, Math.ceil(h / size));
    f.style.setProperty("--cols", cols);
    keep = [];
    for (let i = 0; i < rows * cols; i++) keep.push(Math.random() < 0.42);
    // the burst: 4 neighbouring tiles in a row near the middle, on the visible (right) side of the fabric
    const r = Math.floor(rows * 0.45), c0 = Math.floor(cols * 0.62) + Math.floor(Math.random() * Math.max(1, Math.floor(cols * 0.3) - 4));
    burst = [0, 1, 2, 3].map(k => r * cols + Math.min(cols - 4, c0) + k);
    let html = "";
    for (let i = 0; i < rows * cols; i++) html += '<i class="tile"></i>';
    f.innerHTML = html;
    f.dataset.cols = cols; f.dataset.rows = rows;
  }
  function settleFabric() {
    document.querySelectorAll("#fabric .tile").forEach((t, i) => t.classList.toggle("on", keep[i]));
  }
  function introTimeline() {
    const f = $("#fabric");
    const tiles = f.querySelectorAll(".tile");
    const hit = burst.map(i => tiles[i]).filter(Boolean);
    const grid = [Number(f.dataset.rows), Number(f.dataset.cols)];
    const tl = G.timeline({ defaults: { ease: "power3.out" } });
    G.set(".title .line > span", { yPercent: 110 });
    G.set(["#w-sub", "#w-actions", "#w-feats", "#bar"], { autoAlpha: 0, y: 16 });
    G.set(tiles, { autoAlpha: 0 });
    tl.to(tiles, { autoAlpha: 1, duration: .5, stagger: { grid, from: [grid[0] - 1, 0], amount: .9 } })
      .to(tiles, {
          backgroundColor: "rgba(214,171,71,.55)", borderColor: "rgba(241,207,114,.9)", duration: .18,
          stagger: { grid, from: [grid[0] - 1, 0], amount: 1.1 },
          onComplete: settleFabric
        }, .35)
      .to(tiles, {
          backgroundColor: (i) => keep[i] ? "rgba(214,171,71,.10)" : "rgba(0,0,0,0)",
          borderColor: (i) => keep[i] ? "rgba(214,171,71,.30)" : "rgba(166,189,180,.14)",
          duration: .5, stagger: { grid, from: [grid[0] - 1, 0], amount: 1.1 },
          clearProps: "backgroundColor,borderColor"
        }, .6)
      .to(".title .line > span", { yPercent: 0, duration: 1.1, stagger: .14, ease: "expo.out" }, 1.25)
      .to("#w-sub", { autoAlpha: 1, y: 0, duration: .8 }, 1.95)
      .to(["#w-actions", "#w-feats", "#bar"], { autoAlpha: 1, y: 0, duration: .8, stagger: .1 }, 2.25)
      // the burst: a run of neighbouring bits flips together ...
      .to(hit, { backgroundColor: "rgba(242,147,127,.7)", borderColor: "rgba(242,147,127,1)", boxShadow: "0 0 18px rgba(242,147,127,.6)",
                 duration: .12, stagger: .05, ease: "power1.out" }, 3.0)
      // ... and each bit is put back
      .to(hit, { backgroundColor: "rgba(241,207,114,.75)", borderColor: "rgba(241,207,114,1)", boxShadow: "0 0 16px rgba(241,207,114,.55)",
                 duration: .18, stagger: .22 }, 3.75)
      .to(hit, { backgroundColor: (k) => keep[burst[k]] ? "rgba(214,171,71,.10)" : "rgba(0,0,0,0)",
                 borderColor: (k) => keep[burst[k]] ? "rgba(214,171,71,.30)" : "rgba(166,189,180,.14)", boxShadow: "0 0 0 rgba(0,0,0,0)",
                 duration: .6, stagger: .22, clearProps: "backgroundColor,borderColor,boxShadow" }, 3.95);
    return tl;
  }

  // ---------------------------------------------------------------- router + transitions
  let current = null, busy = false, firstLoad = true;
  function route() {
    const name = (location.hash.replace(/^#\/?/, "") || "welcome").split("?")[0];
    return pages[name] ? name : "welcome";
  }
  function go(name) { if (location.hash !== "#/" + name) location.hash = "#/" + name; }

  function markTab(name) {
    const tabs = document.querySelectorAll(".tabs a");
    let active = null;
    tabs.forEach(a => {
      const on = a.dataset.page === name;
      if (on) { a.setAttribute("aria-current", "page"); active = a; } else a.removeAttribute("aria-current");
    });
    const ink = $(".tab-ink");
    if (active) {
      ink.style.left = active.offsetLeft + 10 + "px"; ink.style.width = active.offsetWidth - 20 + "px";
      ink.style.top = active.offsetTop + active.offsetHeight - 3 + "px"; ink.style.bottom = "auto";
    }
    barHeight();
  }
  // the bar can wrap to two rows on a phone: pages read its real height from --bar-h
  function barHeight() {
    const b = $("#bar");
    if (b) document.documentElement.style.setProperty("--bar-h", Math.ceil(b.getBoundingClientRect().height) + "px");
  }
  barHeight();

  function show(name) {
    if (busy || name === current) return;
    busy = true;
    const page = pages[name];
    const prev = current && pages[current];
    const swap = () => {
      if (prev && prev.leave) prev.leave();
      main.innerHTML = page.render();
      document.title = (name === "welcome" ? APP : name[0].toUpperCase() + name.slice(1) + " · " + APP);
      markTab(name);
      const tl = page.enter(firstLoad);
      if (!tl && G && !reduce && !firstLoad) {
        G.from(main.querySelector(".page").children, { y: 28, autoAlpha: 0, duration: .7, stagger: .08, ease: "power3.out" });
      }
      if (!firstLoad) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      current = name; firstLoad = false; busy = false;
    };
    if (!G || reduce || current === null) { swap(); return; }
    // outgoing: lift and fade while a gold scan line crosses the screen; incoming rises after it
    G.timeline()
      .to(main.querySelector(".page"), { y: -18, autoAlpha: 0, duration: .32, ease: "power2.in" })
      .fromTo("#sweep", { x: -10, autoAlpha: 1 }, { x: innerWidth + 10, duration: .55, ease: "power2.inOut" }, 0)
      .set("#sweep", { autoAlpha: 0 })
      .add(swap, .34);
  }

  // every button gets the same "signal through the pins" response
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".btn");
    if (!b || !G || reduce) return;
    const p = b.querySelector(".pulse");
    if (p) G.fromTo(p, { left: "-40%" }, { left: "140%", duration: .45, ease: "power2.out", onComplete: () => G.set(p, { left: "-40%" }) });
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, [contenteditable]")) return;
    const p = pages[current]; if (p && p.key) p.key(e);
  });
  window.addEventListener("hashchange", () => show(route()));
  window.addEventListener("resize", () => {
    markTab(current);
    const p = pages[current]; if (p && p.resize) p.resize();
    if (current === "welcome") { buildFabric(); settleFabric(); }
  });
  document.fonts && document.fonts.ready.then(() => markTab(current));
  show(route());
  window.BEAPP = { go };
})();
