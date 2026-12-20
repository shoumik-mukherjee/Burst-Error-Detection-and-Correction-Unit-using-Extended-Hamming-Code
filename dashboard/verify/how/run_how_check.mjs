// dashboard/verify/how/run_how_check.mjs -- checks the How it works page (js/how.js, js/schem.js) in headless Chrome.
//  A. the drawing: every bus of the schematic model is drawn, and both ends of every wire touch the right blocks
//  B. the finished schematic shows the example's values (data_in, FI, each decoder, data_out, both flags) from js/ecc.js
//  C. hover and keyboard focus: the block and only its wires are highlighted, the rest dimmed, name and widths shown;
//     Enter and "See details" open the inside view, Esc and Back close it and focus returns to the block
//  D. every inside view and every chapter: each bit and value on screen == js/ecc.js for the example
//  E. chapter 6: bar lengths == data/burst_table.js == dashboard/verify/xsim_tb_burst.txt (parsed here, separately)
//  F. animation (~6 s, ends in the finished state), Replay, leaving the page mid-animation, reduced motion, phone width
// Writes how_check_result.txt. Exit code 1 on any failure. usage: node run_how_check.mjs [screenshotDir]
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, mkdirSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = pathToFileURL(join(here, "..", "..", "index.html")).href;
const shotDir = process.argv[2];
if (shotDir) mkdirSync(shotDir, { recursive: true });
const prof = mkdtempSync(join(tmpdir(), "howcheck-"));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`,
  `--user-data-dir=${prof}`, "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); const problems = [];
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) problems.push("console." + m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error("page JS: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const J = async (expr) => JSON.parse(await js(expr));
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });   // headless: focus events fire as in a focused window
const size = async (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const reduce = async (on) => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "no-preference" }] });
const open = async (hash, wait = 1200) => {
  await send("Page.navigate", { url: "about:blank" }); await sleep(80); await send("Page.navigate", { url: INDEX + hash });
  for (let i = 0; i < 100; i++) { const r = await send("Runtime.evaluate", { expression: "typeof BEHOW === 'object' && !!document.querySelector('.how, .demo')", returnByValue: true }); if (r.result?.result?.value) break; await sleep(100); }
  await sleep(wait); };
const shot = async (name) => { if (!shotDir) return; const s = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(shotDir, name + ".png"), Buffer.from(s.result.data, "base64")); };

const out = [], fails = [];
let checks = 0;
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);

// the burst table, parsed here from the xsim log, independently of make_burst_data.js
const xsim = readFileSync(join(here, "..", "xsim_tb_burst.txt"), "utf8").split(/\r?\n/)
  .map(l => l.match(/^\s*(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s+\|\s+(\d+)\s+(\d+)\s+(\d+)\s*$/)).filter(Boolean).map(m => m.slice(1).map(Number));

// helpers that run in the page
const H = `const E = BEECC, D = 0xA3C5, S = 12, bit = (v, i) => (v >>> i) & 1, hx = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
  const ex = (len) => { const m = E.burstMask(len, S); return { m, r: E.top(D, m) }; };
  const bitsOf = (el) => [...el.querySelectorAll(".b, i")].filter(x => x.parentElement === el).map(x => Number(x.firstChild.textContent.trim()));
  const val = (arr) => arr.reduce((v, b) => v * 2 + b, 0);`;

// ------------------------------------------------------------------ A + B. drawing and finished schematic
await reduce(false); await size(1280, 800);
await open("#/how?fin=1");
const geo = await J(`(() => { const M = BESCHEM.MODEL, svg = document.querySelector("#schem"), res = { missing: [], ends: [], buses: 0, blocks: 0 };
  const box = (id) => { const g = svg.querySelector('.sc-blk[data-id="' + id + '"]'); if (!g) return null; res.blocks++; return g.querySelector(".sc-box").getBBox(); };
  const near = (p, b, tol) => p.x >= b.x - tol && p.x <= b.x + b.width + tol && p.y >= b.y - tol && p.y <= b.y + b.height + tol;
  const onEdge = (p, b) => near(p, b, 2) && !(p.x > b.x + 2 && p.x < b.x + b.width - 2 && p.y > b.y + 2 && p.y < b.y + b.height - 2);
  for (const b of M.BLOCKS) if (!svg.querySelector('.sc-blk[data-id="' + b.id + '"]')) res.missing.push(b.id);
  for (const bus of M.BUSES) {
    const g = svg.querySelector('.sc-bus[data-id="' + bus.id + '"]'); if (!g) { res.missing.push("bus " + bus.id); continue; }
    res.buses++;
    const p = g.querySelector(".sc-wire"), L = p.getTotalLength(), a = p.getPointAtLength(0), z = p.getPointAtLength(L);
    const fb = box(bus.from[0]), tb = box(bus.to[0][0]);
    const okA = B => (M.BLOCKS.find(x => x.id === bus.from[0]).kind === "or" ? near(a, fb, 2) : onEdge(a, fb));
    const okZ = (M.BLOCKS.find(x => x.id === bus.to[0][0]).kind === "or" ? near(z, tb, 2) : onEdge(z, tb));
    res.ends.push([bus.id, okA(), okZ]);
    const lab = g.querySelector(".sc-blab");
    if (bus.w > 1) res.ends.push([bus.id + " label", !!lab && (lab.textContent === bus.w + " bits" || (lab.textContent === bus.net && g.querySelector(".sc-blab.sub").textContent === bus.w + " bits")), true]);
    if (bus.w > 1) res.ends.push([bus.id + " single wires", g.querySelectorAll(".sc-bit").length === bus.w, true]);
  }
  return JSON.stringify(res); })()`);
eq("A. every block and bus of the model is drawn", geo.missing, []);
for (const [b, a, z] of geo.ends) { ok(`A. ${b}: start touches its block`, a); ok(`A. ${b}: end touches its block`, z); }
out.push(`A. drawing: ${geo.buses} buses, ${geo.ends.length} ends / labels / single-wire sets checked`);

const fin = await J(`(() => { ${H} const { m, r } = ex(4), st = (id) => document.querySelector('.sc-blk[data-id="' + id + '"] .sc-stat').textContent;
  let n = 0; for (let v = m; v; v >>>= 1) n += v & 1;
  const want = { data_in: hx(D, 4), data_out: hx(r.data_out, 4), corrected: "= " + r.corrected, uncorrectable: "= " + r.uncorrectable, FI: n + " bits flipped" };
  const DP = [3, 5, 6, 7];   // rtl/hamming_dec.v:38-41: the only positions the decoder can flip
  r.dec.forEach((d, k) => want["DEC" + k] = d.double_err ? "flagged" : !d.single_err ? "no error seen" : DP.includes(d.syn) ? "flipped d" + DP.indexOf(d.syn) : "no data bit changed");
  const got = {}; for (const k in want) got[k] = st(k);
  const red = [...document.querySelectorAll(".sc-bus.red")].map(g => g.dataset.id).sort();
  const wantRed = ["error_mask", "frame_rx", ...[0, 1, 2, 3].filter(k => (r.cw[k] ^ r.rcw[k]) & 255).map(k => "rcw" + k)].sort();
  return JSON.stringify({ got, want, red, wantRed }); })()`);
eq("B. finished schematic shows the ecc.js values", fin.got, fin.want);
const FIN_STATS = await js(`[...document.querySelectorAll(".sc-stat")].map(s => s.textContent).join("|")`);
eq("B. red buses = error_mask, frame_rx and the codewords the burst reaches", fin.red, fin.wantRed);
const note = await js(`document.querySelector(".sc-note").textContent`);
eq("B. on-screen note", note, "Drawn from the RTL. The logic has no clock; the animation timing is only for viewing.");
const chk = await J(`JSON.stringify({ t: document.querySelector(".sc-check").textContent.replace(/\\s+/g, " "), C: BE_SCHEM_CHECK, tag: document.querySelector(".sc-check .mtag").className })`);
const res = readFileSync(join(here, "..", "schematic", "schematic_check_result.txt"), "utf8");
const cmp = Number(res.match(/CONNECTIONS COMPARED (\d+)/)[1]), mis = Number(res.match(/MISMATCHES (\d+)/)[1]);
const unt = Number(res.match(/NOT TRACEABLE IN THE VIVADO EXPORT (\d+)/)[1]);
ok("B. check line shows the numbers of schematic_check_result.txt", chk.t.includes(`${cmp - mis} matched, ${mis} mismatched, ${unt} not traceable`), chk.t);
eq("B. schematic check mismatches", mis, 0);
ok("B. check line has the Vivado badge", /vivado/.test(chk.tag));
await shot("A-finished");

// ------------------------------------------------------------------ C. hover, focus, keyboard
const hov = await J(`(() => { const g = document.querySelector('.sc-blk[data-id="DEC1"]'); g.dispatchEvent(new PointerEvent("pointerenter"));
  const svg = document.querySelector("#schem");
  return JSON.stringify({ hl: svg.classList.contains("hl"), on: [...svg.querySelectorAll(".sc-blk.on")].map(e => e.dataset.id),
    buses: [...svg.querySelectorAll(".sc-bus.on")].map(e => e.dataset.id).sort(), dimOther: getComputedStyle(svg.querySelector('.sc-blk[data-id="ENC0"]')).opacity,
    info: document.querySelector("#sc-info").textContent.replace(/\\s+/g, " "), bitsShown: getComputedStyle(svg.querySelector('.sc-bus[data-id="rcw1"] .sc-bits')).opacity }); })()`);
ok("C. hover: the page dims", hov.hl);
eq("C. hover: only DEC1 is highlighted", hov.on, ["DEC1"]);
eq("C. hover: exactly the wires of DEC1", hov.buses, ["de1", "dout1", "rcw1", "se1"]);

ok("C. hover: name and widths shown", hov.info.includes("DEC1") && hov.info.includes("cw 8 bits") && hov.info.includes("data 4 bits") && hov.info.includes("See details"), hov.info);
await sleep(300);
const dimNow = await js(`getComputedStyle(document.querySelector('.sc-blk[data-id="ENC0"] .sc-box')).opacity`);
ok("C. hover: other blocks dimmed (after the 0.2 s fade)", Number(dimNow) < 0.5, dimNow);
ok("C. hover: single wires of the 8-bit bus shown", Number(await js(`getComputedStyle(document.querySelector('.sc-bus[data-id="rcw1"] .sc-bits')).opacity`)) > 0.9);
await shot("C-hover");
await js(`document.querySelector('.sc-blk[data-id="DEC1"]').dispatchEvent(new PointerEvent("pointerleave"), document.querySelector("#schem").dispatchEvent(new PointerEvent("pointerleave")))`);
ok("C. pointer leaves: nothing dimmed", !(await js(`document.querySelector("#schem").classList.contains("hl")`)));
// keyboard: Tab order reaches every block; focus highlights; Enter opens; Esc closes and returns focus
const tabbable = await js(`[...document.querySelectorAll(".sc-blk")].filter(g => g.getAttribute("tabindex") === "0").length`);
eq("C. every block can be reached with Tab", tabbable, await js(`BESCHEM.MODEL.BLOCKS.length`));
await js(`document.querySelector('.sc-blk[data-id="ENC2"]').focus()`);
eq("C. focus highlights the block", await js(`[...document.querySelectorAll(".sc-blk.on")].map(e => e.dataset.id).join()`), "ENC2");
eq("C. focus highlights its wires", await js(`[...document.querySelectorAll(".sc-bus.on")].map(e => e.dataset.id).sort().join()`), "cw2,din2");
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
await sleep(500);
const op = await J(`JSON.stringify({ open: !document.querySelector("#sc-detail").hidden, title: (document.querySelector("#scd-title") || {}).textContent, stage: document.querySelector("#sc-stage").hidden,
  focus: document.activeElement.className, top: document.querySelector("#sc-detail").getBoundingClientRect().top, bar: document.querySelector("#bar").getBoundingClientRect().bottom })`);
ok("C. Enter opens the inside view", op.open && /^ENC2/.test(op.title), JSON.stringify(op));
ok("C. the drawing is replaced while it is open", op.stage);
ok("C. focus moves to Back", /scd-back/.test(op.focus), op.focus);
ok("C. the inside view starts below the fixed bar", op.top >= op.bar, `${op.top} < ${op.bar}`);
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(300);
const cl = await J(`JSON.stringify({ closed: document.querySelector("#sc-detail").hidden, stage: !document.querySelector("#sc-stage").hidden, focus: document.activeElement.dataset ? document.activeElement.dataset.id : "" })`);
ok("C. Esc closes it", cl.closed && cl.stage);
eq("C. focus returns to the block", cl.focus, "ENC2");
// See details and Back
await js(`document.querySelector('.sc-blk[data-id="FI"]').dispatchEvent(new PointerEvent("pointerenter")); document.querySelector("#sci-go").click()`);
await sleep(400);
ok("C. See details opens the inside view", /^FI/.test(await js(`(document.querySelector("#scd-title") || {}).textContent || ""`)));
await js(`document.querySelector(".scd-back").click()`); await sleep(300);
ok("C. Back closes it", await js(`document.querySelector("#sc-detail").hidden`));
// click (tap) a block
await js(`document.querySelector('.sc-blk[data-id="DIL"]').dispatchEvent(new MouseEvent("click", { bubbles: true }))`); await sleep(400);
ok("C. click opens the inside view", /^DIL/.test(await js(`(document.querySelector("#scd-title") || {}).textContent || ""`)));

// ------------------------------------------------------------------ D. inside views
for (let k = 0; k < 4; k++) {
  await open(`#/how?blk=ENC${k}`, 900);
  const e = await J(`(() => { ${H} const { r } = ex(4), k = ${k}, rows = [...document.querySelectorAll(".scd-row .cells")];
    const nib = (D >>> (4 * k)) & 15, cw = r.cw[k];
    const eqv = [...document.querySelectorAll(".scd-eq tr")].map(tr => [tr.querySelector("th").textContent, Number(tr.querySelector("td:last-child b").textContent)]);
    const POS = BESCHEM.MODEL.POS;
    return JSON.stringify({ data: val(bitsOf(rows[0])), cw: val(bitsOf(rows[1])), nib, want: cw,
      eq: eqv, wantEq: eqv.map(([p]) => [p, bit(cw, POS.indexOf(p))]), title: document.querySelector("#scd-title").textContent }); })()`);
  eq(`D. ENC${k}: data bits`, e.data, e.nib);
  eq(`D. ENC${k}: codeword bits`, e.cw, e.want);
  eq(`D. ENC${k}: parity results`, e.eq, e.wantEq);
  if (k === 0) await shot("D-enc0");
}
for (let k = 0; k < 4; k++) {
  await open(`#/how?blk=DEC${k}`, 900);
  const d = await J(`(() => { ${H} const { r } = ex(4), k = ${k}, d = r.dec[k], rows = [...document.querySelectorAll(".scd-row .cells")];
    const eqv = Object.fromEntries([...document.querySelectorAll(".scd-eq tr")].map(tr => [tr.querySelector("th").textContent, Number(tr.querySelector("td:last-child b").textContent)]));
    const red = [...rows[0].children].filter(c => c.classList.contains("al")).map(c => Number(c.title.replace("bit ", ""))).sort();
    const wantRed = [0,1,2,3,4,5,6,7].filter(i => bit(r.cw[k] ^ r.rcw[k], i));
    const now = [...document.querySelectorAll(".scd-rule tr.now td")].map(t => t.textContent).slice(0, 2);
    const flags = [...document.querySelectorAll(".sc-detail .flag")].map(f => f.textContent);
    return JSON.stringify({ rcw: val(bitsOf(rows[0])), wRcw: r.rcw[k], eq: eqv, wEq: { s1: d.syn & 1, s2: (d.syn >> 1) & 1, s4: (d.syn >> 2) & 1, par_err: d.par },
      syn: Number(document.querySelector(".scd-txt b").textContent), wSyn: d.syn, data: val(bitsOf(rows[1])), wData: d.data, red, wantRed,
      now, wNow: d.par ? ["1", "any"] : d.syn ? ["0", "not 0"] : ["0", "0"], flags, wFlags: ["single_err = " + d.single_err, "double_err = " + d.double_err] }); })()`);
  eq(`D. DEC${k}: received codeword`, d.rcw, d.wRcw);
  eq(`D. DEC${k}: s1 s2 s4 par_err`, d.eq, d.wEq);
  eq(`D. DEC${k}: syndrome`, d.syn, d.wSyn);
  eq(`D. DEC${k}: red bits = burst bits in this codeword`, d.red, d.wantRed);
  eq(`D. DEC${k}: highlighted rule`, d.now, d.wNow);
  eq(`D. DEC${k}: data out`, d.data, d.wData);
  eq(`D. DEC${k}: flags`, d.flags, d.wFlags);
  if (k === 0) await shot("D-dec0");
}
for (const b of ["IL", "DIL"]) {
  await open(`#/how?blk=${b}`, 900);
  const m = await J(`(() => { ${H} const { m, r } = ex(4), isIL = ${b === "IL"}, fr = isIL ? r.frame_tx : r.frame_rx, bad = [];
    [...document.querySelectorAll(".scd-map i")].forEach((c, n) => { const j = 31 - n, k = j % 4, i = (j - k) / 4;
      if (Number(c.querySelector("small").textContent) !== j || c.querySelector("em").textContent !== "cw" + k + "[" + i + "]" || Number(c.querySelector("b").textContent) !== bit(fr, j)
          || (!isIL && c.classList.contains("al") !== !!bit(m, j))) bad.push(j); });
    return JSON.stringify({ n: document.querySelectorAll(".scd-map i").length, bad }); })()`);
  eq(`D. ${b}: 32 frame cells`, m.n, 32);
  eq(`D. ${b}: every cell = frame[4i+k] = cw_k[i] with the ecc.js bit`, m.bad, []);
}
await open(`#/how?blk=FI`, 900);
const fi = await J(`(() => { ${H} const { m, r } = ex(4), rows = [...document.querySelectorAll(".scd-row .cells")];
  return JSON.stringify({ got: rows.map(c => val(bitsOf(c)) >>> 0), want: [r.frame_tx, m, r.frame_rx].map(v => v >>> 0) }); })()`);
