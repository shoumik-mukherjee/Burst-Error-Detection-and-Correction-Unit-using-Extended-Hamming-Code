// dashboard/verify/visual/run_visual_check.mjs -- checks what is really PAINTED, from screenshots of a visible Chrome
// window with the GPU on at 150% scaling (chrome_visible.mjs). The other checks read the page code; this one reads pixels.
//  S. How it works schematic: after each way of interrupting the animation (scrolling through it, Replay twice, leaving
//     the tab and coming back, hiding the browser tab mid-animation), every block must be painted: a screenshot with the
//     blocks hidden must differ from the normal one, inside each block, in at least as many pixels as the block's outline
//     is long (a painted 1.5 px outline alone gives about 2 per outline pixel at 150%; an invisible or nearly transparent
//     block gives about 0). After Replay the whole
//     drawing must be inside the window, below the top bar.
// Writes visual_check_result.txt next to this file. Exit code 1 on any failure. usage: node run_visual_check.mjs [shotDir]
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { start, sleep } from "./chrome_visible.mjs";
import { decodePNG, diffCount } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const shotDir = process.argv[2];
if (shotDir) mkdirSync(shotDir, { recursive: true });
const fails = []; let checks = 0; const lines = [];
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };

const c = await start();
const env = JSON.parse(await c.js(`JSON.stringify({ vp: [innerWidth, innerHeight], dpr: devicePixelRatio, gpu: (() => { const g = document.createElement("canvas").getContext("webgl"); const d = g && g.getExtension("WEBGL_debug_renderer_info"); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : "none"; })() })`));
lines.push(`window: page ${env.vp.join(" x ")} CSS px, scaling ${env.dpr * 100}%, GPU: ${env.gpu}`);
ok("visible window at 150%, GPU on", env.dpr === 1.5 && env.gpu !== "none" && !/swiftshader/i.test(env.gpu), JSON.stringify(env));
const fps = await c.js(`new Promise(r => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); })(); setTimeout(() => r(n), 2500); })`);
ok("the window paints (animation frames run)", fps >= 30, `${fps} frames in 1 s`);

// ------------------------------------------------------------------ S. schematic
const toStage = `(() => { const st = document.querySelector("#sc-host .sc-stage"), bar = document.querySelector(".bar").getBoundingClientRect().bottom;
  scrollTo(0, st.getBoundingClientRect().top + scrollY - bar - 10); return 1; })()`;
async function blocksPainted(tag) {
  await c.js(toStage); await sleep(500);
  const R = JSON.parse(await c.js(`JSON.stringify([...document.querySelectorAll(".sc-blk")].map(b => { const r = b.getBoundingClientRect(); return { id: b.dataset.id, x: r.left * devicePixelRatio, y: r.top * devicePixelRatio, w: r.width * devicePixelRatio, h: r.height * devicePixelRatio, inView: r.top >= 0 && r.bottom <= innerHeight }; }))`));
  const A = decodePNG(await c.shot(shotDir ? join(shotDir, `schem-${tag}.png`) : null));
  await c.js(`(() => { const s = document.createElement("style"); s.id = "vc-hide"; s.textContent = ".sc-blk { visibility: hidden !important; }"; document.head.appendChild(s); return 1; })()`); await sleep(250);
  const B = decodePNG(await c.shot());
  await c.js(`document.getElementById("vc-hide").remove(), 1`); await sleep(150);
  const weak = [];
  let low = Infinity;
  for (const r of R) { const n = diffCount(A, B, r), need = 2 * (r.w + r.h), k = n / need; low = Math.min(low, k);
    if (!r.inView || n < need) weak.push(`${r.id} ${r.inView ? `${n} px changed, needs ${Math.round(need)}` : "out of view"}`); }
  ok(`S. ${tag}: all ${R.length} blocks painted`, R.length === 18 && weak.length === 0, weak.join(", ") || `${R.length} blocks`);
  lines.push(`schematic, ${tag}: ${R.length - weak.length} of ${R.length} blocks painted (weakest block: ${low.toFixed(1)} x its outline length)`);
}
const settleWait = 7500;
// 1. open, scroll through the page while the animation runs
await c.nav("#/how", 1500);
for (let i = 0; i < 14; i++) { await c.js("scrollBy(0, 110), 1"); await sleep(110); }
await sleep(settleWait); await blocksPainted("scrolled-during-animation");
// 2. Replay twice quickly; the whole drawing must come into view
await c.js(`document.querySelector("#sc-replay").click(), 1`); await sleep(350);
await c.js(`document.querySelector("#sc-replay").click(), 1`); await sleep(1200);
const fit = JSON.parse(await c.js(`JSON.stringify((() => { const r = document.querySelector("#sc-host .sc-stage").getBoundingClientRect(), bar = document.querySelector(".bar").getBoundingClientRect().bottom; return { top: r.top, bottom: r.bottom, bar, h: innerHeight }; })())`));
ok("S. after Replay the whole drawing is in the window, below the bar", fit.top >= fit.bar - 1 && fit.bottom <= fit.h + 1, JSON.stringify(fit));
await sleep(settleWait); await blocksPainted("replay-twice");
// 3. leave for another tab of the dashboard mid-animation and come back
await c.js(`document.querySelector("#sc-replay").click(), 1`); await sleep(600);
await c.nav("#/pipeline", 800); await c.nav("#/how", 400);
for (let i = 0; i < 8; i++) { await c.js("scrollBy(0, 150), 1"); await sleep(100); }
await sleep(settleWait); await blocksPainted("left-and-returned");
// 4. hide the browser tab mid-animation (another tab in front), then show it again
await c.js(toStage); await c.js(`document.querySelector("#sc-replay").click(), 1`); await sleep(500);
const t = await c.send("Target.createTarget", { url: "about:blank" }); await sleep(2500);
await c.send("Target.closeTarget", { targetId: t.result.targetId }); await sleep(1500);
await blocksPainted("browser-tab-hidden");
ok("no console errors", c.problems.length === 0, c.problems.join(" | "));
c.close();

const out = [`# visual_check_result.txt -- written by run_visual_check.mjs (${new Date().toISOString()}). Do not edit by hand.`, ...lines, ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "visual_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
process.exit(fails.length ? 1 : 0);
