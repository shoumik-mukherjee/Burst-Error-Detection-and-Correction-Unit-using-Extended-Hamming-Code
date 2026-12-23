// dashboard/verify/holo/run_twin_check.mjs -- the 3D twin on the Demo page (js/holo.js) and the Demo layout around it:
//  A. turning: setView at many angles and real mouse drags never move the board's centre on the screen (within 0.5 px);
//     a horizontal drag changes only the yaw, a vertical drag only the tilt; a long vertical drag shows the underside
//  B. arrow keys (canvas focused) turn by 15 degrees; Home and the Reset view button go back to the start view
//  C. a click without a drag is still Skip during a replay; the canvas has touch-action pan-y (phone scrolling)
//  D. hidden lines: with the top toward the viewer, the underside parts change no pixel; with the underside toward the
//     viewer they do (depth buffer present)
//  E. the projector circle is wholly inside the hologram box, above the caption and the box's faded lower edge, at every
//     angle and at 6 window sizes
//  F. "Show details" and "All results" never overlap, sampled every frame through the result's reveal, at 6 sizes
//  G. off screen: no frame is drawn, and a replay still ends (the written result comes); reduced motion: no idle spin
//  H. auto-spin: the angle grows by itself when idle (0.13 rad/s, the direction of e479631), the centre stays put; a drag
//     stops it (also while the button is held still); it starts again about 2 s after the release from the same angle and
//     tilt, with no jump (every frame's step checked); arrow keys and Reset view the same; after a replay it spins on and
//     Replay still works
// Writes twin_check_result.txt next to this file. Exit code 1 on any failure.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const INDEX = pathToFileURL(join(here, "..", "..", "index.html")).href;
const fails = []; let checks = 0; const log = [];
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const SIZES = [[1280, 650], [1280, 800], [1366, 768], [1536, 864], [1920, 1080], [390, 844]];