eq("D. FI: frame_in, error_mask, frame_out", fi.got, fi.want);
for (const b of ["ORC", "ORU", "data_in", "data_out", "error_mask", "corrected", "uncorrectable"]) {
  await open(`#/how?blk=${b}`, 700);
  ok(`D. ${b}: inside view opens`, await js(`!document.querySelector("#sc-detail").hidden && !!document.querySelector("#scd-title")`));
}

// ------------------------------------------------------------------ D. chapters
await open("#/how?fin=1", 1000);
const ch = await J(`(() => { ${H} const a = ex(4), t = ex(12), r = a.r, A = (k) => document.querySelector('.ch[data-k="' + k + '"] .ch-art'), res = {};
  // 1: frame without interleaving, red = mask
  const f1 = A("problem").querySelector(".frame-row .cells");
  res.c1 = [val(bitsOf(f1)) >>> 0, ((r.cw[3] << 24) | (r.cw[2] << 16) | (r.cw[1] << 8) | r.cw[0]) >>> 0];
  res.c1red = [val([...f1.children].map(c => c.classList.contains("burst") ? 1 : 0)) >>> 0, a.m >>> 0];
  res.c1v = [A("problem").querySelector(".ha-res b").textContent, E.verdict(D, E.topNoInterleave(D, a.m))];
  // 2: each nibble and codeword
  res.c2 = [...A("encode").querySelectorAll(".enc-row")].map((row, k) => { const c = row.querySelectorAll(".cells"); return [val(bitsOf(c[0])), val(bitsOf(c[1]))]; });
  res.c2w = [0, 1, 2, 3].map(k => [(D >>> (4 * k)) & 15, E.enc((D >>> (4 * k)) & 15)]);
  res.c2eq = [...A("encode").querySelectorAll(".eqt tr")].map(tr => Number(tr.querySelector("td:last-child b").textContent));
  res.c2eqw = ["p1", "p2", "p4", "p0"].map(p => bit(r.cw[0], BESCHEM.MODEL.POS.indexOf(p)));
  // 3: interleaved frame
  res.c3 = [val(bitsOf(A("interleave").querySelector(".frame-row .cells"))) >>> 0, E.interleave(r.cw) >>> 0];
  // 4: frame_tx XOR mask = frame_rx
  res.c4 = [...A("burst").querySelectorAll(".xr .cells")].map(c => val(bitsOf(c)) >>> 0);
  res.c4w = [r.frame_tx >>> 0, a.m >>> 0, (r.frame_tx ^ a.m) >>> 0];
  // 5: codewords after the deinterleaver, syndromes, the bit each decoder flips back, the result
  res.c5 = [...A("decode").querySelectorAll(".dec-row")].map(row => [val(bitsOf(row.querySelector(".cells")).map((b, n, arr) => b)),
     [...row.querySelectorAll(".dk b")].map(b => Number(b.textContent))]);
  res.c5w = E.deinterleave(r.frame_rx).map((c, k) => { const d = E.dec(c); let v = c; if (d.single_err && [3, 5, 6, 7].includes(d.syn)) v ^= 1 << d.syn; return [v, [d.syn, d.par]]; });
  res.c5res = A("decode").querySelector(".ha-res").textContent.replace(/\\s+/g, " ");
  res.c5want = ["data_out = " + hx(r.data_out, 4), "corrected = " + r.corrected, "uncorrectable = " + r.uncorrectable, E.verdict(D, r)];
  // 6: the 12-bit table
  res.c6 = [...document.querySelectorAll(".tw-tab tbody tr")].map(tr => [...tr.children].slice(1, 4).map(td => Number(td.textContent)));
  res.c6w = [0, 1, 2, 3].map(k => { let n = 0, v = (t.r.cw[k] ^ t.r.rcw[k]) & 255; while (v) { n += v & 1; v >>= 1; } return [n, t.r.dec[k].par, t.r.dec[k].syn]; });
  res.c6v = [document.querySelector(".how-aside").textContent.includes(E.verdict(D, t.r)), E.verdict(D, t.r)];
  // 6: bar widths
  res.bars = [...document.querySelectorAll(".lim-row")].map(row => [...row.querySelectorAll(".sbar")].map(s => [...s.children].map(g => [g.classList[1], parseFloat(g.style.getPropertyValue("--w"))])));
  res.T = BE_BURST.rows;
  return JSON.stringify(res); })()`);
