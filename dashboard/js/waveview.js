// dashboard/js/waveview.js -- one waveform viewer, used three times:
//   Hardware > "Vivado simulation evidence": the recorded xsim run (data/wave_data.js, time axis in ns)
//   Demo and Hardware > live waveform: the runs of this visit (js/live.js, the axis is the run number)
// BEWAVE.create(host, model, opts) draws into host and returns { draw, setCursor, jumpCase, zoomTo, setModel, state }.
//   model: { end, cases: [{ t, name }], main: [sig], groups: [{ name, desc, rows: [sig] }] }, sig = { name, path, width,
//          changes: [[t, "binary"], ...] }. The viewer only shows these values; it computes nothing.
//   opts:  p (id prefix, "wv" for the Vivado copy), axis ("ns" or "run"), caseButtons (bool), tools (extra HTML in the bar),
//          note (HTML under the viewer), label (aria label), open (group names opened at start), zoom (1, 2, 4 or 8)
// Labels (ticks, bus values, the cursor flag) are drawn only when the whole label lies in the visible part of the scroll
// box; a value that has no room is read in the value column at the cursor instead.
(function (root) {
  "use strict";
  const ZOOMS = [1, 2, 4, 8];                 // x the "whole run fits" scale
  const ROW_H = 30, AXIS_H = 30;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const hexOf = (bin, w) => /[xz]/.test(bin) ? bin.toUpperCase() : (w === 1 ? bin : BigInt("0b" + bin).toString(16).toUpperCase().padStart(Math.ceil(w / 4), "0"));
  const valueAt = (sig, t) => { let v = sig.changes[0][1]; for (const [ct, cv] of sig.changes) { if (ct <= t) v = cv; else break; } return v; };
  // width in px of a label in the font its SVG class uses (read from the stylesheet), plus 1 px for rounding
  let measureCtx = null; const fontOf = {};
  function textW(svg, cls, s) {
    if (!fontOf[cls]) { const t = document.createElementNS("http://www.w3.org/2000/svg", "text"); t.setAttribute("class", cls);
      svg.appendChild(t); const cs = getComputedStyle(t); fontOf[cls] = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; t.remove(); }
    measureCtx = measureCtx || document.createElement("canvas").getContext("2d");
    measureCtx.font = fontOf[cls];
    return Math.ceil(measureCtx.measureText(s).width) + 1;
  }

  function create(host, model, opts = {}) {
    const p = opts.p || "wv", RUN = opts.axis === "run";
    const $ = (id) => host.querySelector("#" + p + "-" + id);
    let M = model;
    const st = { z: Math.max(0, ZOOMS.indexOf(opts.zoom || 1)), t: 0, sl: 0, open: new Set(opts.open || []), pxns: 1 };
    // the time axis: ns for the recording; for the live history run k (1, 2, ...) is the span [k-1, k)
    const fmtT = RUN ? (t) => `run ${Math.min(M.end, Math.floor(t) + 1)}` : (t) => `${Math.round(t * 10) / 10} ns`;
    const tickTxt = RUN ? (t) => `run ${t + 1}` : (t) => `${t} ns`;
    const STEPS = RUN ? [1, 2, 5, 10, 20, 50, 100, 200, 500] : [10, 25, 50, 100, 250, 500];
    const caseAt = (t) => { let i = 0; M.cases.forEach((c, k) => { if (c.t <= t) i = k; }); return i; };

    host.innerHTML = `<div class="wv" id="${p}">
      <div class="wv-bar">
        <div class="wv-cases" role="group" aria-label="Jump to a case">${opts.caseButtons ? M.cases.map((c, i) => `<button class="btn btn-ghost btn-xs" type="button" data-case="${i}" aria-pressed="false">${esc(c.name)}<span class="pulse"></span></button>`).join("") : ""}${opts.tools || ""}</div>
        <div class="wv-zoom" role="group" aria-label="Zoom">
          <button type="button" id="${p}-out" aria-label="Zoom out">&minus;</button><span class="wv-zl" id="${p}-zl" aria-live="polite"></span><button type="button" id="${p}-in" aria-label="Zoom in">+</button>
          <button type="button" id="${p}-fit">Fit</button>
        </div>
      </div>
      <p class="wv-cur" id="${p}-cur" aria-live="polite"></p>
      <div class="wv-grid">
        <div class="wv-names" id="${p}-names"></div>
        <div class="wv-vals" id="${p}-vals"></div>
        <div class="wv-scroll" id="${p}-scroll" tabindex="0" role="application" aria-label="${esc(opts.label || "Waveforms")}. Left and right arrow keys move the cursor${RUN ? " by one run" : " by 1 ns, with Shift by 10 ns"}.">
          <svg class="wv-svg" id="${p}-svg" aria-hidden="true"></svg>
        </div>
      </div>
      ${opts.note ? `<p class="ch-note">${opts.note}</p>` : ""}
    </div>`;

    function rows() {
      const out = [];
      M.main.forEach(s => out.push({ kind: "sig", s, id: s.name }));
      M.groups.forEach((g, gi) => {
        const key = g.name;
        out.push({ kind: "grp", g, gi, key, open: st.open.has(key) });
        if (st.open.has(key)) g.rows.forEach(s => out.push({ kind: "sig", s, id: key + "." + s.name, sub: true }));
      });
      return out;
    }

    function draw() {
      const scroll = $("scroll"), svg = $("svg");
      if (!scroll || !svg || !M.end) return;
      const view = Math.max(60, scroll.clientWidth);
      st.sl = scroll.scrollLeft;
      const pxns = (view - 2) / M.end * ZOOMS[st.z];
      const width = Math.ceil(M.end * pxns) + 2;
      const R = rows(), H = AXIS_H + R.length * ROW_H;
      const X = (t) => 1 + t * pxns;
      const tw = (cls, s) => textW(svg, cls, s);
      let g = "";
      const step = STEPS.find(s => s * pxns >= (RUN ? 70 : 60)) || STEPS[STEPS.length - 1];
      const vL = st.sl + 1, vR = st.sl + view - 1, inView = (a, b) => a >= vL && b <= vR;
      const cx = X(st.t), fw = RUN ? 66 : 60, fx = Math.max(vL, Math.min(vR - fw, cx - fw / 2)), flag = cx >= st.sl && cx <= st.sl + view;
      let lastR = -1e9;
      for (let t = 0; t <= M.end; t += step) {
        g += `<line class="wv-tick" x1="${X(t)}" x2="${X(t)}" y1="${AXIS_H - 8}" y2="${H}"/>`;
        if (RUN && t >= M.end) break;
        const s = tickTxt(t), lw = tw("wv-tl", s);
        for (const [a, anchor] of [[X(t) + 3, "start"], [X(t) - 3 - lw, "end"]]) {
          if (RUN && anchor === "end") break;                       // "run k" belongs to the span right of its tick
          const b = a + lw;
          if (!inView(a, b) || a < lastR + 8 || (flag && b > fx - 6 && a < fx + fw + 6)) continue;
          g += `<text class="wv-tl" x="${anchor === "start" ? a : b}" text-anchor="${anchor}" y="${AXIS_H - 12}">${s}</text>`; lastR = b; break;
        }
      }
      M.cases.forEach(c => { g += `<line class="wv-case" x1="${X(c.t)}" x2="${X(c.t)}" y1="${AXIS_H}" y2="${H}"/>`; });
      R.forEach((r, i) => {
        const y = AXIS_H + i * ROW_H, mid = y + ROW_H / 2, top = y + 6, bot = y + ROW_H - 6;
        if (r.kind === "grp") { g += `<rect class="wv-grow" x="0" y="${y}" width="${width}" height="${ROW_H}"/>`; return; }
        const s = r.s, ch = s.changes;
        ch.forEach(([t0, v], k) => {
          const t1 = k + 1 < ch.length ? ch[k + 1][0] : M.end, x0 = X(t0), x1 = X(t1);
          if (s.width === 1) {
            const yy = v === "1" ? top : bot;
            g += `<path class="wv-bit${v === "1" ? " hi" : ""}" data-sig="${r.id}" data-t0="${t0}" data-t1="${t1}" data-v="${v}" d="M${x0} ${yy} H${x1}${k + 1 < ch.length ? ` V${ch[k + 1][1] === "1" ? top : bot}` : ""}"/>`;
          } else {
            const e = Math.min(4, (x1 - x0) / 3), hx = hexOf(v, s.width);
            g += `<path class="wv-bus" data-sig="${r.id}" data-t0="${t0}" data-t1="${t1}" data-v="${hx}" d="M${x0} ${mid} L${x0 + e} ${top} H${x1 - e} L${x1} ${mid} L${x1 - e} ${bot} H${x0 + e} Z"/>`;
            const a = Math.max(x0 + e, vL), b = Math.min(x1 - e, vR), need = tw("wv-bt", hx) + 8;
            if (b - a >= need) g += `<text class="wv-bt" x="${(a + b) / 2}" y="${mid + 4.5}">${hx}</text>`;
          }
        });
      });
      g += `<line class="wv-cursor" x1="${cx}" x2="${cx}" y1="0" y2="${H}"/>`;
      if (flag) g += `<rect class="wv-cflag" x="${fx}" y="2" width="${fw}" height="16" rx="3"/><text class="wv-ct" x="${fx + fw / 2}" y="14">${fmtT(st.t)}</text>`;
      svg.setAttribute("width", width); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${width} ${H}`);
      svg.innerHTML = g;
      st.pxns = pxns;
      // the names column is rewritten on every draw (also the one a scroll of the waves schedules): a focused group
      // button keeps the keyboard focus, on its new copy
      const fk = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("wv-gbtn")
        && $("names").contains(document.activeElement) ? document.activeElement.dataset.g : null;
      $("names").innerHTML = `<div class="wv-h">Name</div>` + R.map(r => r.kind === "grp"
        ? `<button type="button" class="wv-gbtn" data-g="${r.key}" aria-expanded="${r.open}" title="${esc(r.g.desc)}">${r.open ? "&#9662;" : "&#9656;"} ${esc(r.g.name)}<small><span class="wv-long">${r.g.rows.length} signals</span><span class="wv-short">(${r.g.rows.length})</span></small></button>`
        : `<div class="wv-n${r.sub ? " sub" : ""}" title="${esc(r.s.path)}">${esc(r.s.name)}${r.s.width > 1 ? `<small>[${r.s.width - 1}:0]</small>` : ""}</div>`).join("");
      $("vals").innerHTML = `<div class="wv-h">Value (hex)</div>` + R.map(r => r.kind === "grp" ? `<div class="wv-gv"></div>`
        : `<div class="wv-v" data-sig="${r.id}">${hexOf(valueAt(r.s, st.t), r.s.width)}</div>`).join("");
      $("names").querySelectorAll(".wv-gbtn").forEach(b => b.addEventListener("click", () => { const k = b.dataset.g; st.open.has(k) ? st.open.delete(k) : st.open.add(k); draw(); const nb = $("names").querySelector(`.wv-gbtn[data-g="${k}"]`); if (nb) nb.focus(); }));
      if (fk) { const nb = $("names").querySelector(`.wv-gbtn[data-g="${fk}"]`); if (nb) nb.focus({ preventScroll: true }); }
      const ci = caseAt(st.t);
      $("cur").innerHTML = `Cursor <b>${fmtT(st.t)}</b> &middot; ${RUN ? "" : "case: "}<b>${esc(M.cases[ci].name)}</b>`;
      host.querySelectorAll(".wv-cases button[data-case]").forEach((b, i) => b.setAttribute("aria-pressed", String(i === ci)));
      $("zl").textContent = `zoom ${ZOOMS[st.z]}x`;
      $("out").disabled = st.z === 0; $("in").disabled = st.z === ZOOMS.length - 1;
    }
    function setCursor(t, scrollTo) {
      st.t = Math.max(0, Math.min(M.end - (RUN ? 0.5 : 0.1), RUN ? Math.floor(t) + 0.5 : Math.round(t * 10) / 10));
      draw();
      if (scrollTo) { const sc = $("scroll"), x = 1 + st.t * st.pxns; if (x < sc.scrollLeft + 20 || x > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = x - sc.clientWidth / 2; }
    }
    function zoom(dir) {
      const sc = $("scroll"), z = Math.max(0, Math.min(ZOOMS.length - 1, dir === 0 ? 0 : st.z + dir));
      if (z === st.z && dir !== 0) return;
      st.z = z; draw();
      sc.scrollLeft = Math.max(0, 1 + st.t * st.pxns - sc.clientWidth / 2);        // keep the cursor in view
    }
    // a case button: the cursor goes to the middle of that case
    function jumpCase(i) {
      const c = M.cases[i]; if (!c) return;
      const next = i + 1 < M.cases.length ? M.cases[i + 1].t : M.end;
      setCursor((c.t + next) / 2, true);
    }
    // bind once
    const sc = $("scroll");
    const fromEvent = (e) => { const r = $("svg").getBoundingClientRect(); return (e.clientX - r.left - 1) / st.pxns; };
    let drag = false;
    sc.addEventListener("pointerdown", (e) => { drag = true; sc.setPointerCapture(e.pointerId); setCursor(fromEvent(e)); });
    sc.addEventListener("pointermove", (e) => { if (drag) setCursor(fromEvent(e)); });
    sc.addEventListener("pointerup", () => { drag = false; });
    let pend = 0;     // scrolling: labels follow the visible part of each value (one redraw per frame)
    sc.addEventListener("scroll", () => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; if (host.isConnected) draw(); }); });
    sc.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); const d = e.key === "ArrowRight" ? 1 : -1; setCursor(st.t + d * (RUN ? 1 : (e.shiftKey ? 10 : 1)), true); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom(1); }
      else if (e.key === "-") { e.preventDefault(); zoom(-1); }
    });
    host.querySelectorAll(".wv-cases button[data-case]").forEach(b => b.addEventListener("click", () => jumpCase(Number(b.dataset.case))));
    $("in").addEventListener("click", () => zoom(1));
    $("out").addEventListener("click", () => zoom(-1));
    $("fit").addEventListener("click", () => zoom(0));

    return {
      draw, setCursor, jumpCase, zoom,
      zoomTo: (z) => { st.z = Math.max(0, ZOOMS.indexOf(z)); draw(); },
      // a new history (live viewer): keep zoom and open groups, put the cursor on the last run
      setModel(m) { M = m; jumpCase(M.cases.length - 1); },
      recentre() { draw(); sc.scrollLeft = Math.max(0, 1 + st.t * st.pxns - sc.clientWidth / 2); },
      state: () => ({ t: st.t, z: ZOOMS[st.z], open: [...st.open], pxns: st.pxns, end: M.end, cases: M.cases.length })
    };
  }
  root.BEWAVE = { create, ZOOMS, hexOf, valueAt };
})(window);