const prof = mkdtempSync(join(tmpdir(), "twincheck-")), port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`,
  "--no-first-run", "--enable-webgl", "--ignore-gpu-blocklist", "about:blank"], { stdio: "ignore" });
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(), problems = [];
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(e.slice(0, 80) + ": " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const J = async (e) => JSON.parse(await js(`JSON.stringify(${e})`));
await send("Runtime.enable"); await send("Page.enable");
const size = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const open = async (hash, wait = 2500) => { await send("Page.navigate", { url: "about:blank" }); await sleep(150); await send("Page.navigate", { url: INDEX + hash }); await sleep(wait); };
const V = () => J(`BEDEMO.holo().view()`);
const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
async function dragBy(x, y, dx, dy, steps = 12) {
  await mouse("mousePressed", x, y); for (let i = 1; i <= steps; i++) { await mouse("mouseMoved", x + dx * i / steps, y + dy * i / steps); await sleep(16); }
  await mouse("mouseReleased", x + dx, y + dy, 0); await sleep(120);
}
const key = async (k, code) => { await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: code || k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36 }[k] });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: code || k }); await sleep(80); };
const near = (a, b, e) => Math.abs(a - b) <= e;

// ------------------------------------------------------------------ A. turning about a fixed centre
await size(1280, 800);
await open("#/demo?ex=3&sim=1", 3500);
ok("A. the twin is formed (state idle) and drawing with a depth buffer", await js(`BEDEMO.holo()._debug().state === "idle" && BEDEMO.holo()._debug().depthBits >= 16`), await js(`JSON.stringify(BEDEMO.holo()._debug())`));
await js(`BEDEMO.holo().setView(0, 0)`); await sleep(500);
const c0 = (await V()).screen;
let worst = 0;
for (const yaw of [-2.8, -1.6, -0.35, 0, 0.9, 2.2, 3.1]) for (const tilt of [-1.2, -0.5, 0, 0.6, 1.4, 2.6, 3.14159, -2.4]) {
  await js(`BEDEMO.holo().setView(${yaw}, ${tilt})`); await sleep(40);
  const v = await V(); worst = Math.max(worst, Math.hypot(v.screen[0] - c0[0], v.screen[1] - c0[1]), Math.hypot(v.centre[0], v.centre[1] - 3.4, v.centre[2]));
}
ok(`A. setView at 56 angles: the centre stays on one screen point (worst ${worst.toFixed(3)} px)`, worst <= 0.5);
// real drags on the canvas
const box = await J(`(() => { const r = document.querySelector("#d-holo canvas").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
const mx = box[0] + box[2] * 0.5, my = box[1] + box[3] * 0.45;
await js(`BEDEMO.holo().setView(0, 0)`); await sleep(100);
let v0 = await V(); await dragBy(mx, my, 120, 0); let v1 = await V();
ok("A. a horizontal drag turns the board (yaw) and does not tilt it", near(v1.yaw - v0.yaw, 1.2, 0.05) && near(v1.tilt, v0.tilt, 1e-9), `yaw ${v0.yaw} -> ${v1.yaw}, tilt ${v0.tilt} -> ${v1.tilt}`);
ok("A. after a horizontal drag the centre is where it was (0.5 px)", Math.hypot(v1.screen[0] - c0[0], v1.screen[1] - c0[1]) <= 0.5, JSON.stringify([c0, v1.screen]));
v0 = v1; await dragBy(mx, my, 0, 70); v1 = await V();
ok("A. a vertical drag tilts the board and does not turn it", near(v1.tilt - v0.tilt, 0.7, 0.05) && near(v1.yaw, v0.yaw, 1e-9), `tilt ${v0.tilt} -> ${v1.tilt}`);
ok("A. after a vertical drag the centre is where it was (0.5 px)", Math.hypot(v1.screen[0] - c0[0], v1.screen[1] - c0[1]) <= 0.5, JSON.stringify([c0, v1.screen]));
const top0 = await J(`(() => { const r = document.querySelector("#d-holo").getBoundingClientRect(); return r.top + scrollY; })()`);
await dragBy(mx, my, 0, 260, 20); v1 = await V();
ok("A. a long vertical drag shows the underside (top face turned away from the camera)", v1.facing < -0.3, `facing ${v1.facing}, tilt ${v1.tilt}`);
ok("A. after the long drag the centre is still where it was (0.5 px)", Math.hypot(v1.screen[0] - c0[0], v1.screen[1] - c0[1]) <= 0.5);
ok("A. no drift: the hologram box did not move on the page while dragging", near(await J(`document.querySelector("#d-holo").getBoundingClientRect().top + scrollY`), top0, 0.5));
await sleep(1200); const v2 = await V();
ok("A. after the user turns it, the board stays put (no spin within 1.2 s of the release; it resumes after 2 s, see H)", near(v2.yaw, v1.yaw, 1e-9) && near(v2.tilt, v1.tilt, 1e-9));

// ------------------------------------------------------------------ B. keys and Reset view
await js(`document.querySelector("#d-holo canvas").focus()`);
ok("B. the canvas takes the keyboard focus", await js(`document.activeElement === document.querySelector("#d-holo canvas")`));
await js(`BEDEMO.holo().setView(0, 0)`);
await js(`document.querySelector("#d-holo canvas").focus()`);
await key("ArrowRight"); v1 = await V();
ok("B. ArrowRight turns the board 15 degrees", near(v1.yaw, Math.PI / 12, 1e-6), v1.yaw);
await key("ArrowLeft"); await key("ArrowLeft"); v1 = await V();
ok("B. ArrowLeft turns it back the other way", near(v1.yaw, -Math.PI / 12, 1e-6), v1.yaw);
await key("ArrowDown"); await key("ArrowDown"); v1 = await V();
ok("B. ArrowDown tilts it 2 x 15 degrees", near(v1.tilt, Math.PI / 6, 1e-6), v1.tilt);
await key("ArrowUp"); v1 = await V();
ok("B. ArrowUp tilts it back", near(v1.tilt, Math.PI / 12, 1e-6), v1.tilt);
ok("B. arrow keys do not scroll the page", await js(`scrollY`) === 0);
await key("Home"); v1 = await V();
ok("B. Home goes back to the start view", near(v1.yaw, -0.35, 1e-9) && near(v1.tilt, 0, 1e-9), JSON.stringify([v1.yaw, v1.tilt]));
ok("B. the Reset view button is shown while the board is there", await js(`!document.querySelector("#d-view").hidden && document.querySelector("#d-view").getBoundingClientRect().width > 0`));
await js(`BEDEMO.holo().setView(2.1, -2.7)`);
await js(`document.querySelector("#d-view").click()`); await sleep(60); v1 = await V();
ok("B. Reset view goes back to the start view (yaw -0.35, tilt 0)", near(v1.yaw, -0.35, 1e-9) && near(v1.tilt, 0, 1e-9), JSON.stringify([v1.yaw, v1.tilt]));
ok("B. Reset view keeps the centre on its screen point", Math.hypot(v1.screen[0] - c0[0], v1.screen[1] - c0[1]) <= 0.5);
const fb = await J(`["#d-view", "#d-skip", "#d-replay"].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })`);
ok("B. Reset view does not cover the captions of the hologram foot", await js(`(() => { const b = document.querySelector("#d-view").getBoundingClientRect(); return [...document.querySelectorAll(".holo-foot p")].every(p => { const r = p.getBoundingClientRect(); return r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom; }); })()`), JSON.stringify(fb));

// ------------------------------------------------------------------ C. click = Skip, touch-action
ok("C. the canvas leaves vertical swipes to the page (touch-action: pan-y)", await js(`getComputedStyle(document.querySelector("#d-holo canvas")).touchAction`) === "pan-y");
await js(`document.querySelector("#d-ok").click()`); await sleep(700);
ok("C. a run starts a replay", await js(`BEDEMO.holo().state()`) === "play");
await dragBy(mx, my, 80, 0);
ok("C. a drag during a replay does not skip it", await js(`BEDEMO.holo().state()`) === "play");
await mouse("mousePressed", mx, my); await mouse("mouseReleased", mx, my, 0); await sleep(400);
ok("C. a click without a drag still skips the replay", await js(`BEDEMO.holo().state()`) === "done");
ok("C. the written result is shown after the skip", await js(`!!document.querySelector("#reveal:not([hidden]) #rv-hw")`) || await js(`!!document.querySelector("#rv-hw")`));

// ------------------------------------------------------------------ D. hidden lines
// the top turned straight toward the camera (at a low angle the camera rightly sees under the front edge)
let tiltUp = null;
for (const tl of [1.2217, -1.2217]) { await js(`BEDEMO.holo().setView(0, ${tl})`); await sleep(50); if ((await V()).facing > 0.98) tiltUp = tl; }
ok("D. there is a view with the top straight toward the camera", tiltUp !== null);
await js(`BEDEMO.holo().setView(0, ${tiltUp})`); await sleep(400);
const PT = await js(`performance.now() + 50`);
let p1 = await J(`BEDEMO.holo()._probe("BR2", false, ${PT})`), p2 = await J(`BEDEMO.holo()._probe("BR2", true, ${PT})`);
ok("D. top toward the viewer: the underside parts (under the switches) change no pixel", p1.sum === p2.sum && p1.sum > 0, JSON.stringify([p1, p2]));
p1 = await J(`BEDEMO.holo()._probe("BC1", false, ${PT})`); p2 = await J(`BEDEMO.holo()._probe("BC1", true, ${PT})`);
ok("D. top toward the viewer: the underside capacitors change no pixel", p1.sum === p2.sum, JSON.stringify([p1, p2]));
await js(`BEDEMO.holo().setView(0, Math.PI + 0.4)`); await sleep(400);
p1 = await J(`BEDEMO.holo()._probe("BR2", false, ${PT})`); p2 = await J(`BEDEMO.holo()._probe("BR2", true, ${PT})`);
ok("D. underside toward the viewer: the underside parts are drawn", p1.sum > p2.sum * 1.05, JSON.stringify([p1, p2]));
const dbg = await J(`BEDEMO.holo()._debug()`);
log.push(`model: ${dbg.tris} triangles, ${dbg.lines} outline segments (${dbg.topTris} / ${dbg.topLines} on the top side), ${dbg.joints} solder joints, underside parts: ${dbg.bottom.join(" ")}`);
ok("D. the model has an underside (standoffs, parts, solder joints)", dbg.bottom.includes("SO1") && dbg.bottom.includes("BJ") && dbg.joints > 100, JSON.stringify(dbg.bottom));

// ------------------------------------------------------------------ E. projector circle inside the box, above the caption
for (const [w, h] of SIZES) {
  await size(w, h); await open("#/demo?ex=3&sim=1", 3000);
  let bad = [];
  for (const [yaw, tilt] of [[-0.35, 0], [0, 0], [1.57, 0], [3.14, 0], [0, 1.4], [0, -1.2], [0, 3.14], [0.7, 2.3]]) {
    await js(`BEDEMO.holo().setView(${yaw}, ${tilt})`); await sleep(250);         // the distance eases in 0.2 s
    await js(`BEDEMO.holo().setView(${yaw}, ${tilt})`); await sleep(400);
    const v = await V(); const [W, H] = v.box, [x0, y0, x1, y1] = v.rim;
    const fadeTop = H * 0.92;                                                        // css/holo.css mask: the last 8 % fades out
    const capTop = await js(`(() => { const c = document.querySelector("#d-holo .holo-cap"), b = document.querySelector("#d-holo").getBoundingClientRect(); if (!c) return null; const r = c.getBoundingClientRect(); return r.height ? r.top - b.top : null; })()`);
    if (x0 < 0 || x1 > W || y0 < 0 || y1 > fadeTop || (capTop !== null && y1 > capTop)) bad.push(`(${yaw},${tilt}) rim ${[x0, y0, x1, y1].map(Math.round)} box ${Math.round(W)}x${Math.round(H)} cap ${capTop && Math.round(capTop)}`);
  }
  ok(`E. ${w}x${h}: the projector circle is wholly visible at 8 angles (inside the box, above its faded edge and the caption)`, bad.length === 0, bad.join("; "));
}

// ------------------------------------------------------------------ F. Show details / All results never overlap
for (const [w, h] of SIZES) {
  await size(w, h); await open("#/demo?ex=1&sim=1", 2500);
  await js(`document.querySelector("#d-ok").click()`); await sleep(400);
  await js(`document.querySelector("#d-skip").click()`);
  const r = JSON.parse(await js(`(async () => { let n = 0, worst = 0, seen = 0; const t0 = performance.now();
    while (performance.now() - t0 < 2600) { await new Promise(q => requestAnimationFrame(q)); n++;
      const a = document.querySelector("#rv-more"), b = document.querySelector("#rv-hw"); if (!a || !b) continue;
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); if (!p.width || !q.width) continue; seen++;
      const ix = Math.min(p.right, q.right) - Math.max(p.left, q.left), iy = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (ix > 0.5 && iy > 0.5) worst = Math.max(worst, ix * iy); }
    return JSON.stringify({ n, seen, worst }); })()`));
  ok(`F. ${w}x${h}: "Show details" and "All results" never overlap (${r.seen} frames of the reveal sampled)`, r.seen > 10 && r.worst === 0, JSON.stringify(r));
}

// ------------------------------------------------------------------ H. auto-spin
const SPIN = 0.13;
// yaw every animation frame for ms: [time since start (ms, wall clock), yaw, spinV, timestamp of the frame that set this yaw (ms)]
const track = (ms) => js(`(async () => { const o = [], t0 = performance.now(); while (performance.now() - t0 < ${ms}) {
  await new Promise(q => requestAnimationFrame(q)); const d = BEDEMO.holo()._debug(); o.push([performance.now() - t0, d.yaw, d.spinV, d.frameAt]); } return o; })()`);
const unwrap = (a) => { let d = a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
// largest step between frames, relative to the full speed over that frame's time (<= 1 means: never faster than SPIN).
// The time is the drawn frame's own timestamp: performance.now() inside a callback jitters by 1-2 ms against it, which
// read as 1.06 to 1.14 on a perfectly even spin. wall: the whole turn against the wall clock, independent of the page's timestamps
const steps = (tr) => { let worst = 0, back = 0; for (let i = 1; i < tr.length; i++) { const dy = unwrap(tr[i][1] - tr[i - 1][1]), dt = (tr[i][3] - tr[i - 1][3]) / 1000;
  if (dy < -1e-9) back++; worst = Math.max(worst, Math.abs(dy) / Math.max(1e-3, Math.min(0.1, dt) * SPIN)); } 
  let sum = 0; for (let i = 1; i < tr.length; i++) sum += unwrap(tr[i][1] - tr[i - 1][1]);
  return { worst, back, wall: sum / ((tr[tr.length - 1][0] - tr[0][0]) / 1000 * SPIN) }; };
await size(1280, 800); await open("#/demo?ex=3&sim=1", 3500);
let h0 = await V(); await sleep(1000); let h1 = await V();
const rate = unwrap(h1.yaw - h0.yaw);
ok("H. idle: the board turns by itself, in the direction of e479631 (yaw grows), about 0.13 rad/s", rate > 0.09 && rate < 0.17 && near(h1.tilt, h0.tilt, 1e-9), `yaw ${h0.yaw} -> ${h1.yaw} in 1 s`);
let tr = await track(1500), cs = [];
for (let i = 0; i < 6; i++) { cs.push((await V()).screen); await sleep(120); }
const cWorst = Math.max(...cs.map(c => Math.hypot(c[0] - cs[0][0], c[1] - cs[0][1])));
ok(`H. idle spin: the centre stays on one screen point (worst ${cWorst.toFixed(3)} px over 6 samples)`, cWorst <= 0.5, JSON.stringify(cs));
let st = steps(tr);
ok("H. idle spin: steady, never backwards, never faster than 0.13 rad/s (each frame)", st.back === 0 && st.worst <= 1.05 && st.wall <= 1.05 && tr.length > 30, JSON.stringify({ ...st, frames: tr.length }));
// a drag: stops at once, also while the button is held still
const hb = await J(`(() => { const r = document.querySelector("#d-holo canvas").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
const hx0 = hb[0] + hb[2] * 0.5, hy0 = hb[1] + hb[3] * 0.45;
await mouse("mousePressed", hx0, hy0);
for (let i = 1; i <= 10; i++) { await mouse("mouseMoved", hx0 + 6 * i, hy0 + 3 * i); await sleep(16); }
const dHeld0 = await J(`BEDEMO.holo()._debug()`); await sleep(2600); const dHeld1 = await J(`BEDEMO.holo()._debug()`);
ok("H. during a drag (button held, 2.6 s) the spin is stopped: the board stays where the user put it", near(dHeld0.yaw, dHeld1.yaw, 1e-9) && near(dHeld0.tilt, dHeld1.tilt, 1e-9) && dHeld1.spinV === 0, JSON.stringify([dHeld0.yaw, dHeld1.yaw]));
await mouse("mouseReleased", hx0 + 60, hy0 + 30, 0);
const rel = await J(`BEDEMO.holo()._debug()`);
ok("H. the drag turned and tilted the board (the board followed the pointer)", Math.abs(unwrap(rel.yaw - h1.yaw)) > 0.3 && Math.abs(rel.tilt) > 0.2, JSON.stringify([h1.yaw, rel.yaw, rel.tilt]));
tr = await track(4500);
const firstMove = tr.find(r => Math.abs(unwrap(r[1] - rel.yaw)) > 1e-9);
ok("H. after the release: still for about 2 s, then the spin starts again (between 1.9 and 2.6 s)", !!firstMove && firstMove[0] >= 1900 && firstMove[0] <= 2600, firstMove ? firstMove[0].toFixed(0) + " ms" : "never moved");
st = steps(tr);
const firstStep = firstMove ? Math.abs(unwrap(firstMove[1] - rel.yaw)) : 1;
ok("H. the restart has no jump: it starts from the angle left by the user, the first step is tiny, and no frame steps faster than 0.13 rad/s", st.back === 0 && st.worst <= 1.05 && st.wall <= 1.05 && firstStep < 0.002, JSON.stringify({ ...st, firstStep }));
ok("H. the restart eases up to full speed (0.13 rad/s)", tr.some(r => r[2] > 0 && r[2] < SPIN * 0.5) && near(tr[tr.length - 1][2], SPIN, 1e-9), JSON.stringify(tr.filter((r, i) => i % 40 === 0).map(r => r[2].toFixed(3))));
const aft = await J(`BEDEMO.holo()._debug()`);
ok("H. the spin keeps the tilt the user left", near(aft.tilt, rel.tilt, 1e-9) && unwrap(aft.yaw - rel.yaw) > 0.05, JSON.stringify([rel.tilt, aft.tilt, rel.yaw, aft.yaw]));
const hc = (await V()).screen; await sleep(300); const hc2 = (await V()).screen;
ok("H. spinning while tilted: the centre stays on one screen point", Math.hypot(hc[0] - hc2[0], hc[1] - hc2[1]) <= 0.5, JSON.stringify([hc, hc2]));
// arrow key: stops it, then the same restart
await js(`document.querySelector("#d-holo canvas").focus()`);
await key("ArrowRight"); const k0 = await J(`BEDEMO.holo()._debug()`); await sleep(1200); const k1 = await J(`BEDEMO.holo()._debug()`);
ok("H. an arrow key stops the spin (still 1.2 s later)", near(k0.yaw, k1.yaw, 1e-9) && k1.spinV === 0, JSON.stringify([k0.yaw, k1.yaw]));
await sleep(2300); const k2 = await J(`BEDEMO.holo()._debug()`);
ok("H. after an arrow key the spin starts again", unwrap(k2.yaw - k1.yaw) > 0.01 && near(k2.tilt, k1.tilt, 1e-9), JSON.stringify([k1.yaw, k2.yaw]));
// Reset view: the start view, then the spin continues from it
await js(`document.querySelector("#d-view").click()`); await sleep(60); const z0 = await J(`BEDEMO.holo()._debug()`);
ok("H. Reset view: the start angle and tilt (yaw -0.35, tilt 0)", near(z0.yaw, -0.35, 1e-9) && near(z0.tilt, 0, 1e-9), JSON.stringify([z0.yaw, z0.tilt]));
tr = await track(4000); st = steps(tr);
const z1 = tr[tr.length - 1];
ok("H. after Reset view the spin continues from the start view, with no jump", unwrap(z1[1] - -0.35) > 0.05 && st.back === 0 && st.worst <= 1.05 && st.wall <= 1.05 && Math.abs(unwrap(tr.find(r => Math.abs(unwrap(r[1] + 0.35)) > 1e-9)[1] + 0.35)) < 0.002, JSON.stringify({ end: z1[1], ...st }));
// a replay: the front view while it runs, the answer, then the spin goes on and Replay still works
await js(`document.querySelector("#d-ok").click()`); await sleep(1000);
ok("H. a run starts the replay while spinning", await js(`BEDEMO.holo().state()`) === "play");
await sleep(9500);
const e0 = await J(`BEDEMO.holo()._debug()`);
ok("H. after the replay: the answer is shown and the board is at the front view", e0.state === "done" && near(e0.yaw, 0, 1e-9) && near(e0.tilt, 0, 1e-9) && await js(`!!document.querySelector("#rv-hw")`) && await js(`document.querySelector("#d-holo .holo-result").dataset.on === "1"`), JSON.stringify([e0.state, e0.yaw, e0.tilt]));
await sleep(3500); const e1 = await J(`BEDEMO.holo()._debug()`);
ok("H. after the replay the board spins again (answer still shown)", e1.state === "done" && unwrap(e1.yaw - e0.yaw) > 0.02 && await js(`document.querySelector("#d-holo .holo-result").dataset.on === "1"`) && await js(`getComputedStyle(document.querySelector("#d-holo .holo-result")).opacity`) === "1", JSON.stringify([e0.yaw, e1.yaw]));
await js(`document.querySelector("#d-replay").click()`); await sleep(400);
ok("H. Replay works while the board spins", await js(`BEDEMO.holo().state()`) === "play");

// ------------------------------------------------------------------ G. off screen, reduced motion
await size(1280, 800); await open("#/demo?ex=2&sim=1", 3000);
await js(`document.querySelector("#d-ok").click()`); await sleep(300);
// a spacer below the page (this check only) so the hologram can leave the window at any size
await js(`document.body.insertAdjacentHTML("beforeend", '<div id="tw-spacer" style="height:3000px"></div>'), scrollTo(0, document.body.scrollHeight)`); await sleep(600);
const d0 = (await V()).drawn; await sleep(1500); const vOff = await V();
ok("G. off screen: no frame is drawn", vOff.onScreen === false && vOff.drawn === d0, JSON.stringify({ d0, d1: vOff.drawn, on: vOff.onScreen }));
await sleep(9000);
ok("G. off screen: the replay still ends and the written result is shown", await js(`BEDEMO.holo().state()`) === "done" && await js(`!!document.querySelector("#rv-hw")`), await js(`BEDEMO.holo().state()`));
await js(`scrollTo(0, 0), document.querySelector("#tw-spacer").remove()`); await sleep(600); const d2 = (await V()).drawn; await sleep(500);
ok("G. back on screen: drawing again", (await V()).drawn > d2);
// a hidden tab (document.hidden set by this check, then the browser's own event): nothing drawn, no turn; then it goes on
const hide = (on) => js(`Object.defineProperty(document, "hidden", { configurable: true, get: () => ${on} }), document.dispatchEvent(new Event("visibilitychange")), 1`);
await open("#/demo?ex=3&sim=1", 3000);
await hide(true); await sleep(200); const t0 = await V(); await sleep(1500); const t1 = await V();
ok("G. hidden tab: no frame is drawn and the board does not turn", t1.drawn === t0.drawn && near(t1.yaw, t0.yaw, 1e-9), JSON.stringify([t0.drawn, t1.drawn, t0.yaw, t1.yaw]));
await hide(false); await sleep(60); const t2 = await V(); await sleep(800); const t3 = await V();
ok("G. tab shown again: the spin goes on from the same angle, with no jump", t3.drawn > t2.drawn && Math.abs(unwrap(t2.yaw - t1.yaw)) < 0.03 && unwrap(t3.yaw - t2.yaw) > 0.03, JSON.stringify([t1.yaw, t2.yaw, t3.yaw]));
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await open("#/demo?ex=3&sim=1", 2500);
const r0 = await V(); await sleep(1500); const r1 = await V();
ok("G. reduced motion: the board does not spin by itself", near(r0.yaw, r1.yaw, 1e-9), JSON.stringify([r0.yaw, r1.yaw]));
await js(`BEDEMO.holo().setView(1.0, 0.5)`); const r2 = await V();
ok("G. reduced motion: the board can still be turned by the user, centre fixed", near(r2.yaw, 1.0, 1e-9) && Math.hypot(r2.screen[0] - r0.screen[0], r2.screen[1] - r0.screen[1]) <= 0.5);
await sleep(3000); const r3 = await V();
ok("G. reduced motion: no spin after the user's turn either (3 s later)", near(r3.yaw, 1.0, 1e-9) && near(r3.tilt, 0.5, 1e-9), JSON.stringify([r3.yaw, r3.tilt]));
await js(`document.querySelector("#d-ok").click()`); await sleep(1000); await js(`document.querySelector("#d-skip").click()`); await sleep(3500);
const r4 = await V(); await sleep(1500); const r5 = await V();
ok("G. reduced motion: no spin after a replay either", (await js(`BEDEMO.holo().state()`)) === "done" && near(r4.yaw, r5.yaw, 1e-9), JSON.stringify([r4.yaw, r5.yaw]));
await send("Emulation.setEmulatedMedia", { features: [] });

ok("console: no errors", problems.length === 0, problems.join(" | "));
ws.close(); chrome.kill();

const out = [`# twin_check_result.txt -- written by run_twin_check.mjs (${new Date().toISOString()}). Do not edit by hand.`, ...log, ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "twin_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
process.exit(fails.length ? 1 : 0);