eq("D. ch1: frame without interleaving", ch.c1[0], ch.c1[1]);
eq("D. ch1: red bits = the burst", ch.c1red[0], ch.c1red[1]);
eq("D. ch1: result without interleaving", ch.c1v[0], ch.c1v[1]);
eq("D. ch2: nibbles and codewords", ch.c2, ch.c2w);
eq("D. ch2: ENC0 parity results", ch.c2eq, ch.c2eqw);
eq("D. ch3: interleaved frame", ch.c3[0], ch.c3[1]);
eq("D. ch4: frame_tx, error_mask, frame_rx", ch.c4, ch.c4w);
eq("D. ch5: codewords after the fix, syndrome and parity", ch.c5, ch.c5w);
ok("D. ch5: result line", ch.c5want.every(s => ch.c5res.includes(s)), ch.c5res);
eq("D. ch6: 12-bit burst: errors, par_err, syn per codeword", ch.c6, ch.c6w);
ok("D. ch6: 12-bit verdict shown is the ecc.js verdict", ch.c6v[0], ch.c6v[1]);
eq("D. ch6: every 12-bit codeword gets 3 errors", ch.c6.map(r => r[0]), [3, 3, 3, 3]);

// ------------------------------------------------------------------ E. chapter 6 numbers
eq("E. burst table: 16 rows in the xsim log", xsim.length, 16);
eq("E. data/burst_table.js == xsim_tb_burst.txt", ch.T.map(r => [r.len, r.trials, r.il.corr, r.il.det, r.il.wrong, r.noil.corr, r.noil.det, r.noil.wrong]), xsim);
const segW = (row, sys) => { const t = row[1], s = sys ? [row[5], row[6], row[7]] : [row[2], row[3], row[4]];
  return [["corr", s[0]], ["det", s[1]], ["wrong", s[2]]].filter(([, n]) => n).map(([k, n]) => [k, Number((100 * n / t).toFixed(2))]); };
