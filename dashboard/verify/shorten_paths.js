// dashboard/verify/shorten_paths.js -- replaces the absolute project folder in the copied Vivado logs and reports with
// "<project>", and nothing else. Run once from anywhere: node dashboard/verify/shorten_paths.js
// Proof that only the path changed, written to path_note.txt, for every file:
//   - the same number of lines, and every changed line equals the old line with the path replaced;
//   - every number in the file (all digit runs, in order), taken outside the path, is identical before and after.
// A second run finds nothing to replace and changes nothing.
const fs = require("fs"), path = require("path");
const here = __dirname;
const OLD = path.resolve(here, "..", "..").replace(/\\/g, "/");   // the project folder, as Vivado writes it (D:/...)
const NEW = "<project>";
const FILES = ["xsim_tb_burst.txt", "xsim_tb_hamming.txt", "wave/xsim_tb_wave.txt",
  "schematic/trace_data0_vivado_log.txt", "schematic/vivado_rtl_export_log.txt",
  "synth/burst_ecc_top_utilization_synth_xc7a50tftg256-1.rpt", "synth/hamming_enc_utilization_synth_xc7a50tftg256-1.rpt",
  "synth/hamming_dec_utilization_synth_xc7a50tftg256-1.rpt",
  "board/burst_ecc_uart_top_utilization_synth.rpt", "board/burst_ecc_uart_top_utilization_impl.rpt",
  "board/burst_ecc_uart_top_timing_summary.rpt", "board/burst_ecc_uart_top_drc.rpt", "board/burst_ecc_uart_top_io.rpt",
  "board/build_messages.txt"];
const nums = (s) => s.match(/\d+(\.\d+)?/g) || [];
const rows = []; let bad = 0;
for (const f of FILES) {
  const p = path.join(here, f), before = fs.readFileSync(p, "utf8");
  const n = before.split(OLD).length - 1;
  const after = before.split(OLD).join(NEW);
  const A = before.split("\n"), B = after.split("\n");
  let lineOk = A.length === B.length;
  for (let i = 0; lineOk && i < A.length; i++) if (A[i].split(OLD).join(NEW) !== B[i]) lineOk = false;
  const nA = nums(before.split(OLD).join(" ")), nB = nums(after.split(NEW).join(" "));
  const numOk = nA.length === nB.length && nA.every((x, i) => x === nB[i]);
  if (!lineOk || !numOk) bad++;
  if (n && lineOk && numOk) fs.writeFileSync(p, after);
  rows.push(`${f}: ${n} path${n === 1 ? "" : "s"} replaced; lines ${A.length} -> ${B.length}; numbers outside the path ${nA.length} -> ${nB.length}, ` +
    `${numOk ? "identical" : "DIFFERENT"}; every other character ${lineOk ? "identical" : "DIFFERENT"}`);
}
const prev = fs.existsSync(path.join(here, "path_note.txt")) ? fs.readFileSync(path.join(here, "path_note.txt"), "utf8") : "";
const total = rows.reduce((s, r) => s + Number(r.split(":")[1].trim().split(" ")[0]), 0);
if (total > 0 || !prev) {
  fs.writeFileSync(path.join(here, "path_note.txt"), [
    "# path_note.txt -- written by dashboard/verify/shorten_paths.js. Do not edit by hand.",
    "The copied Vivado logs and reports below are unchanged copies except for ONE edit: the absolute folder of the",
    "project (a path on the author's laptop) is shortened to <project>. No other character, line or number was changed.",
    "Checked per file: same line count; each changed line is the old line with only the path replaced; all numbers in",
    "the file (outside the path), in order, are identical before and after.",
    "", ...rows, "", `FILES ${FILES.length}`, `DIFFERENT ${bad}`, ""].join("\n"));
}
console.log(rows.join("\n") + `\nDIFFERENT ${bad}`);
process.exit(bad ? 1 : 0);
