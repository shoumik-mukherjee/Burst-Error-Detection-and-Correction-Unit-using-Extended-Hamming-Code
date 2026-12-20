// dashboard/verify/site/run_site_check.mjs -- whole-site checks:
//  A. the tabs are exactly Welcome, Demo, Hardware, How it works, Pipeline; an old #/guide link opens Welcome; no Guide code
//  B. no team names, USNs, mentor or credits line in any file of dashboard/ (pages, data, checks, copied logs)
//  C. nothing left from the old project (CNN, Basys, sparse, MNIST, ...) in the page files
// Writes site_check_result.txt next to this file. Exit code 1 on any failure.
import { spawn } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DASH = join(here, "..", "..");
const INDEX = pathToFileURL(join(DASH, "index.html")).href;
const fails = []; let checks = 0; const notes = [];
const ok = (name, cond, detail = "") => { checks++; if (!cond) fails.push(`FAIL ${name}${detail ? ": " + detail : ""}`); return cond; };
const files = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "vendor" || f === "fonts" ? [] : files(p)) : [p]; });
const ALL = files(DASH);
const PAGE = ALL.filter(f => /\.(js|css|html)$/.test(f) && !relative(DASH, f).startsWith("verify"));

// ------------------------------------------------------------------ B. names (this file is excluded: it holds the patterns)
// the team names and USN pattern live in names.local.txt next to this file (one regular expression per line, git-ignored,
// so they are not published); the generic words below stay here
const NAMES_FILE = join(here, "names.local.txt");
const LOCAL = existsSync(NAMES_FILE) ? readFileSync(NAMES_FILE, "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#")).map(l => new RegExp(l, "i")) : null;
if (!LOCAL) { console.log("name list not present (local only)"); notes.push("name list not present (local only): team names not checked"); }
const NAMES = [...(LOCAL || []), /mentor/i, /credits?\b/i, /g-credits/i];
const hits = [];
for (const f of ALL) {
  if (f === fileURLToPath(import.meta.url) || f === NAMES_FILE || f === join(here, "site_check_result.txt") || /\.(png|woff2?|vcd)$/.test(f)) continue;
  readFileSync(f, "utf8").split(/\r?\n/).forEach((l, i) => { for (const rx of NAMES) if (rx.test(l)) { hits.push(`${relative(DASH, f)}:${i + 1}: ${l.trim().slice(0, 120)}`); break; } });
}
ok(`B. no names, USNs, mentor or credits in dashboard/ (${ALL.length} files scanned)`, hits.length === 0, `${hits.length} lines:\n  ` + hits.slice(0, 40).join("\n  "));

// ------------------------------------------------------------------ C. old project words in the page files
const OLD = /\b(cnn|basys|sparse|mnist|conv[12]|xc7a35|2:4 sparsity|inference|pruned|seven.?seg)\b/i;
const old = [];
for (const f of PAGE) readFileSync(f, "utf8").split(/\r?\n/).forEach((l, i) => { if (OLD.test(l)) old.push(`${relative(DASH, f)}:${i + 1}`); });
ok(`C. nothing from the old project in the ${PAGE.length} page files`, old.length === 0, old.join(", "));
ok("A. no Guide code left (js/icons.js, pages.guide, #/guide links)", !ALL.some(f => /icons\.js$/.test(f)) && !PAGE.some(f => /pages\.guide|#\/guide|BEICONS/.test(readFileSync(f, "utf8"))));

// ------------------------------------------------------------------ A. tabs in the browser
const prof = mkdtempSync(join(tmpdir(), "sitecheck-")), port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let list = null;
for (let i = 0; i < 100 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r));
let id = 0; const pend = new Map(), problems = [];
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable"); await send("Page.enable");
await send("Page.navigate", { url: INDEX + "#/welcome" }); await sleep(1500);
const tabs = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll(".tabs a")].map(a => a.textContent.trim()))`));
ok("A. tabs", JSON.stringify(tabs) === JSON.stringify(["Welcome", "Demo", "Hardware", "How it works", "Pipeline"]), JSON.stringify(tabs));
await send("Page.navigate", { url: INDEX + "#/guide?step=3" }); await sleep(1500);
ok("A. an old #/guide link opens Welcome", await js(`!!document.querySelector(".page.welcome") && document.querySelector('.tabs a[aria-current="page"]').dataset.page === "welcome"`));
await js(`document.querySelector("#w-begin").click()`); await sleep(1500);
ok("A. Welcome's button opens the Demo", await js(`location.hash.startsWith("#/demo")`), await js("location.hash"));
const body = await js(`(async () => { let t = ""; for (const p of ["welcome", "demo", "hardware", "how", "pipeline"]) { location.hash = "#/" + p; await new Promise(r => setTimeout(r, 1300)); t += document.body.innerText + "\\n"; } return t; })()`);
ok("B. no name on any page as shown", !NAMES.some(rx => rx.test(body)));
ok("console: no errors", problems.length === 0, problems.join(" | "));
ws.close(); chrome.kill();

const out = [`# site_check_result.txt -- written by run_site_check.mjs (${new Date().toISOString()}). Do not edit by hand.`,
  `files scanned for names: ${ALL.length} (all of dashboard/ except vendor/ and fonts/); page files scanned for the old project: ${PAGE.length}`,
  ...notes, ...fails, "", `CHECKS ${checks}`, `FAILED ${fails.length}`];
writeFileSync(join(here, "site_check_result.txt"), out.join("\n") + "\n");
console.log(out.slice(1).join("\n"));
process.exit(fails.length ? 1 : 0);