eq("E. bar lengths == counts / trials (with interleaving)", ch.bars.map(b => b[0]), xsim.map(r => segW(r, 0)));
eq("E. bar lengths == counts / trials (without)", ch.bars.map(b => b[1]), xsim.map(r => segW(r, 1)));
const body6 = await js(`document.querySelector('.ch[data-k="limits"] .ch-body').textContent`);
const r12 = xsim.find(r => r[0] === 12), r13 = xsim.find(r => r[0] === 13), r16 = xsim.find(r => r[0] === 16);
ok("E. ch6: 5-11 wording", body6.includes("detected (always flagged, the data can be wrong)") && !/never wrong/.test(body6), body6);
ok("E. ch6 body carries a simulation badge with its source", await js(`(() => { const t = document.querySelector('.ch[data-k="limits"] .ch-body .mtag.sim'); return !!t && /xsim_tb_burst\.txt/.test(t.title); })()`));
const tw = await J(`JSON.stringify({ box: document.querySelector(".how-aside").textContent.replace(/\\s+/g, " "), does: [...document.querySelectorAll(".tw-tab tbody tr td:nth-child(5)")].map(t => t.textContent),
  tag: (document.querySelector(".how-aside .mtag.computed") || {}).title || "" })`);
ok("E. 12-bit box: wrong place, wrong data bit or nothing", tw.box.includes("the decoder changes the wrong data bit or nothing at all"), tw.box);
ok("E. 12-bit box: syn 2 is check bit p2, no data bit changed", tw.box.includes("every syndrome is 2, which is check bit p2, so no data bit is changed and the wrong data passes straight through"), tw.box);
eq("E. 12-bit table: decoder does", tw.does, ["no data bit changed (position 2 is p2)", "no data bit changed (position 2 is p2)", "no data bit changed (position 2 is p2)", "no data bit changed (position 2 is p2)"]);
ok("E. 13-16 sentence", tw.box.includes("Some codewords now get 4 errors. The parity looks fine, so only the syndrome can catch them. For some burst positions the syndrome is also 0, and the burst passes silently.") && !/rest get 3/.test(tw.box), tw.box);
ok("E. 13-16 explanation labelled computed", tw.tag.length > 0);
// the 13-16 explanation, recomputed with ecc.js over every start position: flagged exactly when a 4-error codeword has syndrome not 0;
// counts x 20 data words == the xsim counts; at 16 bits every codeword gets 4 errors
const c1316 = await J(`(() => { const E = BEECC, out = {};
  for (const L of [13, 14, 15, 16]) { let det = 0, sil = 0, claim = true, all4 = true, ever4 = false;
    for (let st = 0; st <= 32 - L; st++) { const m = E.burstMask(L, st);
      for (const d of [0xA3C5, 0x0000, 0xFFFF, 0x5C3A]) { const r = E.top(d, m), v = E.verdict(d, r);
        const e4 = [0, 1, 2, 3].filter(k => { let n = 0, x = (r.cw[k] ^ r.rcw[k]) & 255; while (x) { n += x & 1; x >>= 1; } return n === 4; });
        if (e4.length) ever4 = true; if (e4.length !== 4) all4 = false;
        const flagged = e4.some(k => r.dec[k].syn !== 0);
        if (flagged !== (v === "DETECTED")) claim = false;
        if (d === 0xA3C5) { if (v === "DETECTED") det++; else if (v === "SILENT ERROR") sil++; } } }
    out[L] = { det: det * 20, sil: sil * 20, claim, all4, ever4 }; }
  return JSON.stringify(out); })()`);
