// dashboard/verify/holo/parts_table.mjs -- prints the hologram's board parts (BEHOLO.PARTS in js/holo.js) as a table:
// photo rectangle (px of the official top view, board outline 45,132 to 1550,1288), position on the 130 x 100 mm board,
// height used, how it is drawn, and what the photo cannot settle. Writes parts_table.txt next to this file.
// It reads the table from js/holo.js itself, so the document can never differ from what the hologram draws.
// usage: node parts_table.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "..", "js", "holo.js"), "utf8");
const win = {};
vm.runInNewContext(src, { window: win });
const { PARTS, PX } = win.BEHOLO;
const mm = (px, o, len, size) => ((px - o) / len * size);
const f = (v) => v.toFixed(0).padStart(4);
const pad = (s, n) => String(s).padEnd(n);
let out = `Hologram board parts (js/holo.js BEHOLO.PARTS), ${PARTS.length} entries, ${PARTS.filter(p => p.draw !== false).length} drawn\n`;
out += `Source: the official top-view photo of the EDGE Artix 7, board outline ${PX.x0},${PX.y0} to ${PX.x0 + PX.w},${PX.y0 + PX.h} px\n`;
out += `(${PX.w} x ${PX.h} px = 130 x 100 mm). Positions in mm from the back-left corner (x right, y toward the slide switches).\n`;
out += `Heights are not in the photo: they are the usual height of that package, rounded (1 unit = 10 mm).\n\n`;
out += pad("id", 6) + pad("part", 44) + "  x0   y0   x1   y1 mm  h(mm)  " + pad("how it is drawn", 62) + "unsure\n";
for (const p of PARTS) {
  const [a, b, c, d] = p.r;
  out += pad(p.id, 6) + pad(p.name, 44) + f(mm(a, PX.x0, PX.w, 130)) + " " + f(mm(b, PX.y0, PX.h, 100)) + " " + f(mm(c, PX.x0, PX.w, 130)) + " " + f(mm(d, PX.y0, PX.h, 100))
    + "    " + (p.h * 10).toFixed(1).padStart(5) + "  " + pad(p.draw === false ? "NOT DRAWN" : p.how, 62) + (p.unsure || "") + "\n";
}
out += "\nNegative or > 100 mm values: parts that stick out past the board edge in the photo (connectors, antennas).\n";
writeFileSync(join(here, "parts_table.txt"), out);
console.log(out);
