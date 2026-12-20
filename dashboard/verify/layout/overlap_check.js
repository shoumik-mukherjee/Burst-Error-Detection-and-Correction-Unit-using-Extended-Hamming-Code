// dashboard/verify/layout/overlap_check.js -- runs inside the page (injected by run_layout_check.mjs).
// Measures every visible line of text and every control (button, input, badge) at scroll position 0 and reports:
//   overlaps : two different items whose boxes intersect by more than 2 px in both directions. A text line is measured
//              as its line box (the CSS line-height), not the font's full height, which display fonts make taller than
//              the letters (so tightly set headlines are not counted as touching when they do not)
//   cutoff   : an item outside the window horizontally, or clipped by an ancestor with overflow hidden/auto
//   hscroll  : the page is wider than the window (sideways scrolling)
// Only the decorative Welcome tiles (.fabric) and the page-swap sweep are ignored, and an item that is FULLY scrolled out
// of view inside a box that really scrolls (overflow auto/scroll, content larger than the box in that direction).
// An item that is visible or only partly visible is always checked: partly visible counts as cut off.
// run_layout_check.mjs runs this again with every scroll box at its start, middle and end. Returns a JSON string.
(() => {
  const VW = document.documentElement.clientWidth;
  const TOL = 2;
  const visible = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
      if (e.hidden) return false;
    }
    return true;
  };
  const sx = window.scrollX, sy = window.scrollY;
  let hiddenByScroll = 0;
  // true when the client rect q lies wholly outside the visible area of a scrolling ancestor of el
  const scrolledOut = (el, q) => {
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const sxOK = /auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1;
      const syOK = /auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1;
      if (!sxOK && !syOK) continue;
      const b = e.getBoundingClientRect(), L = b.left + e.clientLeft, T = b.top + e.clientTop, R = L + e.clientWidth, B = T + e.clientHeight;
      if ((sxOK && (q.right <= L || q.left >= R)) || (syOK && (q.bottom <= T || q.top >= B))) return true;
    }
    return false;
  };
  const items = [];                 // { r: {l,t,r,b}, el, kind, text }
  const CONTROLS = "button, input, select, textarea, .mtag, .flag, .status-chip, .chip-status, .sim-flag, .btn";
  const ctrlOf = (n) => (n.nodeType === 1 ? n : n.parentElement).closest(CONTROLS);
  // 1. text lines (one box per line of each text node)
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest("script, style, .fabric, .sweep, .skip") || !visible(el)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const lh = parseFloat(getComputedStyle(el).lineHeight);              // "normal" gives NaN: keep the font box
    for (const q of rg.getClientRects()) {
      if (q.width < 1 || q.height < 1) continue;
      if (scrolledOut(el, q)) { hiddenByScroll++; continue; }
      let t = q.top, b = q.bottom;
      if (lh > 0 && lh < q.height) { const mid = (t + b) / 2; t = mid - lh / 2; b = mid + lh / 2; }
      items.push({ r: { l: q.left + sx, t: t + sy, r: q.right + sx, b: b + sy }, el, ctrl: ctrlOf(n), kind: "text",
                   text: n.nodeValue.trim().slice(0, 40) });
    }
  }
  // 2. controls as whole boxes
  document.querySelectorAll(CONTROLS).forEach(el => {
    if (el.closest(".fabric") || !visible(el)) return;
    const q = el.getBoundingClientRect();
    if (q.width < 1 || q.height < 1) return;
    if (scrolledOut(el, q)) { hiddenByScroll++; return; }
    items.push({ r: { l: q.left + sx, t: q.top + sy, r: q.right + sx, b: q.bottom + sy }, el, ctrl: el, kind: "box",
                 text: (el.getAttribute("aria-label") || el.textContent || el.value || el.className).trim().slice(0, 40) });
  });
  const desc = (el) => { const id = el.id ? "#" + el.id : ""; const c = (el.className && el.className.baseVal === undefined ? String(el.className) : "").split(" ")[0]; return el.tagName.toLowerCase() + id + (c ? "." + c : ""); };
  const overlaps = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.el === b.el && a.kind === b.kind) continue;                                  // two lines of the same element
    if (a.ctrl && a.ctrl === b.ctrl) continue;                                         // a control and its own label
    if (a.kind === "box" && a.el.contains(b.el)) continue;
    if (b.kind === "box" && b.el.contains(a.el)) continue;
    const w = Math.min(a.r.r, b.r.r) - Math.max(a.r.l, b.r.l), h = Math.min(a.r.b, b.r.b) - Math.max(a.r.t, b.r.t);
    if (w > TOL && h > TOL) overlaps.push(`${desc(a.el)} "${a.text}"  x  ${desc(b.el)} "${b.text}"  (${Math.round(w)}x${Math.round(h)} px)`);
  }
  const cutoff = [];
  const seen = new Set();
  for (const it of items) {
    const key = it.el;
    if (it.r.l < -1 || it.r.r > VW + 1) { if (!seen.has(key)) cutoff.push(`${desc(it.el)} "${it.text}" outside the window (x ${Math.round(it.r.l)}..${Math.round(it.r.r)}, width ${VW})`); seen.add(key); continue; }
    for (let e = it.el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      if (e.classList.contains("line")) continue;                // .title .line clips only the slide-in animation (it has padding)
      const q = e.getBoundingClientRect();
      const L = q.left + sx, T = q.top + sy, R = q.right + sx, B = q.bottom + sy;
      if (it.r.l < L - 1 || it.r.r > R + 1 || it.r.t < T - 1 || it.r.b > B + 1) {
        if (!seen.has(key)) cutoff.push(`${desc(it.el)} "${it.text}" clipped by ${desc(e)}`);
        seen.add(key);
        break;
      }
    }
  }
  const hscroll = document.documentElement.scrollWidth > VW + 1 ? [`page is ${document.documentElement.scrollWidth} px wide in a ${VW} px window`] : [];
  return JSON.stringify({ items: items.length, hiddenByScroll, overlaps, cutoff, hscroll });
})()