for (const L of [13, 14, 15, 16]) {
  const x = xsim.find(r => r[0] === L);
  eq(`E. ${L} bits: ecc.js flagged/silent x 20 == xsim`, [c1316[L].det, c1316[L].sil], [x[3], x[4]]);
  ok(`E. ${L} bits: flagged exactly when a 4-error codeword has syndrome not 0`, c1316[L].claim);
  ok(`E. ${L} bits: some codewords get 4 errors`, c1316[L].ever4);
}
ok("E. 16 bits: every codeword gets 4 errors", c1316[16].all4);
const r3 = xsim.find(r => r[0] === 3);
ok("E. ch6 text uses the xsim numbers (four lines + no-interleaving line, since f2)", body6.includes(`12 bits silent, ${r12[4]} of ${r12[1]}`) && r12[4] === r12[1] && body6.includes(`${r3[7]} of ${r3[1]} three-bit bursts are already silent`) && body6.includes("13\u201316 bits only partly detected") && body6.includes("1\u20134 bits corrected") && body6.includes("5\u201311 bits detected"), body6);
ok("E. claims in ch6 hold in the xsim log: 1-4 all corrected, 5-11 all detected, 12 all silent",
  xsim.every(r => r[0] <= 4 ? r[2] === r[1] : r[0] <= 11 ? r[3] === r[1] : r[0] === 12 ? r[4] === r[1] : r[3] > 0 && r[4] > 0));
