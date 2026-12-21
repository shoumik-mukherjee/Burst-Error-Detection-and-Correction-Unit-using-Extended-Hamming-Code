// board/copy_reports.js -- copies the Vivado reports of board/build.tcl from board/build/ into dashboard/verify/board/,
// replaces the computer name on each report's "Host" line with <host> (the name is taken from that line itself, and
// every other place it appears in the file is replaced too; the count is printed), then runs
// dashboard/verify/shorten_paths.js (project folder -> <project>, nothing else changed; proof in path_note.txt).
// build.log is NOT copied whole (its header names the computer); only its message lines (ERROR / CRITICAL WARNING /
// WARNING) and their counts go to build_messages.txt.
// Run from anywhere after build.tcl: node board/copy_reports.js
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const src = path.join(__dirname, "build");
const dst = path.join(__dirname, "..", "dashboard", "verify", "board");
fs.mkdirSync(dst, { recursive: true });
const T = "burst_ecc_uart_top";
for (const f of [`${T}_utilization_synth.rpt`, `${T}_utilization_impl.rpt`, `${T}_timing_summary.rpt`, `${T}_drc.rpt`, `${T}_io.rpt`]) {
  let txt = fs.readFileSync(path.join(src, f), "utf8");
  const hm = /^\| Host\s*: (\S+) running/m.exec(txt);
  let n = 0;
  if (hm && hm[1] !== "<host>") { n = txt.split(hm[1]).length - 1; txt = txt.split(hm[1]).join("<host>"); }
  fs.writeFileSync(path.join(dst, f), txt);
  console.log(`copied ${f} (host name -> <host>: ${n} replaced)`);
}
const log = fs.readFileSync(path.join(src, "build.log"), "utf8").split(/\r?\n/);
const pick = (re) => log.filter((l) => re.test(l));
const err = pick(/^ERROR:/), crit = pick(/^CRITICAL WARNING:/), warn = pick(/^WARNING:/);
const done = log.some((l) => l.startsWith("BUILD DONE:"));
fs.writeFileSync(path.join(dst, "build_messages.txt"), [
  "# build_messages.txt -- written by board/copy_reports.js from board/build/build.log (Vivado 2026.1, board/build.tcl).",
  "# Only the message lines are copied; the log header (computer name) is left out.",
  `ERROR ${err.length}`, `CRITICAL WARNING ${crit.length}`, `WARNING ${warn.length}`,
  `bitstream written: ${done ? "yes (board/build/burst_ecc_uart.bit)" : "no"}`, "",
  ...err, ...crit, ...warn, ""].join("\n"));
console.log(`build_messages.txt: ERROR ${err.length}, CRITICAL WARNING ${crit.length}, WARNING ${warn.length}`);
execFileSync("node", [path.join(__dirname, "..", "dashboard", "verify", "shorten_paths.js")], { stdio: "inherit" });
