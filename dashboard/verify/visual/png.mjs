// dashboard/verify/visual/png.mjs -- decodes the PNG screenshots Chrome returns (8-bit RGB or RGBA, not interlaced)
// into { width, height, px(x, y) -> [r, g, b] }, so the checks can read real painted pixels. No libraries needed.
import { inflateSync } from "node:zlib";

export function decodePNG(buf) {
  let p = 8, width = 0, height = 0, ctype = 0, idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); ctype = data[9];
      if (data[8] !== 8 || (ctype !== 2 && ctype !== 6) || data[12] !== 0) throw new Error("png.mjs: only 8-bit RGB/RGBA, not interlaced");
    }
    if (type === "IDAT") idat.push(data);
    if (type === "IEND") break;
    p += 12 + len;
  }
  const bpp = ctype === 6 ? 4 : 3, stride = width * bpp, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0, b = y ? out[row - stride + x] : 0, c = x >= bpp && y ? out[row - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[row + x] = v & 255;
    }
  }
  return { width, height, px: (x, y) => { const i = y * stride + x * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}

// share of pixels inside a rect (device px) that differ by more than tol in some channel between two screenshots
export function diffShare(A, B, r, tol = 24) {
  let n = 0, d = 0;
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y)), x1 = Math.min(A.width, Math.ceil(r.x + r.w)), y1 = Math.min(A.height, Math.ceil(r.y + r.h));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    n++; const a = A.px(x, y), b = B.px(x, y);
    if (Math.abs(a[0] - b[0]) > tol || Math.abs(a[1] - b[1]) > tol || Math.abs(a[2] - b[2]) > tol) d++;
  }
  return n ? d / n : 0;
}
// number of differing pixels inside the rect
export function diffCount(A, B, r, tol = 24) {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y)), x1 = Math.min(A.width, Math.ceil(r.x + r.w)), y1 = Math.min(A.height, Math.ceil(r.y + r.h));
  return Math.round(diffShare(A, B, r, tol) * Math.max(0, x1 - x0) * Math.max(0, y1 - y0));
}