ok("E. without interleaving, 3-bit bursts give wrong data", xsim.find(r => r[0] === 3)[7] > 0);
await js(`document.querySelector("#lim-tbl-b").click()`);
eq("E. table view rows", await js(`document.querySelectorAll("#lim-tbl tbody tr").length`), 16);
await js(`(() => { const s = document.querySelector('.lim-row[data-len="13"] .sg.wrong'), b = s.getBoundingClientRect(); s.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: b.left + 2, clientY: b.top + 4 })); })()`);
ok("E. hover tooltip on a bar", /13-bit burst, with interleaving: 240 of 400 silent/.test(await js(`document.querySelector("#lim-tip").textContent`)), await js(`document.querySelector("#lim-tip").textContent`));

// ------------------------------------------------------------------ F. animation, Replay, leaving, reduced motion, phone
await open("#/how", 1500);
await js(`(() => { const h = document.querySelector("#sc-host"); scrollTo(0, h.getBoundingClientRect().top + scrollY - 90); })()`);
const t0 = Date.now(); await sleep(700);
const early = await J(`JSON.stringify({ stat: document.querySelector('.sc-blk[data-id="DEC0"] .sc-stat').textContent, op: getComputedStyle(document.querySelector('.sc-blk[data-id="DEC3"]')).opacity })`);
ok("F. animation: decoders not shown yet at 0.7 s", Number(early.op) < 0.5 && early.stat === "", JSON.stringify(early));
let doneAt = 0;
for (let i = 0; i < 100 && !doneAt; i++) { if (await js(`document.querySelector('.sc-blk[data-id="DEC0"] .sc-stat').textContent !== ""`)) doneAt = Date.now() - t0; else await sleep(100); }
ok("F. animation ends in the finished state after about 6 s", doneAt > 4500 && doneAt < 7500, `${doneAt} ms`);
await sleep(1200);
const finStats = await js(`[...document.querySelectorAll(".sc-stat")].map(s => s.textContent).join("|")`);
eq("F. after the animation: same values as the finished view", finStats, FIN_STATS);
await js(`document.querySelector("#sc-replay").click()`); await sleep(400);
eq("F. Replay starts again (values cleared)", await js(`document.querySelector('.sc-blk[data-id="DEC0"] .sc-stat').textContent`), "");
const r0 = Date.now(); let rDone = 0;
for (let i = 0; i < 120 && !rDone; i++) { if (await js(`document.querySelector('.sc-blk[data-id="DEC3"] .sc-stat').textContent !== ""`)) rDone = Date.now() - r0; else await sleep(100); }
ok("F. Replay finishes in about 6 s", rDone > 4000 && rDone < 8000, `${rDone} ms`);
await sleep(800);
eq("F. Replay ends in the same finished state", await js(`[...document.querySelectorAll(".sc-stat")].map(s => s.textContent).join("|")`), finStats);
await js(`document.querySelector("#sc-replay").click()`); await sleep(1200);
await js(`location.hash = "#/demo"`); await sleep(2500);
ok("F. leaving mid-animation: Demo page shown", await js(`!!document.querySelector(".demo")`));
await js(`location.hash = "#/how"`); await sleep(1500);
ok("F. coming back: page works", await js(`!!document.querySelector("#schem")`));
// chapters animate on scroll and end finished
await js(`(() => { const a = document.querySelector("#ch-5"); scrollTo(0, a.getBoundingClientRect().top + scrollY - 100); })()`); await sleep(4500);
ok("F. chapter 5 animated on scroll ends with the bits flipped back", await js(`document.querySelectorAll('#ch-5 .b.fixed').length === 4`));

await reduce(true);
await open("#/how", 600);
await js(`(() => { const h = document.querySelector("#sc-host"); scrollTo(0, h.getBoundingClientRect().top + scrollY - 90); })()`); await sleep(200);
eq("F. reduced motion: finished schematic at once", await js(`[...document.querySelectorAll(".sc-stat")].map(s => s.textContent).join("|")`), finStats);
ok("F. reduced motion: chapters finished at once", await js(`document.querySelectorAll('#ch-5 .b.fixed').length === 4 && document.querySelectorAll('#ch-1 .b.hit').length === 4`));
ok("F. reduced motion: every block fully visible", await js(`[...document.querySelectorAll(".sc-blk")].every(g => getComputedStyle(g).opacity === "1")`));
await reduce(false);

await size(390, 844);
await open("#/how?fin=1", 1000);
const ph = await J(`JSON.stringify({ tall: BEHOW.schem().state().tall, vb: document.querySelector("#schem").getAttribute("viewBox"), sw: document.documentElement.scrollWidth, w: innerWidth })`);
ok("F. phone: the schematic is drawn top to bottom", ph.tall && ph.vb === "0 0 690 1300", JSON.stringify(ph));
ok("F. phone: no sideways scrolling", ph.sw <= ph.w, JSON.stringify(ph));
await js(`(() => { const h = document.querySelector("#sc-host"); scrollTo(0, h.getBoundingClientRect().top + scrollY - 90); })()`); await sleep(300);
await shot("F-phone-schematic");
await open("#/how?blk=DEC0", 900); await shot("F-phone-dec0");
ok("F. phone: inside view fits", await js(`document.documentElement.scrollWidth <= innerWidth`));
await size(1280, 800);

// ------------------------------------------------------------------ G. no raw HTML tag visible as text, on any page
const TAGRX = `/<\\/?[a-zA-Z][a-zA-Z0-9]*(\\s[^<>]*)?>/`;
const states = ["#/welcome", "#/demo", ...[0, 1, 2, 3].map(k => "#/demo?ex=" + k + "&run=1"), "#/demo?ex=3&ht=7.0",
  "#/hardware", "#/how?fin=1", ...["data_in", "ENC0", "IL", "error_mask", "FI", "DIL", "DEC0", "DEC3", "ORC", "ORU", "data_out", "corrected", "uncorrectable"].map(b => "#/how?blk=" + b), "#/pipeline"];
const rawHits = [];
for (const h of states) {
  await open(h, 1200);
  const hit = await js(`(() => { const t = document.body.innerText + " " + [...document.querySelectorAll("svg text")].map(e => e.textContent).join(" ");
    document.querySelectorAll("#rv-more, #sc-more, #lim-tbl-b").forEach(b => b.click());
    const t2 = document.body.innerText; const m = (t + " " + t2).match(${TAGRX}); return m ? m[0] : ""; })()`);
  if (hit) rawHits.push(`${h}: ${hit}`);
}
eq(`G. no raw HTML tag visible on ${states.length} page states`, rawHits, []);

eq("console errors and warnings", problems, []);

ws.close(); chrome.kill();
try { rmSync(prof, { recursive: true, force: true }); } catch {}
const txt = ["HOW IT WORKS CHECK (dashboard/verify/how/run_how_check.mjs, headless Chrome)", "", ...out, "", ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`].join("\n") + "\n";
writeFileSync(join(here, "how_check_result.txt"), txt);
process.stdout.write(txt.split("\n").slice(-30).join("\n") + "\n");
process.exit(fails.length ? 1 : 0);
