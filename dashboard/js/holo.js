// dashboard/js/holo.js -- the hologram on the Demo page (js/demo.js): a 3D digital twin of the EDGE Artix 7 board above a
// round projector, with the reference's cone, scan ring, glow, camera moves and glyph stream. Raw WebGL 1, classic script, file://.
//   window.BEHOLO.create(container, opts) -> { ok, form, play, skip, stop, pause, shown, state, on, destroy,
//                                              view, setView, resetView }
//     opts: reduce (reduced motion), freezeT (seconds: hold the replay at that time, screenshots only), freezeAngle
//   play(res): res is the object the Demo page shows (js/demo.js run()): { data_in, mask, len, start, verdict, r } where
//     r = BEECC.top(data_in, mask) (js/ecc.js). The hologram only READS these values; it never computes a code bit, a flag
//     or the verdict itself. The one fixed thing it knows is the wiring of rtl/interleaver.v (frame[4i+k] = cw_k[i]),
//     which it needs to draw the wires; the bit values on both ends of every wire come from res.
// SIMULATION: this is a slowed-down replay of a combinational design. The real logic has no clock and settles at once;
// the stage order is the signal path and the timing is only for viewing. BEHOLO.NOTE says so; the Demo page shows it
// above the hologram at all times (in the page flow, so it can never cover the replay).
// Replay (seconds, about 9): one part lit and one caption at a time, along the signal path (not the copper):
//   0 USB port U9 (data_in and error_mask fly in), 1.0 USB chip U10, 1.5 FPGA U1, 2.0-2.7 zoom in, the chip opens;
//   2.7 data_in, 3.1 the 4 encoders, 3.7 interleaver (frame_tx), 4.2 error_mask enters separately at the fault injector,
//   4.6 the burst hits the frame (pause, the exact bits in red), 5.9 deinterleaver spreads them, 6.5 the 4 decoders,
//   7.1 the verdict (in the caption); 7.9-8.4 zoom out, the answer card; the answer goes back FPGA -> U10 (8.4) -> U9
//   (8.9); 9.6 done.
// Camera: it fills the box with the board, follows the path U9 -> U10 -> U1 (a lasting trail marks it), opens the chip,
// and at the fault injector moves down to the error_mask and FI rows while the rows above dim and two shock rings spread
// from the flipped bits: the burst is the clearest moment. The answer card rises into place at the end.
// THE TWIN: solid parts (faces) with their outlines. Hidden lines are removed with the depth buffer: a depth-only pass of
// every face first, then the faces' tint and the outlines, so a line behind a part is not drawn. Drag (mouse or touch) or
// the arrow keys turn the board about its own fixed centre: sideways spins it, up and down tilts it, far enough to see
// the underside. The camera never pans: the centre stays on the same screen point, and the distance follows the turned
// board so it (and the projector circle under it) always fits the box. "Reset view" (the Demo page) goes back to the start.
// AUTO-SPIN: when nobody is turning it, the board spins slowly about the vertical axis through its centre (0.13 rad/s,
// the same direction and speed as the hologram of e479631), before and after a replay. A drag or a key stops the spin
// at once; SPIN_HOLD (2 s) after the last touch it starts again from that angle and tilt, its speed easing up from 0 over
// SPIN_RAMP (so the angle never jumps). During a replay the board holds the front view (the camera follows the signal).
// No spin with reduced motion or in frozen screenshots; nothing turns while the hologram is off screen or the tab hidden.
// Drawing stops while the hologram is off screen (the replay clock and its end still run, so the result still comes).
// Block positions show the signal order, not the silicon (the Demo page says so under the hologram). Verdict colours are read from the page's CSS (--v-corr,
// --v-det, --v-silent), so the hologram uses the same three colours as every page.
(function (root) {
  "use strict";

  // ------------------------------------------------------------------ constants
  const T_U10 = 1.0, T_FPGA = 1.5, T_BITS = 2.0, T_ZOOM = 2.7, T_DIN = 2.7, T_ENC = 3.1, T_IL = 3.7, T_MASK = 4.2, T_FI = 4.6,
        T_DIL = 5.9, T_DEC = 6.5, T_END = 7.1, T_OUT0 = 7.9, T_OUT1 = 8.4, T_BACK = 8.4, T_BACK2 = 8.9, T_ALL = 9.6;
  const LAUNCH = 0.5, FLY = 0.45;
  const NOTE = "Slowed-down replay. The real logic has no clock.";
  const COL = {
    mint: [0.55, 0.85, 0.74], silk: [0.93, 0.95, 0.93], gold: [0.84, 0.67, 0.28], goldHi: [0.95, 0.81, 0.45],
    alarm: [0.95, 0.58, 0.50], dim: [0.40, 0.62, 0.55],
    corr: [0.84, 0.67, 0.28], det: [0.36, 0.61, 0.84], silent: [0.95, 0.58, 0.50]       // replaced from the CSS in create()
  };
  // the three verdict colours from the page's CSS custom properties (css/app.css), as 0..1 RGB
  function cssColours() {
    try {
      const cs = getComputedStyle(document.documentElement), probe = document.createElement("i");
      document.body.appendChild(probe);
      for (const [k, v] of [["corr", "--v-corr"], ["det", "--v-det"], ["silent", "--v-silent"]]) {
        probe.style.color = cs.getPropertyValue(v).trim() || "";
        const m = getComputedStyle(probe).color.match(/[\d.]+/g);
        if (m && probe.style.color) COL[k] = [m[0] / 255, m[1] / 255, m[2] / 255];
      }
      probe.remove();
    } catch (e) { /* keep the defaults, which equal css/app.css */ }
  }
  // the board floats BOARD_Y above the projector; the projector circle and its cone are PJ times the reference's size,
  // so the whole circle fits under the board in the box (it was cut off by the box's lower edge before)
  const BOARD_Y = 3.4, PJ = 0.82;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = (t) => { t = clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const mix3 = (a, b, t) => lerp3(a, b, clamp(t, 0, 1));
  const bit = (v, i) => (v >>> i) & 1;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ mat4 (column-major), from the reference
  const M4 = {
    persp(fy, a, n, f) { const t = 1 / Math.tan(fy / 2), nf = 1 / (n - f);
      return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]); },
    look(e, c, u) {
      let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let l = Math.hypot(...z); z = z.map(v => v / l);
      let x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]]; l = Math.hypot(...x); x = x.map(v => v / l);
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]); },
    mul(a, b) { const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o; },
    ry(t, tx, ty, tz) { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, tx, ty, tz, 1]); },
    rx(t) { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
    tr(x, y, z, sx = 1, sy = 1, sz = 1) { return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1]); },
    xf(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
  };

  // ------------------------------------------------------------------ the EDGE Artix 7 board, as a 3D model
  // 130 x 100 mm (W : D = 1.30), here 13 x 10 units (1 unit = 10 mm), PCB 1.6 mm thick. x right, z toward the viewer
  // (front edge = slide switches), y up; the top of the PCB is y = 0, its underside y = -PCB_T.
  // TOP SIDE: every part's OUTLINE comes from the official top-view photo of the board (the same layout as the user's own
  // front photo): PARTS gives it in pixels of that photo, cropped so the board outline runs from (45, 132) to (1550, 1288),
  // i.e. 1505 x 1156 px; only the fractions of the outline are used. HEIGHTS come from the user's four edge photos (front,
  // back, left, right), scaled by the board's own 130 x 100 mm, rounded to 0.5 mm.
  // UNDERSIDE (side: "bottom"): the parts counted on the user's back photo (taken with the board turned over left to right,
  // the connector edge still at the top): BK() turns a point of that photo into the same top-view pixels, mirrored, so the
  // table has one coordinate system. Through-hole solder joints and pin ends are drawn under every through-hole part of
  // the top side, at that part's own pin places; the 4 brass standoffs hang under the 4 mounting holes.
  // `how` says how each part is drawn; `unsure` marks what the photos cannot settle. Logos and printed text are left out.
  // draw: false = listed but not drawn, because the photos do not give its parts' places (the small resistor and
  // capacitor groups on the top side): nothing is drawn that cannot be placed from a photo.
  // BEHOLO.PARTS is the same table (dashboard/verify/holo/parts_table.mjs prints it).
  const B = { W: 13, D: 10 };
  const PCB_T = 0.16;
  const PX = { x0: 45, y0: 132, w: 1505, h: 1156 };
  const UV = (u, v) => [(u - 0.5) * B.W, (v - 0.5) * B.D];
  const PU = (x) => (x - PX.x0) / PX.w, PV = (y) => (y - PX.y0) / PX.h;
  // back photo (1280 x 720, board outline x 272..1072, y 48..675; turned over left to right) -> top-view px, mirrored.
  // (x, y): the part's centre on the back photo; (w, h): its size there in px.
  const BKP = { x0: 272, y0: 48, w: 800, h: 627 };
  const BK = (x, y, w, h) => { const X = PX.x0 + (1 - (x - BKP.x0) / BKP.w) * PX.w, Y = PX.y0 + (y - BKP.y0) / BKP.h * PX.h,
    hw = w * PX.w / BKP.w / 2, hh = h * PX.h / BKP.h / 2; return [Math.round(X - hw), Math.round(Y - hh), Math.round(X + hw), Math.round(Y + hh)]; };
  const PARTS = [
    // id, name, [x0, y0, x1, y1] photo px, height (units), kind, extra
    { id: "J5", name: "Power jack", r: [60, 135, 185, 320], h: 1.1, kind: "jack", open: "back", th: 3, how: "box, round opening on the back edge" },
    { id: "U9", name: "USB Type-B port (USB PROG / UART)", r: [195, 45, 340, 240], h: 1.1, kind: "usbb", open: "back", th: 6, how: "tall box past the back edge, square opening with the tongue" },
    { id: "J9", name: "UART header (GND RX TX)", r: [360, 140, 390, 225], h: 0.85, kind: "hdr", nx: 1, nz: 3, how: "1 x 3 pins" },
    { id: "U4", name: "HDMI connector", r: [405, 110, 575, 265], h: 0.6, kind: "hdmi", open: "back", th: 4, how: "flat box, HDMI-shaped opening on the back edge" },
    { id: "P1", name: "VGA connector with side screws", r: [630, 50, 995, 315], h: 1.3, kind: "vga", open: "back", screws: [665, 960], how: "metal flange on the back edge, D-shaped shell with 15 pin holes, body, two screw posts" },
    { id: "J6", name: "BLE header (TX RX GND KEY)", r: [1035, 140, 1065, 260], h: 0.85, kind: "hdr", nx: 1, nz: 4, how: "1 x 4 pins" },
    { id: "J4", name: "BLE power jumper", r: [1040, 265, 1065, 355], h: 0.6, kind: "jumper", nx: 1, nz: 2, how: "2 pins with a cap" },
    { id: "BLE", name: "Bluetooth module with PCB antenna", r: [1085, 60, 1250, 385], h: 0.25, kind: "module", ant: 130, chip: [1125, 225, 1200, 300], how: "flat module board, its chip, meander antenna past the back edge" },
    { id: "J2", name: "Wi-Fi header (TX RX GND GPIO0)", r: [1270, 140, 1300, 260], h: 0.85, kind: "hdr", nx: 1, nz: 4, how: "1 x 4 pins" },
    { id: "J3", name: "Wi-Fi power jumper", r: [1268, 265, 1300, 355], h: 0.6, kind: "jumper", nx: 1, nz: 2, how: "2 pins with a cap" },
    { id: "WIFI", name: "Wi-Fi module ESP-12F with PCB antenna", r: [1335, 55, 1520, 345], h: 0.35, kind: "module", ant: 130, chip: [1345, 140, 1510, 320], how: "module board, metal shield can, meander antenna past the back edge" },
    { id: "SW2", name: "Power switch", r: [62, 330, 205, 395], h: 0.75, kind: "slide", th: 5, how: "metal box with the lever" },
    { id: "D2", name: "Power LED", r: [215, 358, 235, 382], h: 0.08, kind: "led", how: "small lens" },
    { id: "U12", name: "8-pin chip (SOIC)", r: [335, 340, 405, 430], h: 0.15, kind: "ic2", how: "flat box, pins on two sides" },
    { id: "U10", name: "USB chip (FTDI, USB to UART and JTAG)", r: [125, 420, 280, 575], h: 0.16, kind: "qfp", how: "flat square, pins on four sides" },
    { id: "Y1", name: "Crystal for the USB chip", r: [355, 455, 410, 590], h: 0.35, kind: "xtal", th: 2, how: "oval HC-49 can" },
    { id: "J8", name: "JTAG header (3V3 GND TCK TDO TDI TMS)", r: [62, 430, 88, 590], h: 0.3, kind: "hdr", nx: 1, nz: 6, how: "1 x 6 pads", unsure: "pins or bare pads: the photo shows round pads" },
    { id: "U6", name: "Regulator", r: [525, 410, 575, 455], h: 0.1, kind: "box", how: "small flat box" },
    { id: "U8", name: "Regulator", r: [705, 410, 755, 455], h: 0.1, kind: "box", how: "small flat box" },
    { id: "U7", name: "Regulator", r: [905, 410, 955, 455], h: 0.1, kind: "box", how: "small flat box" },
    { id: "L3", name: "Inductor (2R2)", r: [585, 425, 660, 525], h: 0.4, kind: "ind", how: "square block with its round winding" },
    { id: "L2", name: "Inductor (2R2)", r: [770, 425, 850, 525], h: 0.4, kind: "ind", how: "square block with its round winding" },
    { id: "L1", name: "Inductor (2R2)", r: [965, 425, 1040, 525], h: 0.4, kind: "ind", how: "square block with its round winding" },
    { id: "U16", name: "SDRAM", r: [730, 540, 1000, 690], h: 0.12, kind: "ic2", how: "long flat box, pins on the long sides" },
    { id: "Y2", name: "50 MHz clock", r: [1005, 575, 1090, 640], h: 0.14, kind: "box", how: "flat box", cap: true },
    { id: "J12", name: "Buzzer jumper", r: [1085, 450, 1115, 540], h: 0.6, kind: "jumper", nx: 1, nz: 3, how: "3 pins with a cap" },
    { id: "LS1", name: "Buzzer", r: [1135, 395, 1285, 545], h: 0.95, kind: "buzzer", th: 2, how: "cylinder with the sound hole" },
    { id: "U3", name: "Micro SD socket", r: [1365, 365, 1550, 560], h: 0.2, kind: "sd", open: "right", how: "low metal box", unsure: "which side the card goes in" },
    { id: "J1", name: "Audio jack", r: [1400, 585, 1590, 730], h: 0.6, kind: "audio", open: "right", th: 5, how: "box past the right edge, round opening on the right" },
    { id: "U13", name: "DAC chip (8 pins)", r: [65, 640, 130, 720], h: 0.15, kind: "ic2", how: "flat box, pins on two sides" },
    { id: "RC1", name: "Resistors and capacitors", r: [160, 615, 525, 760], h: 0.06, kind: "group", n: 30, draw: false, how: "not drawn", unsure: "count and exact places of the small parts cannot be read from the photo" },
    { id: "RC2", name: "Resistors and capacitors around the regulators", r: [495, 360, 1060, 540], h: 0.06, kind: "group", n: 26, draw: false, how: "not drawn", unsure: "count and exact places cannot be read from the photo" },
    { id: "RC3", name: "Capacitors under the FPGA", r: [790, 965, 1020, 1015], h: 0.06, kind: "group", n: 12, draw: false, how: "not drawn", unsure: "count and exact places cannot be read from the photo" },
    { id: "U15", name: "7-segment display, 4 digits", r: [175, 790, 525, 960], h: 0.8, kind: "seg7", th: 12, how: "block with four 8-shaped digits" },
    { id: "J13", name: "ADC / DAC header", r: [75, 785, 140, 960], h: 0.85, kind: "hdr", nx: 2, nz: 6, how: "2 x 6 pins" },
    { id: "U14", name: "Flash memory", r: [560, 820, 630, 935], h: 0.15, kind: "ic2", how: "flat box, pins on two sides" },
    { id: "C33", name: "Capacitor", r: [680, 890, 725, 920], h: 0.2, kind: "box", how: "small block" },
    { id: "C5", name: "Capacitor", r: [975, 900, 1025, 930], h: 0.2, kind: "box", how: "small block" },
    { id: "U1", name: "FPGA XC7A50T (FTG256)", r: [762, 740, 968, 945], h: 0.32, kind: "bga", how: "square package, its lid lifts when the chip opens" },
    { id: "D1", name: "DONE LED", r: [1090, 785, 1120, 805], h: 0.08, kind: "led", how: "small lens" },
    { id: "SW21", name: "Push button", r: [1195, 700, 1285, 785], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "SW19", name: "Push button", r: [1080, 808, 1170, 893], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "SW22", name: "Push button", r: [1195, 808, 1285, 893], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "SW20", name: "Push button", r: [1333, 808, 1423, 893], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "SW23", name: "Push button", r: [1195, 920, 1285, 1005], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "J11", name: "Expansion header (2 x 10)", r: [1460, 745, 1530, 1035], h: 0.85, kind: "hdr", nx: 2, nz: 10, fem: true, how: "2 x 10 socket (black, female)" },
    { id: "LED", name: "16 LEDs", r: [210, 1043, 1370, 1068], h: 0.08, kind: "leds", n: 16, how: "16 small lenses in a row" },
    { id: "SW", name: "16 slide switches", r: [195, 1100, 1395, 1240], h: 0.9, kind: "slides", n: 16, th: 5, how: "16 metal boxes, each with its black lever on top" },
    { id: "SW1", name: "Reset button", r: [1440, 1090, 1530, 1180], h: 0.55, kind: "btn", th: 4, how: "square base with a round cap" },
    { id: "R112", name: "Light sensor (LDR)", r: [85, 1055, 135, 1105], h: 0.2, kind: "ldr", th: 2, how: "disc with its zigzag track" },
    { id: "Q6", name: "Temperature sensor", r: [95, 1140, 135, 1180], h: 0.6, kind: "to92", th: 3, how: "small half-round body on three legs" },
    { id: "J7", name: "LCD header", r: [405, 1250, 890, 1285], h: 0.85, kind: "hdr", nx: 16, nz: 1, fem: true, how: "1 x 16 socket on the front edge (black, female)", unsure: "pin count" },
    { id: "J10", name: "Header", r: [1140, 1250, 1395, 1285], h: 0.85, kind: "hdr", nx: 8, nz: 1, fem: true, how: "1 x 8 socket on the front edge (black, female)", unsure: "pin count" },
    { id: "H1", name: "Mounting hole with screw", r: [315, 282, 345, 312], h: 0.18, kind: "hole", how: "ring, screw head with washer" },
    { id: "H2", name: "Mounting hole with screw", r: [1260, 380, 1290, 410], h: 0.18, kind: "hole", how: "ring, screw head with washer" },
    { id: "H3", name: "Mounting hole with screw", r: [100, 1210, 130, 1240], h: 0.18, kind: "hole", how: "ring, screw head with washer" },
    { id: "H4", name: "Mounting hole with screw", r: [1445, 1215, 1475, 1245], h: 0.18, kind: "hole", how: "ring, screw head with washer" },
    // ---- underside (back photo): 4 brass standoffs under H1..H4 (6 mm long, 5 mm across the flats: front and side photos)
    { id: "SO1", name: "Brass standoff under H1", r: [315, 282, 345, 312], h: 0.6, kind: "standoff", side: "bottom", how: "hexagonal brass post" },
    { id: "SO2", name: "Brass standoff under H2", r: [1260, 380, 1290, 410], h: 0.6, kind: "standoff", side: "bottom", how: "hexagonal brass post" },
    { id: "SO3", name: "Brass standoff under H3", r: [100, 1210, 130, 1240], h: 0.6, kind: "standoff", side: "bottom", how: "hexagonal brass post" },
    { id: "SO4", name: "Brass standoff under H4", r: [1445, 1215, 1475, 1245], h: 0.6, kind: "standoff", side: "bottom", how: "hexagonal brass post" },
    // ---- underside small parts, counted on the back photo (centre and size in its px, see BK)
    { id: "BR1", name: "Resistor row behind the VGA (R22-R56)", r: BK(646, 178, 204, 16), h: 0.05, kind: "smdrow", n: 14, vert: true, side: "bottom", how: "14 resistors in a row" },
    { id: "BR2", name: "Resistor row above the switches", r: BK(677, 548, 626, 16), h: 0.05, kind: "smdrow", n: 32, vert: true, side: "bottom", how: "32 resistors in a row (2 per switch and LED)" },
    { id: "BC1", name: "Capacitors C41-C55 (power)", r: BK(930, 238, 170, 84), h: 0.06, kind: "smdset", side: "bottom", how: "14 capacitors at their places",
      at: [[962, 203, 14, 8], [986, 203, 14, 8], [915, 225, 14, 8], [915, 237, 14, 8], [949, 232, 8, 14], [1005, 223, 8, 14], [1006, 244, 8, 14],
           [913, 254, 14, 8], [913, 265, 14, 8], [942, 272, 14, 8], [971, 270, 14, 8], [1007, 269, 14, 8], [855, 244, 22, 10], [855, 273, 22, 10]] },
    { id: "BQ", name: "Transistors Q2-Q5 (SOT-23)", r: BK(845, 438, 110, 130), h: 0.1, kind: "smdset", sot: true, side: "bottom", how: "4 three-legged packages",
      at: [[847, 381, 16, 10], [891, 380, 16, 10], [800, 496, 16, 10], [837, 496, 16, 10]] },
    { id: "BR3", name: "Resistors near Q2-Q5 and R76-R78", r: BK(870, 438, 190, 130), h: 0.05, kind: "smdset", side: "bottom", how: "15 resistors at their places",
      at: [[831, 381, 8, 14], [876, 380, 8, 14], [815, 495, 8, 14], [852, 495, 8, 14], [864, 420, 8, 14], [911, 419, 8, 14], [925, 419, 8, 14],
           [881, 446, 8, 14], [897, 444, 8, 14], [912, 445, 8, 14], [927, 445, 8, 14], [942, 442, 8, 14], [782, 415, 16, 8], [782, 437, 16, 8], [782, 456, 16, 8]] },
    { id: "BT", name: "Tantalum capacitors C6, C30, C35", r: BK(640, 432, 200, 60), h: 0.12, kind: "smdset", side: "bottom", how: "3 large blocks",
      at: [[554, 407, 22, 26], [569, 446, 28, 18], [725, 455, 26, 18]] },
    { id: "BC2", name: "Small capacitors and resistors around the FPGA's underside", r: BK(560, 380, 380, 280), h: 0.05, kind: "smdset", side: "bottom", how: "21 small parts at their places",
      at: [[569, 420, 8, 6], [569, 429, 8, 6], [508, 409, 14, 8], [591, 497, 8, 14], [608, 499, 6, 10], [635, 409, 6, 12], [639, 440, 6, 12], [614, 362, 12, 6],
           [717, 381, 12, 6], [720, 397, 12, 6], [632, 266, 14, 8], [662, 266, 14, 8], [678, 325, 12, 6], [354, 325, 9, 16], [374, 323, 8, 14],
           [357, 372, 9, 16], [374, 372, 8, 14], [905, 638, 14, 8], [662, 316, 8, 6], [600, 455, 8, 6], [700, 430, 8, 6]],
      unsure: "the last 3 are faint on the photo" },
    { id: "BJ", name: "Solder joints and pin ends of the through-hole parts", r: [45, 132, 1550, 1288], h: 0.15, kind: "joints", side: "bottom", how: "one joint per pin, under each through-hole part" }
  ];
  // world rectangle of a part: [x0, z0, x1, z1]
  const WR = (p) => { const [a, b] = UV(PU(p.r[0]), PV(p.r[1])), [c, d] = UV(PU(p.r[2]), PV(p.r[3])); return [a, b, c, d]; };
  const PART = (id) => PARTS.find(p => p.id === id);
  const centre = (id) => { const [a, b, c, d] = WR(PART(id)); return [(a + c) / 2, (b + d) / 2]; };
  B.fpga = centre("U1");
  B.usb = centre("U9");
  B.u10 = centre("U10");

  // the model: faces (tris), their outlines (lines) and the dotted PCB (pts), all board-local.
  //   tri vertex: x y z  nx ny nz  r g b a  grp seed       line vertex: x y z  r g b a  grp seed
  //   grp 1 = the FPGA's lid (it lifts when the chip opens); seed (0..1) = when the part rises while the board forms
  function buildBoard() {
    const r = rng(7), tris = [], lines = [], pts = [];
    let seed = 0;
    const FA = 0.13;                                                     // face tint (alpha), outlines are brighter
    const tri = (a, b, c, n, col, al, g = 0) => { for (const p of [a, b, c]) tris.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], al, g, seed); };
    const quad = (a, b, c, d, n, col, al, g) => { tri(a, b, c, n, col, al, g); tri(a, c, d, n, col, al, g); };
    const line = (a, b, col, al, g = 0) => lines.push(a[0], a[1], a[2], col[0], col[1], col[2], al, g, seed, b[0], b[1], b[2], col[0], col[1], col[2], al, g, seed);
    const dot = (x, y, z, c, a, g = 0) => pts.push([x, y, z, c[0], c[1], c[2], a, g]);
    // an axis-aligned box: 6 faces, 12 outline edges
    const box = (x0, z0, x1, z1, y0, y1, c, la = .7, g = 0, fa = FA) => {
      const P = (x, y, z) => [x, y, z];
      quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [0, 1, 0], c, fa, g);
      quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), [0, -1, 0], c, fa, g);
      quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), [0, 0, 1], c, fa, g);
      quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), [0, 0, -1], c, fa, g);
      quad(P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), [1, 0, 0], c, fa, g);
      quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), [-1, 0, 0], c, fa, g);
      if (la <= 0) return;
      for (const y of [y0, y1]) { line([x0, y, z0], [x1, y, z0], c, la, g); line([x1, y, z0], [x1, y, z1], c, la, g); line([x1, y, z1], [x0, y, z1], c, la, g); line([x0, y, z1], [x0, y, z0], c, la, g); }
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) line([x, y0, z], [x, y1, z], c, la, g);
    };
    // a vertical prism over a closed polygon (x, z): side faces, both caps, outline rims (and edges where the side turns sharply)
    const prism = (poly, y0, y1, c, la = .7, g = 0, fa = FA, sharp = false) => {
      const n = poly.length; let cx = 0, cz = 0; for (const [x, z] of poly) { cx += x / n; cz += z / n; }
      for (let i = 0; i < n; i++) { const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n], nx = bz - az, nz = -(bx - ax), l = Math.hypot(nx, nz) || 1;
        quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [nx / l, 0, nz / l], c, fa, g);
        tri([cx, y1, cz], [ax, y1, az], [bx, y1, bz], [0, 1, 0], c, fa, g); tri([cx, y0, cz], [ax, y0, az], [bx, y0, bz], [0, -1, 0], c, fa, g);
        if (la > 0) { line([ax, y1, az], [bx, y1, bz], c, la, g); line([ax, y0, az], [bx, y0, bz], c, la * .6, g); if (sharp) line([ax, y0, az], [ax, y1, az], c, la * .8, g); } }
    };
    const circ = (cx, cz, rad, n, sx = 1) => { const o = []; for (let k = 0; k < n; k++) { const t = k / n * 6.2832; o.push([cx + rad * sx * Math.cos(t), cz + rad * Math.sin(t)]); } return o; };
    const cyl = (cx, cz, rad, y0, y1, c, la, g, n = 20, fa = FA) => prism(circ(cx, cz, rad, n), y0, y1, c, la, g, fa);
    const hex = (cx, cz, rad, y0, y1, c, la, g, fa = FA) => prism(circ(cx, cz, rad, 6), y0, y1, c, la, g, fa, true);
    // flat decals (outlines on a face, lifted off it by e so the depth test keeps them)
    const ringH = (cx, y, cz, rad, n, c, a) => { for (let k = 0; k < n; k++) { const t0 = k / n * 6.2832, t1 = (k + 1) / n * 6.2832;
      line([cx + rad * Math.cos(t0), y, cz + rad * Math.sin(t0)], [cx + rad * Math.cos(t1), y, cz + rad * Math.sin(t1)], c, a); } };
    const ringV = (x, y, z, rad, n, c, a, axis) => { for (let k = 0; k < n; k++) { const t0 = k / n * 6.2832, t1 = (k + 1) / n * 6.2832;
      const P = (t) => axis === "z" ? [x + rad * Math.cos(t), y + rad * Math.sin(t), z] : [x, y + rad * Math.sin(t), z + rad * Math.cos(t)];
      line(P(t0), P(t1), c, a); } };
    const C = COL.silk, M = COL.mint, G = COL.gold, hw = B.W / 2, hd = B.D / 2, YB = -PCB_T, E = 0.004;
    const joints = [];                                                   // [x, z, big] under the through-hole parts
    const grid = (x0, z0, x1, z1, nx, nz) => { const o = []; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) o.push([x0 + (i + .5) * (x1 - x0) / nx, z0 + (j + .5) * (z1 - z0) / nz]); return o; };
    // the PCB: a slab with its outline; a thin pattern of dots on both faces keeps the hologram's dotted look
    seed = 0;
    box(-hw, -hd, hw, hd, YB, 0, M, .6, 0, 0.07);
    for (let x = -hw + .1; x < hw; x += 0.2) for (let z = -hd + .1; z < hd; z += 0.2) {
      dot(x + (r() - .5) * .05, E, z + (r() - .5) * .05, M, .2 * (.75 + .25 * r()));
      if (r() < .5) dot(x + (r() - .5) * .05, YB - E, z + (r() - .5) * .05, M, .14);
    }
    const NP = PARTS.length;
    let topTris = null, topLines = null;                                 // vertex counts before the first underside part
    PARTS.forEach((p, pi) => {
      if (p.draw === false) return;
      if (p.side === "bottom" && topTris === null) { topTris = tris.length / 12; topLines = lines.length / 9; }
      seed = 0.1 + 0.9 * pi / NP;
      const [x0, z0, x1, z1] = WR(p), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, h = p.h;
      const th = (pts2, big) => pts2.forEach(q => joints.push([q[0], q[1], !!big]));
      switch (p.kind) {
        case "box": box(x0, z0, x1, z1, 0, h, C, .6); if (p.cap) ringH(cx, h + E, cz, Math.min(w, d) * .28, 14, C, .6); break;
        case "jack": box(x0, z0, x1, z1, 0, h, C, .75); ringV(cx, h * .5, z0 - E, Math.min(w, h) * .32, 20, C, .95, "z"); ringV(cx, h * .5, z0 - E, Math.min(w, h) * .1, 10, C, .9, "z");
          th([[cx - w * .3, z0 + d * .25], [cx + w * .3, z0 + d * .55], [cx, z1 - d * .12]], true); break;
        case "usbb": { box(x0, z0, x1, z1, 0, h, C, .85); const zf = z0 - E, a = cx - w * .3, b = cx + w * .3;
          line([a, h * .2, zf], [b, h * .2, zf], C, .85); line([b, h * .2, zf], [b, h * .78, zf], C, .85); line([b, h * .78, zf], [a, h * .78, zf], C, .85); line([a, h * .78, zf], [a, h * .2, zf], C, .85);
          line([cx - w * .17, h * .42, zf], [cx + w * .17, h * .42, zf], C, .9); line([cx - w * .17, h * .56, zf], [cx + w * .17, h * .56, zf], C, .9);
          th(grid(cx - w * .2, z1 - d * .35, cx + w * .2, z1 - d * .15, 4, 1)); th([[x0 + w * .08, cz], [x1 - w * .08, cz]], true); break; }
        case "hdmi": { box(x0, z0, x1, z1, 0, h, C, .7); const y1 = h * .82, y0 = h * .22, zf = z0 - E;
          line([cx - w * .38, y1, zf], [cx + w * .38, y1, zf], C, .9); line([cx + w * .38, y1, zf], [cx + w * .28, y0, zf], C, .9);
          line([cx + w * .28, y0, zf], [cx - w * .28, y0, zf], C, .9); line([cx - w * .28, y0, zf], [cx - w * .38, y1, zf], C, .9);
          th([[x0 + w * .06, z0 + d * .3], [x1 - w * .06, z0 + d * .3], [x0 + w * .06, z1 - d * .15], [x1 - w * .06, z1 - d * .15]], true); break; }
        case "vga": { const zb = PV(110) * B.D - hd, ft = 0.06;     // the flange sits on the back edge; the D-shell sticks out past it
          box(x0, zb, x1, zb + ft, 0, h, C, .85);                                         // metal flange (the full width, with the screws)
          box(x0 + w * .16, zb + ft, x1 - w * .16, z1, 0, h * .62, C, .6);                // body behind the flange
          const sx0 = UV(PU(715), 0)[0], sx1 = UV(PU(910), 0)[0], y1 = h * .8, y0 = h * .28, k = (sx1 - sx0) * .1;
          // D-shaped shell: a trapezoid prism along z, drawn as its front outline and side edges
          const D = [[sx0, y1], [sx1, y1], [sx1 - k, y0], [sx0 + k, y0]];
          for (let i = 0; i < 4; i++) { const [ax, ay] = D[i], [bx, by] = D[(i + 1) % 4], nx = -(by - ay), ny = bx - ax, nl = Math.hypot(nx, ny) || 1;
            quad([ax, ay, z0], [bx, by, z0], [bx, by, zb], [ax, ay, zb], [nx / nl, ny / nl, 0], C, FA, 0);
            line([ax, ay, z0 - E], [bx, by, z0 - E], C, .95); line([ax, ay, z0], [ax, ay, zb], C, .5); }
          quad([sx0, y1, z0], [sx1, y1, z0], [sx1 - k, y0, z0], [sx0 + k, y0, z0], [0, 0, -1], C, FA * .6, 0);
          [5, 5, 5].forEach((m, row) => { for (let i = 0; i < m; i++) dot(lerp(sx0 + (sx1 - sx0) * (.2 + row * .03), sx1 - (sx1 - sx0) * (.2 + row * .03), i / (m - 1)), y1 - (y1 - y0) * (.25 + row * .25), z0 - 2 * E, C, 1); });
          for (const px of p.screws) { const sx = UV(PU(px), 0)[0];
            hex(sx, zb - .12, .14, h * .35, h * .75, C, .8); ringH(sx, h * .75 + E, zb - .12, .06, 8, C, .9); }
          th(grid(sx0 + (sx1 - sx0) * .15, zb + .25, sx1 - (sx1 - sx0) * .15, zb + .55, 5, 3)); th([[x0 + w * .06, zb + .2], [x1 - w * .06, zb + .2]], true); break; }
        case "module": { const za = UV(0, PV(p.ant))[1];
          box(x0, z0, x1, z1, 0, .06, C, .55);
          const n = 6, ay0 = z0 + (za - z0) * .2, ay1 = za - (za - z0) * .2;          // meander antenna past the back edge (the photo's zigzag, drawn not traced)
          for (let k = 0; k < n; k++) { const xa = lerp(x0 + w * .08, x1 - w * .08, k / n), xb = lerp(x0 + w * .08, x1 - w * .08, (k + 1) / n), zz = k % 2 ? ay0 : ay1;
            line([xa, .06 + E, zz], [xb, .06 + E, zz], C, .9); line([xb, .06 + E, ay0], [xb, .06 + E, ay1], C, .9); }
          const [ca, cb] = UV(PU(p.chip[0]), PV(p.chip[1])), [cc, cd] = UV(PU(p.chip[2]), PV(p.chip[3]));
          box(ca, cb, cc, cd, .06, h, C, .8); break; }
        case "slide": box(x0, z0, x1, z1, 0, h * .6, C, .65); box(cx - w * .12, z0 + d * .2, cx + w * .18, z1 - d * .2, h * .6, h, C, .9);
          th([[cx - w * .25, cz], [cx, cz], [cx + w * .25, cz]]); th([[x0 + w * .05, cz], [x1 - w * .05, cz]], true); break;
        case "led": box(x0, z0, x1, z1, 0, h, C, .6); dot(cx, h + E, cz, C, 1); break;
        case "ic2": case "qfp": { box(x0, z0, x1, z1, 0, h, C, .75);
          const np = (len) => Math.max(4, Math.round(len / .13));             // gull-wing pins as short lines (fewer and thinner than before)
          for (const side of p.kind === "qfp" ? ["n", "s", "e", "w"] : (w >= d ? ["n", "s"] : ["e", "w"])) {
            const horiz = side === "n" || side === "s", m = np(horiz ? w : d);
            for (let i = 0; i < m; i++) { const t = (i + .5) / m;
              if (horiz) { const x = lerp(x0, x1, t), z = side === "n" ? z0 : z1, o = side === "n" ? -.1 : .1; line([x, .03, z], [x, .03, z + o], C, .45); }
              else { const z = lerp(z0, z1, t), x = side === "w" ? x0 : x1, o = side === "w" ? -.1 : .1; line([x, .03, z], [x + o, .03, z], C, .45); } } }
          break; }
        case "xtal": { const rad = w / 2, o = [];
          for (let a = 0; a <= 10; a++) { const t = Math.PI * a / 10; o.push([cx + rad * Math.cos(t), z0 + rad - rad * Math.sin(t)]); }
          for (let a = 0; a <= 10; a++) { const t = Math.PI * a / 10; o.push([cx - rad * Math.cos(t), z1 - rad + rad * Math.sin(t)]); }
          prism(o, 0, h, C, .75); th([[cx, z0 + d * .3], [cx, z1 - d * .3]]); break; }
        case "ind": box(x0, z0, x1, z1, 0, h, C, .7); ringH(cx, h + E, cz, Math.min(w, d) * .36, 20, C, .9); break;
        case "jumper": case "hdr": { const nx = p.nx, nz = p.nz, cells = grid(x0, z0, x1, z1, nx, nz);
          if (p.fem) { box(x0, z0, x1, z1, 0, h, C, .75); cells.forEach(([x, z]) => dot(x, h + E, z, C, .9)); }     // black female socket: a block with holes
          else { box(x0, z0, x1, z1, 0, Math.min(h, .25), C, .55); cells.forEach(([x, z]) => line([x, .25, z], [x, h, z], C, .55)); }   // male pins on a plastic strip
          if (p.kind === "jumper") box(x0 + w * .05, z0, x1 - w * .05, z0 + d * .62, h * .45, h * 1.05, C, .85);
          th(cells); break; }
        case "buzzer": { const rad = Math.min(w, d) / 2; cyl(cx, cz, rad, 0, h, C, .85, 0, 28); ringH(cx, h + E, cz, rad * .2, 12, C, .95);
          th([[cx - rad * .4, cz], [cx + rad * .4, cz]], true); break; }
        case "sd": box(x0, z0, x1, z1, 0, h, C, .75); line([x1 + E, h * .5, z0 + d * .15], [x1 + E, h * .5, z1 - d * .15], C, .7); break;
        case "audio": box(x0, z0, x1, z1, 0, h, C, .75); ringV(x1 + E, h * .5, cz, h * .32, 18, C, .95, "x"); ringV(x1 + E, h * .5, cz, h * .12, 10, C, .9, "x");
          th([[x0 + w * .2, z0 + d * .2], [x0 + w * .2, z1 - d * .2], [cx, z0 + d * .15], [cx, z1 - d * .15], [x1 - w * .3, cz]]); break;
        case "seg7": { const dw = (w - .3) / 4, xs = x0 + .2, zs = z0 + .13, hh = d - .26, y = h + E;
          box(x0, z0, x1, z1, 0, h, C, .6);
          for (let dg = 0; dg < 4; dg++) {
            const ax = xs + dg * dw + .12, bx = ax + dw * .58, t = zs + .02, m = zs + hh / 2, b = zs + hh - .02;
            const seg = (P, Q) => line([P[0], y, P[1]], [Q[0], y, Q[1]], C, .85);
            seg([ax, t], [bx, t]); seg([ax, m], [bx, m]); seg([ax, b], [bx, b]);
            seg([ax, t], [ax, m]); seg([bx, t], [bx, m]); seg([ax, m], [ax, b]); seg([bx, m], [bx, b]); dot(bx + .08, y, b, C, .9);
          }
          th(grid(x0 + w * .1, z0 + .08, x1 - w * .1, z0 + .2, 6, 1)); th(grid(x0 + w * .1, z1 - .2, x1 - w * .1, z1 - .08, 6, 1)); break; }
        case "bga": { const s = Math.min(w, d) / 2, sub = .1;
          box(cx - s, cz - s, cx + s, cz + s, 0, sub, C, .7, 0);                               // substrate
          box(cx - s * .86, cz - s * .86, cx + s * .86, cz + s * .86, sub, h, C, .95, 1);      // lid (group 1: lifts when the chip opens)
          for (let k = 0; k < 3; k++) { const q = s * (0.3 + 0.18 * k); line([cx - q, h + E, cz - q], [cx + q, h + E, cz - q], C, .22, 1);
            line([cx + q, h + E, cz - q], [cx + q, h + E, cz + q], C, .22, 1); line([cx + q, h + E, cz + q], [cx - q, h + E, cz + q], C, .22, 1); line([cx - q, h + E, cz + q], [cx - q, h + E, cz - q], C, .22, 1); }
          break; }
        case "btn": box(x0 + w * .1, z0 + d * .1, x1 - w * .1, z1 - d * .1, 0, h * .45, C, .6); cyl(cx, cz, Math.min(w, d) * .24, h * .45, h, C, .85, 0, 18);
          th([[x0 + w * .12, z0 + d * .2], [x1 - w * .12, z0 + d * .2], [x0 + w * .12, z1 - d * .2], [x1 - w * .12, z1 - d * .2]]); break;
        case "leds": for (let i = 0; i < p.n; i++) { const x = lerp(x0, x1, (i + .5) / p.n); box(x - .06, z0, x + .06, z1, 0, h, C, .55); dot(x, h + E, cz, C, 1); } break;
        case "slides": for (let i = 0; i < p.n; i++) { const pitch = w / p.n, x = x0 + (i + .5) * pitch, bw = pitch * .38;
            box(x - bw, z0, x + bw, z1, 0, h * .55, C, .6); box(x - bw * .42, z0 + d * .12, x + bw * .42, z0 + d * .42, h * .55, h, C, .9);
            th(grid(x, z0 + d * .1, x, z1 - d * .15, 1, 5).map(q => [x, q[1]])); } break;
        case "ldr": cyl(cx, cz, w / 2, 0, h, C, .8, 0, 16); for (let k = 0; k < 4; k++) line([cx - w * .28, h + E, cz - d * .24 + k * d * .16], [cx + w * .28, h + E, cz - d * .24 + k * d * .16], C, .7);
          th([[cx - w * .25, cz + d * .45], [cx + w * .25, cz + d * .45]]); break;
        case "to92": { const o = []; for (let a = 0; a <= 10; a++) { const t = Math.PI * a / 10; o.push([cx + w / 2 * Math.cos(t), cz - d / 2 * Math.sin(t) + d * .2]); }
          prism(o, h * .35, h, C, .8); for (const k of [-1, 0, 1]) line([cx + k * w * .3, 0, cz], [cx + k * w * .3, h * .35, cz], C, .6);
          th([[cx - w * .3, cz], [cx, cz], [cx + w * .3, cz]]); break; }
        case "hole": ringH(cx, E, cz, .34, 18, M, .6); cyl(cx, cz, .3, 0, .05, C, .55, 0, 16); cyl(cx, cz, .24, .05, h, C, .8, 0, 14);   // washer 6 mm, head 4.8 mm
          line([cx - .14, h + E, cz], [cx + .14, h + E, cz], C, .8); break;
        // ---- underside (y below -PCB_T)
        case "standoff": hex(cx, cz, .29, YB - h, YB, G, .85, 0, .2); ringH(cx, YB - h - E, cz, .1, 10, G, .9); break;
        case "smdrow": for (let i = 0; i < p.n; i++) { const t = (i + .5) / p.n, x = lerp(x0, x1, t), a = p.vert ? .05 : .08, b = p.vert ? .08 : .05;
            box(x - a, cz - b, x + a, cz + b, YB - h, YB, C, .5); } break;
        case "smdset": for (const [px2, py2, pw, ph] of p.at) { const [a, b, c, e] = WR({ r: BK(px2, py2, pw, ph) });
            box(a, b, c, e, YB - h, YB, C, .55);
            if (p.sot) { const mx = (a + c) / 2; line([a + (c - a) * .2, YB - .02, b], [a + (c - a) * .2, YB - .02, b - .06], C, .6);
              line([c - (c - a) * .2, YB - .02, b], [c - (c - a) * .2, YB - .02, b - .06], C, .6); line([mx, YB - .02, e], [mx, YB - .02, e + .06], C, .6); } } break;
        case "joints": seed = 1; for (const [x, z, big] of joints) { dot(x, YB - E, z, C, big ? 1 : .85); line([x, YB, z], [x, YB - (big ? .1 : h), z], C, .55);
            if (big) ringH(x, YB - E, z, .07, 8, C, .7); } break;
      }
    });
    for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = pts[i]; pts[i] = pts[j]; pts[j] = t; }
    return { tris: new Float32Array(tris), lines: new Float32Array(lines), pts, joints: joints.length, topTris, topLines,
             bottom: PARTS.filter(p => p.side === "bottom" && p.draw !== false).map(p => p.id) };
  }

  // ------------------------------------------------------------------ shaders (twin faces and outlines; dots, cone: the reference's)
  // faces: tinted by a fixed light (both sides lit, as a hologram has no inside); while the board forms, every part rises
  // out of the PCB in its own turn (seed). Outlines use the same rise so they stay on their faces.
  const VS_MESH = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol; attribute float aGrp; attribute float aSeed;
uniform mat4 uVP, uM; uniform float uForm, uOpen, uRed, uFade, uDim, uA;
varying vec4 vCol;
void main() {
  float p = uRed > 0.5 ? uForm : clamp((uForm - aSeed * 0.9) / 1.1, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);
  vec3 lp = aPos; float lid = step(0.5, aGrp);
  if (uRed < 0.5) lp.y *= p;
  lp.y += lid * uOpen * 1.4;
  gl_Position = uVP * uM * vec4(lp, 1.0);
  vec3 n = normalize(mat3(uM) * aNrm);
  float lam = 0.35 + 0.65 * abs(dot(n, normalize(vec3(0.35, 0.9, 0.45))));
  float a = aCol.a * lam * p * uFade * uA * mix(1.0 - uDim * 0.92, 1.0 - uOpen * 0.9, lid);
  vCol = vec4(aCol.rgb, a);
}`;
  const VS_EDGE = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aGrp; attribute float aSeed;
uniform mat4 uVP, uM; uniform float uForm, uOpen, uRed, uFade, uDim, uA;
varying vec4 vCol;
void main() {
  float p = uRed > 0.5 ? uForm : clamp((uForm - aSeed * 0.9) / 1.1, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);
  vec3 lp = aPos; float lid = step(0.5, aGrp);
  if (uRed < 0.5) lp.y *= p;
  lp.y += lid * uOpen * 1.4;
  gl_Position = uVP * uM * vec4(lp, 1.0);
  vCol = vec4(aCol.rgb, aCol.a * p * uFade * uA * mix(1.0 - uDim * 0.92, 1.0 - uOpen * 0.9, lid));
}`;
  const VS_BOARD = `
attribute vec3 aPos; attribute vec4 aCol; attribute vec4 aSeed; attribute float aGrp;
uniform mat4 uVP, uM; uniform float uForm, uOpen, uPx, uSize, uRed, uFade, uDim;
varying vec4 vCol;
void main() {
  float p = clamp((uForm - aSeed.w * 0.7) / 1.3, 0.0, 1.0);
  p = p * p * (3.0 - 2.0 * p);
  float ang = aSeed.x * 6.2832 + (1.0 - p) * 5.0;
  float r = 1.5 + aSeed.y * 6.5;
  vec3 sw = vec3(cos(ang) * r, 0.2 + aSeed.z * 2.5 + (1.0 - p) * 1.5, sin(ang) * r);
  vec3 lp = aPos;
  float lid = step(0.5, aGrp);
  lp.y += lid * uOpen * 1.4;
  vec3 w = (uM * vec4(lp, 1.0)).xyz;
  w = mix(sw, w, uRed > 0.5 ? 1.0 : p);
  vec4 c = uVP * vec4(w, 1.0);
  gl_Position = c;
  float a = aCol.a * (uRed > 0.5 ? p : mix(0.35, 1.0, p)) * uFade;
  a *= mix(1.0 - uDim * 0.92, 1.0 - uOpen * 0.9, lid);
  vCol = vec4(aCol.rgb, a);
  gl_PointSize = max(1.0, uSize * uPx / c.w);
}`;
  const FS_DOT = `
precision mediump float; varying vec4 vCol;
void main() { vec2 q = gl_PointCoord - 0.5; float d = dot(q, q) * 4.0; if (d > 1.0) discard; float g = 1.0 - d;
  gl_FragColor = vec4(vCol.rgb, vCol.a * g * g); }`;
  const VS_LINE = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aGrp;
uniform mat4 uVP, uM; uniform float uA, uOpen, uDim;
varying vec4 vCol;
void main() { vec3 p = aPos; float lid = step(0.5, aGrp); p.y += lid * uOpen * 1.4;
  gl_Position = uVP * uM * vec4(p, 1.0);
  vCol = vec4(aCol.rgb, aCol.a * uA * mix(1.0 - uDim * 0.92, 1.0 - uOpen * 0.9, lid)); }`;
  const FS_FLAT = `precision mediump float; varying vec4 vCol; void main() { gl_FragColor = vCol; }`;
  // plain world-space dots (projector, scan ring) and square cells (the opened chip)
  const VS_PTS = `
attribute vec3 aPos; attribute vec4 aCol;
uniform mat4 uVP, uM; uniform float uPx, uSize, uA;
varying vec4 vCol;
void main() { vec4 c = uVP * uM * vec4(aPos, 1.0); gl_Position = c; vCol = vec4(aCol.rgb, aCol.a * uA); gl_PointSize = max(1.0, uSize * uPx / c.w); }`;
  const FS_SQ = `
precision mediump float; varying vec4 vCol;
void main() { vec2 q = abs(gl_PointCoord - 0.5); float d = max(q.x, q.y); if (d > 0.46) discard;
  float rim = step(0.38, d); gl_FragColor = vec4(vCol.rgb, vCol.a * mix(0.55, 1.0, rim)); }`;
  // 0 / 1 glyphs: static (the opened chip) or flying on curved paths into the USB port
  const VS_GLY = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aBit;
uniform mat4 uVP; uniform float uPx, uSize;
varying vec4 vCol; varying float vBit;
void main() { vec4 c = uVP * vec4(aPos, 1.0); gl_Position = c; vCol = aCol; vBit = aBit;
  gl_PointSize = aCol.a > 0.003 ? max(2.0, uSize * uPx / c.w) : 0.0; }`;
  const FS_GLY = `
precision mediump float; uniform sampler2D uTex; varying vec4 vCol; varying float vBit;
void main() { vec2 uv = vec2((gl_PointCoord.x + vBit) * 0.5, gl_PointCoord.y); float g = texture2D(uTex, uv).a;
  gl_FragColor = vec4(vCol.rgb, g * vCol.a); }`;
  const VS_CONE = `
attribute vec3 aPos; attribute float aA; uniform mat4 uVP; uniform float uA; varying float vA;
void main() { gl_Position = uVP * vec4(aPos, 1.0); vA = aA * uA; }`;
  const FS_CONE = `precision mediump float; varying float vA; void main() { gl_FragColor = vec4(0.55, 0.85, 0.74, vA); }`;

  function program(gl, vs, fs) {
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, a = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k] = gl.getUniformLocation(p, k); }
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const k = gl.getActiveAttrib(p, i).name; a[k] = gl.getAttribLocation(p, k); }
    return { p, u, a };
  }
  function vbuf(gl, data, layout, usage) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
    const stride = layout.reduce((s, l) => s + l[1], 0);
    return { b, layout, stride, n: data.length / stride, data };
  }
  function bind(gl, prog, vb) {
    gl.bindBuffer(gl.ARRAY_BUFFER, vb.b);
    let off = 0;
    for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
    for (const [name, size] of vb.layout) {
      const loc = prog.a[name];
      if (loc !== undefined && loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, vb.stride * 4, off * 4); }
      off += size;
    }
  }
  const upload = (gl, vb) => { gl.bindBuffer(gl.ARRAY_BUFFER, vb.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, vb.data); };

  // ------------------------------------------------------------------ the opened chip: 11 blocks in RTL order
  // Seven rows, top to bottom = the signal path of rtl/burst_ecc_top.v:
  //   data_in (4 nibbles) -> ENC3..ENC0 (cw_k, 8 bits each) -> IL (frame_tx, 32 bits) -> error_mask (enters from the side)
  //   -> FI (frame_rx = frame_tx ^ error_mask) -> DIL (rcw_k, 8 bits each) -> DEC3..DEC0 (4 data bits each = data_out)
  const PW = 6.0;                                   // panel width (world units)
  const CP = PW / (32 + 3 * 0.9);                   // cell pitch in the grouped rows (a gap of 0.9 cell between codewords)
  const FP = PW / 32;                               // cell pitch in the frame rows
  const ROW_Y = [1.75, 0.95, -0.35, -1.15, -1.95], ROW_DIN = 2.55, ROW_MASK = 0.3;   // ENC, IL, FI, DIL, DEC; data_in; error_mask
  const gx = (k, i) => -PW / 2 + ((3 - k) * 8 + (7 - i) + (3 - k) * 0.9 + 0.5) * CP;        // codeword k (ENC3 left), bit i (7 left)
  const gc = (k) => -PW / 2 + ((3 - k) * 8 + (3 - k) * 0.9 + 4) * CP;                         // centre of codeword k's group
  const fx = (j) => -PW / 2 + (31 - j + 0.5) * FP;                                            // frame bit j (31 left)
  const dx = (k, b) => gc(k) + ((3 - b) - 1.5) * CP * 1.3;                                    // DEC k, data bit b (3 left)
  // rtl/interleaver.v: frame[4i+k] = cw_k[i]; rtl/deinterleaver.v is its inverse. Wiring only, no values.
  const IL_K = (j) => j & 3, IL_I = (j) => j >> 2;

  // ------------------------------------------------------------------ hologram
  function create(container, opts = {}) {
    const reduce = !!opts.reduce;
    const freeze = (typeof opts.freezeT === "number" && isFinite(opts.freezeT)) ? opts.freezeT : null;
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; container.appendChild(e); return e; };
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const canvas = el("canvas", "holo-gl");
    // the canvas takes the drag and the arrow keys (the replay itself is described by the caption and the written result)
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-roledescription", "3D view");
    canvas.setAttribute("aria-label", "3D model of the board. Drag, or use the arrow keys, to turn it. Home resets the view.");
    cssColours();
    const ui = {
      bits: el("div", "holo-bits", ""),
      cap: el("div", "holo-cap", ""),                     // ONE caption at a time, for the part or block that is lit
      res: el("div", "holo-result", ""),
      msg: el("div", "holo-msg", "")
    };
    // block labels: ENC3..ENC0 above row 0, IL / FI / DIL left of rows 1-3, DEC3..DEC0 below row 4 (with their flags)
    const blk = [];
    blk.push({ e: el("div", "holo-blk side", "data_in"), at: () => [-PW / 2 - 0.12, ROW_DIN], t0: T_DIN, t1: T_OUT0, above: true });
    for (const [n, row, t0, t1] of [["IL", 1, T_IL, T_OUT0], ["FI", 2, T_FI, T_OUT0], ["DIL", 3, T_DIL, T_OUT0]])
      blk.push({ e: el("div", "holo-blk side", n), at: () => [-PW / 2 - 0.12, ROW_Y[row]], t0, t1, fi: n === "FI" });
    blk.push({ e: el("div", "holo-blk side al", "error_mask"), at: () => [-PW / 2 - 0.12, ROW_MASK], t0: T_MASK + 0.3, t1: T_OUT0 });
    for (const k of [3, 2, 1, 0]) blk.push({ e: el("div", "holo-blk top", `ENC${k}`), at: () => [gc(k), ROW_Y[0] + 0.3], t0: T_ENC, t1: T_OUT0, above: true });
    const decLab = [];
    for (const k of [3, 2, 1, 0]) { const b = { e: el("div", "holo-blk bot", `DEC${k}`), at: () => [gc(k), ROW_Y[4] - 0.3], t0: T_DEC, t1: T_OUT0, k };
      blk.push(b); decLab.push(b); }

    const listeners = {};
    const emit = (k, v) => (listeners[k] || []).forEach(f => { try { f(v); } catch (e) { setTimeout(() => { throw e; }); } });
    const show = (e, on) => { const v = on ? "1" : "0"; if (e.dataset.on !== v) e.dataset.on = v; };
    const setHTML = (e, s) => { if (e._h !== s) { e._h = s; e.innerHTML = s; } };

    let gl = null;
    try { gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true, depth: true }); } catch (e) { gl = null; }
    if (!gl) {
      setHTML(ui.msg, `<b>WebGL is not available in this browser.</b><br>The hologram is skipped; the written result is shown on the page as usual.`);
      show(ui.msg, true); ui.msg.classList.add("err");
      const no = () => false;
      return { ok: false, form: no, play: no, skip: no, stop: no, pause: no, shown: () => null, state: () => "nogl", view: () => null, setView: no, resetView: no,
               on(k, f) { (listeners[k] = listeners[k] || []).push(f); }, destroy() { container.innerHTML = ""; } };
    }

    // ---------- static geometry
    const P = { board: program(gl, VS_BOARD, FS_DOT), line: program(gl, VS_LINE, FS_FLAT), pts: program(gl, VS_PTS, FS_DOT),
                sq: program(gl, VS_PTS, FS_SQ), gly: program(gl, VS_GLY, FS_GLY), cone: program(gl, VS_CONE, FS_CONE),
                mesh: program(gl, VS_MESH, FS_FLAT), edge: program(gl, VS_EDGE, FS_FLAT) };
    const depthBits = gl.getParameter(gl.DEPTH_BITS);
    const bd = buildBoard(), rr = rng(11);
    const bData = new Float32Array(bd.pts.length * 12);
    bd.pts.forEach((p, i) => { bData.set([p[0], p[1], p[2], p[3], p[4], p[5], p[6], rr(), rr(), rr(), rr(), p[7]], i * 12); });
    const boardVB = vbuf(gl, bData, [["aPos", 3], ["aCol", 4], ["aSeed", 4], ["aGrp", 1]]);
    const triVB = vbuf(gl, bd.tris, [["aPos", 3], ["aNrm", 3], ["aCol", 4], ["aGrp", 1], ["aSeed", 1]]);
    const edgeVB = vbuf(gl, bd.lines, [["aPos", 3], ["aCol", 4], ["aGrp", 1], ["aSeed", 1]]);
    // the projector: rings of dots and its rim, PJ times the reference's size
    const pj = [], PJR = 5.35 * PJ;
    for (let rad = 0.45 * PJ; rad <= 5.0 * PJ; rad += 0.38 * PJ) { const n = Math.round(rad * 34);
      for (let k = 0; k < n; k++) { const t = k / n * 6.2832; pj.push(rad * Math.cos(t), 0, rad * Math.sin(t), ...COL.mint, rad > 4.6 * PJ ? .9 : .28); } }
    for (let k = 0; k < 320; k++) { const t = k / 320 * 6.2832; pj.push(PJR * Math.cos(t), 0.02, PJR * Math.sin(t), ...COL.mint, 1); }
    const projVB = vbuf(gl, new Float32Array(pj), [["aPos", 3], ["aCol", 4]]);
    const sr = [];
    for (let k = 0; k < 240; k++) { const t = k / 240 * 6.2832; sr.push(Math.cos(t), 0, Math.sin(t), ...COL.mint, 0.9); }
    const scanVB = vbuf(gl, new Float32Array(sr), [["aPos", 3], ["aCol", 4]]);
    const sk = [];                                                      // a unit ring in the chip's plane (x, y), alarm colour
    for (let k = 0; k < 200; k++) { const t = k / 200 * 6.2832; sk.push(Math.cos(t), Math.sin(t), 0, ...COL.alarm, 0.95); }
    const shockVB = vbuf(gl, new Float32Array(sk), [["aPos", 3], ["aCol", 4]]);
    const cn = [], cn2 = [], N = 64;
    for (let k = 0; k <= N; k++) { const t = k / N * 6.2832;
      const q = PJ, hy = BOARD_Y / 5.0;                                 // the cones keep their shape, scaled to the projector and the board's height
      cn.push(5.2 * q * Math.cos(t), 0.02, 5.2 * q * Math.sin(t), 0.11, 8.6 * q * Math.cos(t), 9.5 * hy, 8.6 * q * Math.sin(t), 0);
      cn2.push(2.4 * q * Math.cos(t), 0.02, 2.4 * q * Math.sin(t), 0.07, 5.0 * q * Math.cos(t), 6.5 * hy, 5.0 * q * Math.sin(t), 0); }
    const coneVB = vbuf(gl, new Float32Array(cn), [["aPos", 3], ["aA", 1]]);
    const cone2VB = vbuf(gl, new Float32Array(cn2), [["aPos", 3], ["aA", 1]]);
    const tex = gl.createTexture();
    function atlas() {
      const c = document.createElement("canvas"); c.width = 128; c.height = 64; const x = c.getContext("2d");
      x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = '800 56px "Shoulders", "Arial Narrow", monospace';
      x.fillText("0", 32, 34); x.fillText("1", 96, 34);
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    atlas();
    if (document.fonts && document.fonts.load) document.fonts.load('800 56px "Shoulders"').then(() => { if (!dead) atlas(); }, () => {});

    // ---------- dynamic geometry: 48 flying input bits, 144 chip cells, 96 wires + 11 block frames
    const NFLY = 48, NCELL = 32 * 4 + 16 + 16 + 32, NWIRE = 96 + 16 + 32, NFRAME = 13 * 4, NTRAIL = 96, NHEAD = 14, NPULSE = NTRAIL + NHEAD;
    const hlVB = vbuf(gl, new Float32Array(12 * 2 * 8), [["aPos", 3], ["aCol", 4], ["aGrp", 1]], gl.DYNAMIC_DRAW);
    const pulseVB = vbuf(gl, new Float32Array(NPULSE * 7), [["aPos", 3], ["aCol", 4]], gl.DYNAMIC_DRAW);
    const flyVB = vbuf(gl, new Float32Array(NFLY * 8), [["aPos", 3], ["aCol", 4], ["aBit", 1]], gl.DYNAMIC_DRAW);
    const cellVB = vbuf(gl, new Float32Array(NCELL * 7), [["aPos", 3], ["aCol", 4]], gl.DYNAMIC_DRAW);
    const glyVB = vbuf(gl, new Float32Array(NCELL * 8), [["aPos", 3], ["aCol", 4], ["aBit", 1]], gl.DYNAMIC_DRAW);
    const wireVB = vbuf(gl, new Float32Array((NWIRE + NFRAME) * 16), [["aPos", 3], ["aCol", 4], ["aGrp", 1]], gl.DYNAMIC_DRAW);

    // ---------- scene
    // the idle view: seen from 20 degrees above, looking at the board's centre P0 (the fixed point it turns about).
    // CAM_UP is the screen's up direction; the camera never moves sideways or up and down, only nearer or farther.
    const CAM_DIR = (() => { const v = [0, 0.364, 1], l = Math.hypot(...v); return v.map(x => x / l); })();
    const CAM_UP = [0, CAM_DIR[2], -CAM_DIR[1]];
    const P0 = [0, BOARD_Y, 0], PIVOT_L = [0, -PCB_T / 2, 0];           // world centre; the same point in board coordinates (mid-PCB)
    // the centre sits SHIFT above the box's middle (in -1..1 units of the box height) and stays there at every angle;
    // the space under it holds the projector circle and, during a replay, the caption
    const SHIFT = 0.2;
    // points that must stay in the box: the board's corners with its tallest parts, connectors and standoffs (board
    // coordinates, turned with the board) and the projector's rim (world coordinates, fixed)
    const FIT_L = []; for (const x of [-6.75, 6.75]) for (const z of [-5.95, 5.15]) for (const y of [-0.85, 1.35]) FIT_L.push([x, y, z]);
    const FIT_W = []; for (let k = 0; k < 16; k++) { const t = k / 16 * 6.2832; FIT_W.push([PJR * 1.02 * Math.cos(t), 0.02, PJR * 1.02 * Math.sin(t)]); }
    const VIEW0 = { yaw: -0.35, tilt: 0 };
    const FPGA_W = [B.fpga[0], BOARD_Y + 0.34, B.fpga[1]];
    const PC = [FPGA_W[0], FPGA_W[1] + 2.75, FPGA_W[2] + 1.0];          // centre of the opened-chip panel
    // where data_in and error_mask float before they go in: just in front of and above the USB port (board at angle 0)
    const SRC_C = [B.usb[0] + 2.3, BOARD_Y + 3.0, B.usb[1] + 2.6];
    const USB_L = [B.usb[0], 1.1, B.usb[1] - 0.2];                      // USB opening, board-local
    const FOV = 38 * Math.PI / 180;

    let state = "off";            // off | forming | idle | play | done
    let tForm0 = -1e9, lastNow = performance.now();
    // the view: yaw spins the board about the vertical axis through its centre, tilt turns it about the screen's
    // horizontal axis through the same centre (to see the underside). touched: the user has turned it at least once.
    // holdFrom: the last touch (or the end of a replay); spinV: the spin's speed now (rad/s, eases up to SPIN)
    const view = { yaw: opts.freezeAngle != null ? opts.freezeAngle : VIEW0.yaw, tilt: 0, touched: false, dist: 0 };
    const SPIN = 0.13, SPIN_HOLD = 2000, SPIN_RAMP = 1.2;
    let holdFrom = -1e9, spinV = 0;
    const touch = () => { view.touched = true; holdFrom = performance.now(); spinV = 0; if (up) up.own = true; kick(); };
    let up = null;                // current replay: { res, t0, v0, pauseAt, shown }
    let level = 0, fpsHist = [], lowFor = 0, paused = false, dead = false, raf = 0, tick = 0, onScreen = true, probe = null, drawn = 0;
    const LEVELS = [1, 0.6, 0.35];
    const setState = (s) => { state = s; container.dataset.state = s; emit("state", s); };

    // what each cell shows at the end, read from res (no ECC is computed here)
    function plan(res) {
      const r = res.r, k4 = [0, 1, 2, 3];
      const hit = k4.map(k => (r.cw[k] ^ r.rcw[k]) & 0xFF);              // bits of codeword k flipped by the burst (both values from res)
      const nibOk = k4.map(k => r.dec[k].data === ((res.data_in >>> (4 * k)) & 15));
      // the decoder flips only a data bit (positions 3, 5, 6, 7 of rtl/hamming_dec.v) at position syn, when par_err = 1
      const flipsBack = (k, i) => r.dec[k].par === 1 && r.dec[k].syn === i && [3, 5, 6, 7].includes(i);
      // ending per codeword: "fix" = data nibble right after the decoder treated it as one error, "warn" = the decoder raised double_err, "bad" = wrong data, no flag
      const end = k4.map(k => !hit[k] ? "none" : r.dec[k].double_err ? "warn" : nibOk[k] ? "fix" : "bad");
      return { r, hit, nibOk, end, mask: res.mask >>> 0, flipsBack };
    }

    const api = {
      ok: true,
      on(k, f) { (listeners[k] = listeners[k] || []).push(f); },
      state: () => state,
      form(o = {}) {
        if (state !== "off") return false;
        tForm0 = (o.instant || reduce || freeze !== null) ? -1e9 : performance.now();
        if (!view.touched) { view.yaw = opts.freezeAngle != null ? opts.freezeAngle : VIEW0.yaw; view.tilt = VIEW0.tilt; }
        setState(o.instant || freeze !== null ? "idle" : "forming");
        kick();
        return true;
      },
      // start a replay of res; o.jump: go straight to the final frame (deep links, the written result is shown at once).
      // The board turns from wherever the user left it to the front view in the first 0.6 s (unless the user turns it
      // during the replay: then their view is kept), so the path, the chip and the answer read the same from any angle.
      play(res, o = {}) {
        if (dead || !res || !res.r || state === "off" || state === "play") return false;
        const v0 = { yaw: wrap(view.yaw), tilt: wrap(view.tilt) };
        up = { res, p: plan(res), t0: performance.now(), v0, own: false, pauseAt: null, jump: !!o.jump, doneSent: false };
        up.resHTML = resultHTML(res);
        fillFly(res);
        setHTML(ui.bits, `data_in <b>${hx(res.data_in, 4)}</b> &middot; error_mask <b class="${res.mask ? "al" : ""}">${hx(res.mask, 8)}</b>`);
        show(ui.msg, false);
        setState("play");
        if (o.jump) finish();
        kick();
        return true;
      },
      skip() { if (state !== "play" || !up) return false; finish(); return true; },
      // stop the replay without an answer (the input changed); the board stays
      stop() { if (!up) return false; up = null; if (state === "play" || state === "done") setState("idle"); return true; },
      pause(on) { paused = !!on; kick(); },
      // the view, for the Reset view button and the checks: angles, the centre (world, and on screen in CSS px), the
      // camera distance, and the board's top-face normal toward the camera (< 0: the underside faces the viewer)
      view() {
        const M = modelM(), c = M4.xf(M, PIVOT_L), n = [M[4], M[5], M[6]], eye = VP ? lastEye : null;
        const toCam = eye ? [eye[0] - c[0], eye[1] - c[1], eye[2] - c[2]] : CAM_DIR, l = Math.hypot(...toCam);
        return { yaw: view.yaw, tilt: view.tilt, touched: view.touched, centre: c, screen: VP ? proj(c) : null, dist: view.dist,
                 facing: (n[0] * toCam[0] + n[1] * toCam[1] + n[2] * toCam[2]) / l, box: [W, H], drawing: !!raf, onScreen, drawn,
                 rim: VP ? (() => { const q = []; for (let k = 0; k < 64; k++) { const a = k / 64 * 6.2832; q.push(proj([PJR * Math.cos(a), 0.02, PJR * Math.sin(a)])); }
                   return [Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1])), Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))]; })() : null };
      },
      setView(yaw, tilt) { view.yaw = +yaw || 0; view.tilt = +tilt || 0; touch(); return true; },
      // back to the start view; like any touch, the spin goes on from there after SPIN_HOLD
      resetView() { view.yaw = VIEW0.yaw; view.tilt = VIEW0.tilt; touch(); return true; },
      // what the hologram shows now (for the checks in dashboard/verify/holo/)
      shown() {
        if (!up) return null;
        const t = upTime(performance.now());
        return Object.assign({ t, final: state === "done" }, up.shown || {});
      },
      destroy() {
        dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; if (tick) clearTimeout(tick); tick = 0;
        removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVis);
        if (io) io.disconnect();
        const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
        container.innerHTML = ""; for (const k in listeners) listeners[k] = [];
      }
    };
    const hx = (v, n) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
    function finish() {
      if (!up || up.doneSent) return;
      up.t0 = performance.now() - T_ALL * 1000; up.pauseAt = document.hidden ? performance.now() : null; up.doneSent = true;
      // a Skip before the chip has opened: compute the chip's final rows (all stages done) without drawing them, so the
      // final frame carries the same chip summary as after a full replay; and the answer card, read back from the DOM
      if (!up.shown || !up.shown.chip || up.shown.endK < 1) drawChip(T_OUT0 - 0.01, 0);
      setHTML(ui.res, up.resHTML); up.shown = Object.assign(up.shown || {}, { card: readCard() });
      setState("done"); emit("done", up.res);
    }
    // replay clock: real time since play(); stopped while the browser tab is hidden; frozen for screenshots
    function upTime(now) {
      if (!up) return 0;
      if (freeze !== null && !up.doneSent) return freeze;
      const ref = up.pauseAt !== null ? up.pauseAt : now;
      return Math.min(T_ALL, (ref - up.t0) / 1000);
    }
    function onVis() {
      if (up) {
        if (document.hidden) { if (up.pauseAt === null) up.pauseAt = performance.now(); }
        else if (up.pauseAt !== null) { up.t0 += performance.now() - up.pauseAt; up.pauseAt = null; }
      }
      kick();
    }
    document.addEventListener("visibilitychange", onVis);
    // one place that (re)starts drawing: a frame now if the hologram is on screen, else a slow tick that only keeps the
    // replay clock, the forming state and the replay's end going (so the written result still comes when scrolled away)
    function kick() {
      if (dead || paused || document.hidden || raf) return;
      if (tick) { clearTimeout(tick); tick = 0; }
      lastNow = performance.now(); raf = requestAnimationFrame(frame);
    }
    let io = null;
    if (root.IntersectionObserver) {
      io = new IntersectionObserver((es) => { const v = es[es.length - 1].isIntersecting; if (v === onScreen) return; onScreen = v; if (v) kick(); });
      io.observe(container);
    }
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

    function fillFly(res) {
      // data_in bits 15..0, then error_mask bits 31..0, in the order of the run frame (data, then mask)
      const d = flyVB.data, rz = rng(5);
      for (let n = 0; n < NFLY; n++) {
        const isM = n >= 16, i = isM ? 31 - (n - 16) : 15 - n, b = isM ? bit(res.mask, i) : bit(res.data_in, i);
        const col = isM ? (b ? 0 : 1) : 2;      // 0 = mask 1 (red), 1 = mask 0, 2 = data
        const x = SRC_C[0] + (isM ? ((n - 16) - 15.5) * 0.15 : (n - 7.5) * 0.24), y = SRC_C[1] + (isM ? -0.4 : 0.22);
        flyVB.meta = flyVB.meta || [];
        flyVB.meta[n] = { from: [x, y, SRC_C[2]], lane: (n % 5) - 2, jit: [(rz() - .5) * .4, (rz() - .5) * .5], b, col, t: n / NFLY * LAUNCH };
        d[n * 8 + 7] = b;
      }
    }

    // ---------- per-frame chip state (cells, glyphs, wires) at replay time t
    // fiF (0..1): the fault-injector moment; the rows above it (data_in, ENC, IL) and their wires dim so the burst stands out
    function drawChip(t, A, fiF = 0) {
      const p = up.p, r = p.r, c = cellVB.data, g = glyVB.data, w = wireVB.data;
      let ci = 0, wi = 0;
      const cell = (x, y, b, col, a, glow) => {
        const hot = col !== COL.dim;          // a coloured cell (burst bit, warning, wrong output) gets a solid fill
        const X = PC[0] + x, Y = PC[1] + y, Z = PC[2];
        const bg = glow > 0 ? mix3(col, COL.silk, glow * .6) : col;
        c.set([X, Y, Z, ...bg, a * (hot ? 0.75 : 0.30 + 0.5 * glow)], ci * 7);
        const gcol = b ? COL.goldHi : COL.mint;
        g.set([X, Y, Z + 0.01, ...mix3(gcol, COL.silk, glow), a * (b ? 1 : 0.8), b], ci * 8);
        ci++;
      };
      const wire = (a, b, col, al) => { w.set([PC[0] + a[0], PC[1] + a[1], PC[2], ...col, al, 0, PC[0] + b[0], PC[1] + b[1], PC[2], ...col, al, 0], wi * 16); wi++; };
      const rect = (x0, y0, x1, y1, col, al) => { wire([x0, y0], [x1, y0], col, al); wire([x1, y0], [x1, y1], col, al); wire([x1, y1], [x0, y1], col, al); wire([x0, y1], [x0, y0], col, al); };
      const inA = (t0) => reduce ? (t >= t0 ? 1 : 0) : sm(t0, t0 + 0.35, t);
      const aN = inA(T_DIN), aE = inA(T_ENC), aI = inA(T_IL), aF = inA(T_FI), aD = inA(T_DIL), aC = inA(T_DEC);
      const Up = A * (1 - 0.7 * fiF);                                   // alpha of the rows above the fault injector
      const slide = reduce ? (t >= T_MASK ? 1 : 0) : ease((t - T_MASK) / 0.4);          // error_mask slides in from the right
      // the ending per decoder: fix (corrected colour glow, the flipped-back bit turns normal), warn (detected colour),
      // bad (silent colour). The three colours are the page's verdict colours.
      const endK = reduce ? (t >= T_DEC + 0.4 ? 1 : 0) : sm(T_DEC + 0.3, T_END, t);
      const shown = { din: 0, mask: 0, cw: [0, 0, 0, 0], frame_tx: 0, frame_rx: 0, red_fi: 0, rcw: [0, 0, 0, 0], red_dil: [0, 0, 0, 0], end: ["", "", "", ""],
                      dec: [0, 0, 0, 0], bad_out: 0 };
      // data_in: nibble k above ENC k (bit 3 left)
      for (const k of [3, 2, 1, 0]) for (let b = 3; b >= 0; b--) { const v = bit(res().data_in, 4 * k + b); cell(dx(k, b), ROW_DIN, v, COL.dim, Up * aN, 0); if (aN > .5) shown.din |= v << (4 * k + b); }
      // error_mask: 32 cells over the frame columns, entering from the right; the burst bits in red
      for (let j = 31; j >= 0; j--) { const m = bit(p.mask, j); cell(fx(j) + (1 - slide) * PW * 0.9, ROW_MASK, m, m ? COL.alarm : COL.dim, A * slide * (m ? 1 : 0.7), 0);
        if (slide > .5) shown.mask |= m << j; }
      // row 0: ENC3..ENC0 -> cw_k
      for (const k of [3, 2, 1, 0]) for (let i = 7; i >= 0; i--) { const b = bit(r.cw[k], i); cell(gx(k, i), ROW_Y[0], b, COL.dim, Up * aE, 0); if (aE > .5) shown.cw[k] |= b << i; }
      // row 1: IL -> frame_tx; row 2: FI -> frame_rx, the burst bits in red (a sweep from the burst's first bit)
      const span = Math.max(1, ones(p.mask));
      for (let j = 31; j >= 0; j--) {
        const b1 = bit(r.frame_tx, j), b2 = bit(r.frame_rx, j), m = bit(p.mask, j);
        cell(fx(j), ROW_Y[1], b1, COL.dim, Up * aI, 0);
        const order = m ? (j - lowBit(p.mask)) / span : 0;
        const hitT = reduce ? (t >= T_FI ? 1 : 0) : sm(T_FI + 0.15 + 0.4 * order, T_FI + 0.35 + 0.4 * order, t);
        const flash = reduce ? 0 : m * (sm(T_FI + 0.15 + 0.4 * order, T_FI + 0.3 + 0.4 * order, t) - 0.6 * sm(T_FI + 0.45 + 0.4 * order, T_FI + 0.9 + 0.4 * order, t));
        const shownBit = m && hitT < .5 ? b1 : b2;
        cell(fx(j), ROW_Y[2], shownBit, m ? mix3(COL.dim, COL.alarm, hitT) : COL.dim, A * aF * (m ? 1 : 1), flash);
        if (aI > .5) shown.frame_tx |= b1 << j;
        if (aF > .5) { shown.frame_rx |= shownBit << j; if (m && hitT >= .5) shown.red_fi |= 1 << j; }
      }
      // row 3: DIL -> rcw_k, the red bits landing in their codewords; the ending colours them per decoder
      for (const k of [3, 2, 1, 0]) {
        const e = p.end[k];
        for (let i = 7; i >= 0; i--) {
          const b = bit(r.rcw[k], i), h = bit(p.hit[k], i);
          let col = COL.dim, glow = 0;
          if (h) {
            const land = reduce ? (t >= T_DIL ? 1 : 0) : sm(T_DIL + 0.2, T_DIL + 0.6, t);
            col = mix3(COL.dim, COL.alarm, land);
            if (e === "fix" && p.flipsBack(k, i)) { col = mix3(col, COL.corr, endK); glow = reduce ? 0 : sm(T_DEC + 0.2, T_DEC + 0.45, t) - sm(T_DEC + 0.5, T_END, t); }
            else if (e === "warn") col = mix3(col, COL.det, endK);
            if (aD > .5 && land >= .5) shown.red_dil[k] |= 1 << i;
          }
          // the one bit the decoder flips back (rtl/hamming_dec.v: a data bit at position syn, with par_err = 1) shows its codeword
          // value again; a hit check bit stays red, because the decoder never changes it. Both values come from res
          const fixed = h && e === "fix" && p.flipsBack(k, i) && endK >= .5;
          const sb = fixed ? bit(r.cw[k], i) : b;
          cell(gx(k, i), ROW_Y[3], sb, col, A * aD, glow);
          if (aD > .5) shown.rcw[k] |= sb << i;
        }
        if (endK >= .5) shown.end[k] = e;
      }
      // row 4: DEC3..DEC0 -> data_out nibbles; bits that differ from data_in stay in the alarm colour
      for (const k of [3, 2, 1, 0]) for (let b = 3; b >= 0; b--) {
        const v = bit(r.dec[k].data, b), wrong = v !== bit(res().data_in, 4 * k + b);
        const col = wrong ? mix3(COL.dim, COL.silent, endK) : r.dec[k].double_err ? mix3(COL.dim, COL.det, endK) : COL.dim;
        cell(dx(k, b), ROW_Y[4], v, col, A * aC, 0);
        if (aC > .5) { shown.dec[k] |= v << b; if (wrong && endK >= .5) shown.bad_out |= 1 << (4 * k + b); }
      }
      // wires: IL (cw_k[i] -> frame[4i+k]), FI (frame_tx[j] -> frame_rx[j], red where the mask is 1), DIL (frame_rx[j] -> rcw)
      const wA = (t0) => reduce ? (t >= t0 ? 1 : 0) : sm(t0 - 0.1, t0 + 0.4, t);
      const hl = (t0) => reduce ? 0 : sm(t0 - 0.1, t0 + 0.2, t) - sm(t0 + 0.45, t0 + 0.8, t);        // a wire set glows while its stage runs
      const yOff = CP * 0.62;
      // data_in nibble k -> ENC k (4 wires each), error_mask bit -> FI (red where the mask is 1)
      for (const k of [3, 2, 1, 0]) for (let b = 3; b >= 0; b--) wire([dx(k, b), ROW_DIN - yOff], [gc(k) + (dx(k, b) - gc(k)) * 1.6, ROW_Y[0] + yOff], COL.mint, Up * wA(T_ENC) * (0.16 + 0.5 * hl(T_ENC)));
      for (let j = 0; j < 32; j++) { const m = bit(p.mask, j); wire([fx(j), ROW_MASK - yOff], [fx(j), ROW_Y[2] + yOff], m ? COL.alarm : COL.mint, A * slide * wA(T_FI) * (m ? 0.9 : 0.06)); }
      for (let j = 0; j < 32; j++) {
        const k = IL_K(j), i = IL_I(j), m = bit(p.mask, j);
        wire([gx(k, i), ROW_Y[0] - yOff], [fx(j), ROW_Y[1] + yOff], COL.mint, Up * wA(T_IL) * (0.16 + 0.5 * hl(T_IL)));
        wire([fx(j), ROW_Y[1] - yOff], [fx(j), ROW_MASK + yOff], COL.mint, Up * wA(T_FI) * 0.14);
        wire([fx(j), ROW_Y[2] - yOff], [gx(k, i), ROW_Y[3] + yOff], m ? COL.alarm : COL.mint, A * wA(T_DIL) * (m ? 0.7 + 0.3 * hl(T_DIL) : 0.14 + 0.4 * hl(T_DIL)));
      }
      // 11 block frames
      const fr = (t0, a = A) => a * (reduce ? (t >= t0 ? 0.5 : 0) : 0.5 * sm(t0 - 0.2, t0 + 0.2, t));
      const hs = CP * 0.7;
      rect(dx(3, 3) - hs, ROW_DIN - hs, dx(0, 0) + hs, ROW_DIN + hs, COL.mint, fr(T_DIN, Up));
      rect(fx(31) - hs + (1 - slide) * PW * 0.9, ROW_MASK - hs, fx(0) + hs + (1 - slide) * PW * 0.9, ROW_MASK + hs, COL.alarm, A * slide * 0.6);
      for (const k of [3, 2, 1, 0]) rect(gx(k, 7) - hs, ROW_Y[0] - hs, gx(k, 0) + hs, ROW_Y[0] + hs, COL.mint, fr(T_ENC, Up));
      rect(fx(31) - hs, ROW_Y[1] - hs, fx(0) + hs, ROW_Y[1] + hs, COL.mint, fr(T_IL, Up));
      // the FI frame turns to the alarm colour and is drawn twice as strong while the burst hits
      rect(fx(31) - hs, ROW_Y[2] - hs, fx(0) + hs, ROW_Y[2] + hs, p.mask ? mix3(COL.mint, COL.alarm, fiF) : COL.mint, fr(T_FI) * (1 + fiF));
      rect(fx(31) - hs, ROW_Y[3] - hs, fx(0) + hs, ROW_Y[3] + hs, COL.mint, fr(T_DIL));
      for (const k of [3, 2, 1, 0]) {
        const e = p.end[k], col = endK > .5 && e === "warn" ? COL.det : endK > .5 && e === "bad" ? COL.silent : endK > .5 && e === "fix" ? COL.corr : COL.mint;
        rect(dx(k, 3) - hs, ROW_Y[4] - hs, dx(k, 0) + hs, ROW_Y[4] + hs, col, fr(T_DEC) * (endK > .5 && e !== "none" ? 1.8 : 1));
      }
      upload(gl, cellVB); upload(gl, glyVB); upload(gl, wireVB);
      up.shown = Object.assign(up.shown || {}, { chip: shown, endK, fi: fiF });
      return { n: ci, wires: wi };
    }
    const res = () => up.res;
    const ones = (v) => { let n = 0; for (v >>>= 0; v; v >>>= 1) n += v & 1; return n; };
    const lowBit = (v) => { v >>>= 0; if (!v) return 0; let i = 0; while (!((v >>> i) & 1)) i++; return i; };

    function resultHTML(res) {
      const r = res.r, v = res.verdict;
      const cls = v === "SILENT ERROR" ? "bad" : v === "DETECTED" ? "det" : "ok";
      const fl = (n, b) => `<span class="flag ${b ? "up" : ""}">${n} = ${b}</span>`;
      return `<p class="hr-v ${cls}">${esc(v)}</p>
        <p class="hr-o">data_out <b class="${(r.data_out ^ res.data_in) & 0xFFFF ? "al" : ""}">${hx(r.data_out, 4)}</b>${fl("corrected", r.corrected)}${fl("uncorrectable", r.uncorrectable)}</p>
        ${v === "DETECTED" ? `<p class="hr-warn">Error detected. Do not use this data.</p>` : ""}`;
    }

    // ---------- the path on the board and the caption (all values read from res)
    const PATH = { U9: [B.usb[0], 0.6, B.usb[1] + 0.4], U10: [B.u10[0], 0.3, B.u10[1]], U1: [B.fpga[0], 0.45, B.fpga[1]] };
    function litPart(t) {
      if (t < T_U10) return "U9";
      if (t < T_FPGA) return "U10";
      if (t < T_BITS + 0.3) return "U1";
      if (t >= T_OUT1 - 0.1 && t < T_BACK + 0.15) return "U1";
      if (t >= T_BACK && t < T_BACK2) return "U10";
      if (t >= T_BACK2) return "U9";
      return null;
    }
    // the signal path as a lasting trail: in, U9 -> U10 (arrives as U10 lights) -> U1 (arrives as U1 lights); back, U1 ->
    // U10 -> U9 in the verdict colour. Returns the two legs with their progress 0..1 (null when nothing is on the board)
    const LEGS_IN = [["U9", "U10", T_U10 - 0.3, T_U10], ["U10", "U1", T_FPGA - 0.3, T_FPGA]];
    const LEGS_BACK = [["U1", "U10", T_BACK, T_BACK + 0.4], ["U10", "U9", T_BACK2, T_BACK2 + 0.4]];
    function pathAt(t) {
      const vcol = () => { const v = up.res.verdict; return v === "SILENT ERROR" ? COL.silent : v === "DETECTED" ? COL.det : COL.corr; };
      const back = t >= T_BACK, legs = back ? LEGS_BACK : LEGS_IN;
      const prog = legs.map(([, , t0, t1]) => reduce ? (t >= t0 ? 1 : 0) : clamp((t - t0) / (t1 - t0), 0, 1));
      if (prog[0] <= 0) return null;
      return { legs: legs.map(([a, b], i) => ({ a: PATH[a], b: PATH[b], s: prog[i] })), col: back ? vcol() : COL.goldHi };
    }
    const routePt = (a, b, s) => { const q = lerp3(a, b, s); q[1] += 0.35 * Math.sin(Math.PI * s); return q; };
    const bits = (v, hi, lo) => { let s2 = ""; for (let i = hi; i >= lo; i--) s2 += bit(v, i); return s2; };
    function caption(t) {
      const res = up.res, r = res.r;
      if (t < T_U10) return `<b>USB port</b> (U9): data_in and error_mask arrive from the PC`;
      if (t < T_FPGA) return `<b>USB chip</b> (U10): USB to UART`;
      if (t < T_DIN) return `<b>FPGA</b> (U1)`;
      if (t < T_ENC) return `<b>data_in</b> ${hx(res.data_in, 4)} goes into the 4 encoders`;
      if (t < T_IL) return `<b>4 encoders</b>: each nibble becomes an 8-bit codeword`;
      if (t < T_MASK) return `<b>Interleaver</b>: frame bit 4i+k is bit i of codeword k`;
      if (t < T_FI) return `<b>error_mask</b> ${hx(res.mask, 8)} enters at the fault injector`;
      if (t < T_DIL) {
        if (!res.len) return `<b>No burst</b>: error_mask is 0, so frame_rx = frame_tx`;
        const hi = res.start + res.len - 1, lo = res.start;
        return `<b>Burst hits frame bits ${hi} to ${lo}</b>: <code>${bits(r.frame_tx, hi, lo)}</code> &rarr; <code class="al">${bits(r.frame_rx, hi, lo)}</code>`;
      }
      if (t < T_DEC) return `<b>Deinterleaver</b>: burst bits per codeword: ${[3, 2, 1, 0].map(k => `cw${k} ${ones(r.cw[k] ^ r.rcw[k])}`).join(", ")}`;
      if (t < T_END) { const n1 = [0, 1, 2, 3].filter(k => r.dec[k].single_err).length, n2 = [0, 1, 2, 3].filter(k => r.dec[k].double_err).length;
        return `<b>4 decoders</b>: single_err in ${n1}, double_err in ${n2}`; }
      if (t < T_OUT1) { const v = res.verdict, c = v === "SILENT ERROR" ? "vs" : v === "DETECTED" ? "vd" : "vc";
        return `<b class="${c}">${v}</b>: data_out ${hx(r.data_out, 4)}`; }
      if (t < T_ALL) return `<b>Answer back</b>: FPGA &rarr; USB chip &rarr; USB port`;
      return "";
    }

    // ---------- render loop
    let W = 0, H = 0, VP = null, lastEye = null;
    function resize() {
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      const q = canvas.getBoundingClientRect(); const w = Math.max(1, Math.round(q.width * dpr)), h = Math.max(1, Math.round(q.height * dpr));
      if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
      W = q.width; H = q.height;
    }
    function proj(p) { const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13],
      w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15]; return [(x / w * .5 + .5) * W, (1 - (y / w * .5 + .5)) * H]; }
    const place = (e, xy) => { e.style.transform = `translate(${Math.round(xy[0])}px, ${Math.round(xy[1])}px)`; };
    // board -> world: the pivot (mid-PCB, board coordinates PIVOT_L) goes to P0 whatever the angles, so the board turns
    // about its own centre: tilt about the screen's horizontal axis, yaw about the board's vertical axis
    function modelM() {
      return M4.mul(M4.tr(P0[0], P0[1], P0[2]), M4.mul(M4.rx(view.tilt), M4.mul(M4.ry(view.yaw, 0, 0, 0), M4.tr(-PIVOT_L[0], -PIVOT_L[1], -PIVOT_L[2]))));
    }
    // the camera distance that keeps the turned board and the projector circle inside the box (centre fixed at SHIFT):
    // side margin mx, top margin mt, bottom margin mb (the caption's room and the box's soft lower edge), in -1..1 units
    function fitDist(M, aspect, tf, capPx) {
      const tH = tf * aspect, mx = 0.05, mt = 0.1, mb = clamp(2 * capPx / Math.max(1, H), 0.16, 0.5);
      let D = 6;
      const need = (q) => {
        const xr = q[0], yu = q[0] * 0 + q[1] * CAM_UP[1] + q[2] * CAM_UP[2], zd = q[1] * CAM_DIR[1] + q[2] * CAM_DIR[2];
        D = Math.max(D, zd + Math.abs(xr) / (tH * (1 - mx)));
        if (yu > 0) D = Math.max(D, zd + yu / (tf * (1 - mt - SHIFT)));
        else D = Math.max(D, zd - yu / (tf * (1 - mb + SHIFT)));
      };
      for (const p of FIT_L) { const w = M4.xf(M, p); need([w[0] - P0[0], w[1] - P0[1], w[2] - P0[2]]); }
      for (const w of FIT_W) need([w[0] - P0[0], w[1] - P0[1], w[2] - P0[2]]);
      return D;
    }
    // drag (mouse, pen, touch) and the arrow keys turn the board; a press that does not move is a click (Skip).
    // touch-action: pan-y (css/holo.css) keeps a vertical swipe for scrolling the page on a phone: a drag that starts
    // sideways belongs to the board and may then also tilt it.
    const RAD_PX = 0.01, KEY_STEP = 15 * Math.PI / 180;
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (er) {}
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
      drag.moved = true;
      view.yaw = wrap(view.yaw + dx * RAD_PX); view.tilt = wrap(view.tilt + dy * RAD_PX);
      canvas.classList.add("drag"); touch();
    });
    // the spin waits SPIN_HOLD from the release (while the button is held, it does not run at all)
    const endDrag = (e, click) => { if (!drag || e.pointerId !== drag.id) return; const was = drag.moved; drag = null; canvas.classList.remove("drag");
      if (was) { holdFrom = performance.now(); spinV = 0; }
      if (click && !was) api.skip(); };
    canvas.addEventListener("pointerup", (e) => endDrag(e, true));
    canvas.addEventListener("pointercancel", (e) => endDrag(e, false));
    canvas.addEventListener("keydown", (e) => {
      const k = e.key; let used = true;
      if (k === "ArrowLeft") view.yaw = wrap(view.yaw - KEY_STEP); else if (k === "ArrowRight") view.yaw = wrap(view.yaw + KEY_STEP);
      else if (k === "ArrowUp") view.tilt = wrap(view.tilt - KEY_STEP); else if (k === "ArrowDown") view.tilt = wrap(view.tilt + KEY_STEP);
      else if (k === "Home") { view.yaw = VIEW0.yaw; view.tilt = VIEW0.tilt; } else used = false;
      if (!used) return;
      e.preventDefault(); touch();
    });

    function frame(now) {
      raf = 0;
      if (dead) return;
      const dt = clamp((now - lastNow) / 1000, 0, 0.1); lastNow = now;
      if (paused || document.hidden) return;                         // restarted by pause(false) or visibilitychange
      if (!onScreen) {                                               // off screen: nothing is drawn, the clock and the end still run
        if (state === "forming" && (now - tForm0) / 1000 >= (reduce ? 0.5 : 2.0)) setState("idle");
        if (up && state === "play" && upTime(now) >= T_ALL) finish();
        tick = setTimeout(() => { tick = 0; if (!raf) { lastNow = performance.now(); raf = requestAnimationFrame(frame); } }, 250);
        return;
      }
      resize(); drawn++;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      const gt = freeze !== null ? 3.0 : now / 1000;

      let t = 0, zoom = 0, open = 0, bitsA = 0, chipA = 0;
      const live = up && (state === "play" || state === "done");
      if (live) {
        t = upTime(now);
        if (state === "play" && t >= T_ALL) finish();
        // in: after the FPGA is lit; out: after the verdict, for the answer's way back
        const zin = reduce ? (t >= T_BITS ? 1 : 0) : ease((t - T_BITS) / (T_ZOOM - T_BITS));
        const zout = reduce ? (t >= T_OUT1 ? 1 : 0) : ease((t - T_OUT0) / (T_OUT1 - T_OUT0));
        zoom = zin * (1 - zout);
        open = reduce ? zoom : sm(T_BITS + 0.35, T_ZOOM, t) * (1 - zout);
        chipA = reduce ? zoom : sm(T_BITS + 0.5, T_ZOOM, t) * (1 - sm(T_OUT0, T_OUT0 + 0.3, t));
        bitsA = 1;
        // the replay turns the board to the front view; at its end the board is there, and the spin goes on after SPIN_HOLD
        if (!up.own && state === "play") { const k = reduce || up.jump ? 1 : ease(Math.min(1, t / 0.6)); view.yaw = up.v0.yaw * (1 - k); view.tilt = up.v0.tilt * (1 - k); }
        else if (!up.own && !up.front) { up.front = true; view.yaw = 0; view.tilt = 0; holdFrom = now; spinV = 0; }
      }
      // the auto-spin: not during a replay or a drag, not within SPIN_HOLD of a touch; the speed eases up, so no jump
      const spinOn = (state === "idle" || state === "forming" || state === "done") && !reduce && freeze === null && !drag && now - holdFrom >= SPIN_HOLD;
      spinV = spinOn ? Math.min(SPIN, spinV + SPIN * dt / SPIN_RAMP) : 0;
      if (spinV > 0 && !probe) view.yaw = wrap(view.yaw + spinV * dt);
      let cutFade = 1;
      if (reduce && live) cutFade = Math.min(sm(0, 0.25, Math.abs(t - T_BITS)), sm(0, 0.25, Math.abs(t - T_OUT1)));

      // camera. idle: the board's centre P0 is fixed on the screen; the distance follows the turned board so it fits.
      // path (0 to 2 s): it follows the signal, data at the USB port U9, then the USB chip U10, then the FPGA U1. chip: the
      // close-up that fits the opened chip; at the fault injector it moves down to the error_mask and FI rows (the burst is
      // the clearest moment). After the verdict: back to the idle view.
      const aspect = W / Math.max(1, H), tf = Math.tan(FOV / 2);
      const M = modelM();
      const capPx = W < 600 ? 46 : 62;
      const Dfit = fitDist(M, aspect, tf, capPx);
      view.dist = (reduce || freeze !== null || probe || !view.dist) ? Dfit : view.dist + (Dfit - view.dist) * Math.min(1, dt * 8);
      const D0 = view.dist;
      const idle = { at: P0, eye: P0.map((v, i) => v + CAM_DIR[i] * D0), shift: SHIFT };
      let base = idle, fiF = 0;
      if (live && t < T_OUT0) {
        const wp = (id) => M4.xf(M, PATH[id]), A0 = lerp3(SRC_C, wp("U9"), 0.55);
        const keys = [[0, A0], [T_U10 - 0.3, A0], [T_U10 + 0.05, wp("U10")], [T_FPGA - 0.3, wp("U10")], [T_FPGA + 0.1, wp("U1")]];
        let F = keys[keys.length - 1][1];
        for (let i = 0; i < keys.length - 1; i++) if (t < keys[i + 1][0]) { F = lerp3(keys[i][1], keys[i + 1][1], reduce ? 1 : ease((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]))); break; }
        const wIn = reduce ? 1 : ease(t / 0.6), at = lerp3(P0, F, wIn), d = D0 * lerp(1, 0.72, wIn);
        base = { at, eye: at.map((v, i) => v + CAM_DIR[i] * d), shift: SHIFT * (1 - wIn) };
        fiF = reduce ? 0 : sm(T_FI - 0.3, T_FI + 0.05, t) * (1 - sm(T_DIL - 0.15, T_DIL + 0.25, t));
      }
      // chip close-up: fit the panel and its labels across, and the span from the DEC labels (-2.75) to the caption space above data_in (+3.95)
      // the row labels (data_in, IL, error_mask, FI, DIL) sit left of the panel: about 90 px of the box is kept for them, so
      // they stay inside at any width (a larger share on a phone). At the FI the view moves down to the error_mask and FI rows.
      const lm = clamp(90 / Math.max(1, W), 0.08, 0.3), V = (PW + 0.2) / (1 - lm);
      const dz = clamp(Math.max(V / 2 / (tf * aspect), 7.4 / 2 / tf), 7, 34);
      const cy = lerp(0.6, (ROW_MASK + ROW_Y[2]) / 2 + 0.35, fiF), cx = (PW / 2 + 0.1) - V / 2;
      const eye1 = [PC[0] + cx, PC[1] + cy + 0.25, PC[2] + dz], at1 = [PC[0] + cx, PC[1] + cy, PC[2]];
      const eye = lerp3(base.eye, eye1, zoom), at = lerp3(base.at, at1, zoom), shift = base.shift * (1 - zoom);
      // the lens shift moves the picture down by `shift` without turning the camera: P0 stays on one screen point
      const PR = M4.persp(FOV, aspect, 0.1, 100); PR[9] -= shift;     // y_clip += shift * w_clip
      VP = M4.mul(PR, M4.look(eye, at, [0, 1, 0])); lastEye = eye;
      const px = canvas.height / (2 * tf);

      // formation
      const formT = state === "off" ? 0 : (now - tForm0) / 1000;
      const formP = state === "off" ? 0 : (reduce ? sm(0, 0.5, formT) : clamp(formT / 2.0, 0, 1));
      if (state === "forming" && formT >= (reduce ? 0.5 : 2.0)) setState("idle");
      const boardOn = state !== "off";
      const holoA = boardOn ? (reduce ? formP : sm(0, 0.6, formP)) : 0;

      // projector, cone, scan ring (under the board, no depth test: light, not solid)
      const ident = M4.tr(0, 0, 0);
      gl.useProgram(P.cone.p); gl.uniformMatrix4fv(P.cone.u.uVP, false, VP); gl.uniform1f(P.cone.u.uA, (0.35 + 0.65 * holoA) * cutFade);
      bind(gl, P.cone, coneVB); gl.drawArrays(gl.TRIANGLE_STRIP, 0, coneVB.n);
      bind(gl, P.cone, cone2VB); gl.drawArrays(gl.TRIANGLE_STRIP, 0, cone2VB.n);
      gl.useProgram(P.pts.p); gl.uniformMatrix4fv(P.pts.u.uVP, false, VP); gl.uniform1f(P.pts.u.uPx, px);
      gl.uniformMatrix4fv(P.pts.u.uM, false, ident); gl.uniform1f(P.pts.u.uSize, 0.07); gl.uniform1f(P.pts.u.uA, (0.45 + 0.55 * holoA) * cutFade);
      bind(gl, P.pts, projVB); gl.drawArrays(gl.POINTS, 0, projVB.n);
      if (holoA > 0.01) {
        const ph = reduce || freeze !== null ? 0.55 : (gt / 7.0) % 1, hy = BOARD_Y / 5.0;
        const h = (0.3 + ph * 8.4) * hy, rad = lerp(5.1, 8.5, h / (9.5 * hy)) * PJ;
        gl.uniformMatrix4fv(P.pts.u.uM, false, M4.tr(0, h, 0, rad, 1, rad)); gl.uniform1f(P.pts.u.uSize, 0.06);
        gl.uniform1f(P.pts.u.uA, holoA * 0.55 * Math.sin(ph * Math.PI) * cutFade * (1 - open * 0.7));
        bind(gl, P.pts, scanVB); gl.drawArrays(gl.POINTS, 0, scanVB.n);
      }
      // the board: hidden lines removed with the depth buffer. 1) every face into the depth buffer only (pushed back a
      // little by the polygon offset), 2) the faces' tint where they are the nearest, 3) the outlines and the PCB dots,
      // depth-tested, so an outline behind a part is not drawn. Nothing is drawn twice on top of itself.
      if (boardOn) {
        const setMesh = (pr, a) => { const u = pr.u; gl.useProgram(pr.p); gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uM, false, M);
          gl.uniform1f(u.uForm, reduce ? formP : formT); gl.uniform1f(u.uOpen, open); gl.uniform1f(u.uRed, reduce ? 1 : 0);
          gl.uniform1f(u.uFade, cutFade); gl.uniform1f(u.uDim, open); gl.uniform1f(u.uA, a); };
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.0, 2.0);
        const nT = probe && probe.noBottom ? bd.topTris : triVB.n, nL = probe && probe.noBottom ? bd.topLines : edgeVB.n;
        setMesh(P.mesh, 1); bind(gl, P.mesh, triVB);
        gl.colorMask(false, false, false, false); gl.depthMask(true); gl.drawArrays(gl.TRIANGLES, 0, nT);
        gl.colorMask(true, true, true, true); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, nT);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        setMesh(P.edge, reduce ? 1 : sm(0.25, 1, formP)); bind(gl, P.edge, edgeVB); gl.drawArrays(gl.LINES, 0, nL);
      }
      if (boardOn && !probe) {
        gl.useProgram(P.board.p); const u = P.board.u;
        gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniformMatrix4fv(u.uM, false, M);
        gl.uniform1f(u.uForm, reduce ? formP : formT); gl.uniform1f(u.uOpen, open);
        gl.uniform1f(u.uPx, px); gl.uniform1f(u.uSize, 0.06); gl.uniform1f(u.uRed, reduce ? 1 : 0); gl.uniform1f(u.uFade, cutFade); gl.uniform1f(u.uDim, open);
        bind(gl, P.board, boardVB); gl.drawArrays(gl.POINTS, 0, Math.floor(boardVB.n * LEVELS[level]));
      }
      // the lit part (one at a time) and the signal pulse between parts: the signal path, not the copper (depth-tested too)
      const lit = live ? litPart(t) : null;
      if (boardOn && lit && zoom < 0.6) {
        const [x0, z0, x1, z1] = WR(PART(lit)), hh = PART(lit).h + 0.06, d = hlVB.data, g = 0.65 + 0.35 * Math.sin(gt * 7);
        const e = (a, b, i) => d.set([...a, ...COL.goldHi, g, 0, ...b, ...COL.goldHi, g, 0], i * 16);
        const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        for (let i = 0; i < 4; i++) { const [a, b] = c[i], [p2, q2] = c[(i + 1) % 4];
          e([a, hh, b], [p2, hh, q2], i); e([a, 0.01, b], [p2, 0.01, q2], i + 4); e([a, 0.01, b], [a, hh, b], i + 8); }
        upload(gl, hlVB);
        gl.useProgram(P.line.p); gl.uniformMatrix4fv(P.line.u.uVP, false, VP); gl.uniformMatrix4fv(P.line.u.uM, false, M);
        gl.uniform1f(P.line.u.uA, cutFade * (1 - zoom)); gl.uniform1f(P.line.u.uOpen, 0); gl.uniform1f(P.line.u.uDim, 0);
        bind(gl, P.line, hlVB); gl.drawArrays(gl.LINES, 0, 24);
      }
      const pl = live ? pathAt(t) : null;
      if (up) up.shown = Object.assign(up.shown || {}, { path: pl ? { dir: t >= T_BACK ? "back" : "in", prog: pl.legs.map(l => +l.s.toFixed(3)) } : null });
      if (boardOn && pl && zoom < 0.6) {
        // the trail: dots along each leg up to its progress, staying lit; the head: a bright comet on the moving leg
        const d = pulseVB.data, col = pl.col, per = NTRAIL / 2, fade = cutFade * (1 - zoom / 0.6);
        pl.legs.forEach((L, li) => { for (let n = 0; n < per; n++) { const s2 = n / (per - 1), on = s2 <= L.s;
          const q = routePt(L.a, L.b, s2); d.set([q[0], q[1], q[2], ...col, on ? 0.7 * fade : 0], (li * per + n) * 7); } });
        const mv = pl.legs[1].s > 0 ? pl.legs[1] : pl.legs[0], moving = mv.s > 0 && mv.s < 1;
        for (let n = 0; n < NHEAD; n++) { const s2 = mv.s - n * 0.03, a = !moving || s2 < 0 ? 0 : (1 - n / NHEAD);
          const q = routePt(mv.a, mv.b, clamp(s2, 0, 1)); d.set([q[0], q[1], q[2], ...mix3(col, COL.silk, 0.35), a * fade], (NTRAIL + n) * 7); }
        upload(gl, pulseVB);
        gl.useProgram(P.pts.p); gl.uniformMatrix4fv(P.pts.u.uVP, false, VP); gl.uniformMatrix4fv(P.pts.u.uM, false, M);
        gl.uniform1f(P.pts.u.uPx, px); gl.uniform1f(P.pts.u.uA, 1);
        bind(gl, P.pts, pulseVB);
        gl.uniform1f(P.pts.u.uSize, 0.13); gl.drawArrays(gl.POINTS, 0, NTRAIL);
        gl.uniform1f(P.pts.u.uSize, 0.36); gl.drawArrays(gl.POINTS, NTRAIL, NHEAD);
      }
      gl.disable(gl.DEPTH_TEST); gl.depthMask(true);                  // the flying bits and the opened chip float in front of everything

      // input bits into U9
      if (live && bitsA > 0 && t < T_U10 + 0.1) {
        const d = flyVB.data, to = M4.xf(M, USB_L);
        for (let n = 0; n < NFLY; n++) {
          const mt = flyVB.meta[n];
          const s = reduce ? (t < 0.8 ? 0 : 1.1) : (t - mt.t) / FLY;
          let pos = mt.from, a = reduce ? (t < 0.8 ? 1 : 0) : (s < 0 ? 1 : 0), sz = 1;
          if (!reduce && s >= 0 && s <= 1) {
            const u2 = s * s * (3 - 2 * s), ctrl = [lerp(mt.from[0], to[0], .5) + mt.lane * .5 + mt.jit[0], lerp(mt.from[1], to[1], .3) + mt.jit[1], lerp(mt.from[2], to[2], .5) + 1.6 + mt.lane * .4];
            pos = lerp3(lerp3(mt.from, ctrl, u2), lerp3(ctrl, to, u2), u2); a = 1 - sm(.82, 1, s); sz = lerp(1, .5, s);
          }
          const col = mt.col === 0 ? COL.alarm : mt.col === 1 ? COL.dim : (mt.b ? COL.goldHi : COL.mint);
          d.set([pos[0], pos[1], pos[2], ...col, a * cutFade * (mt.col === 1 ? .65 : 1) * sz], n * 8);
          d[n * 8 + 7] = mt.b;
        }
        upload(gl, flyVB);
        gl.useProgram(P.gly.p); gl.uniformMatrix4fv(P.gly.u.uVP, false, VP); gl.uniform1f(P.gly.u.uPx, px); gl.uniform1f(P.gly.u.uSize, 0.3);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(P.gly.u.uTex, 0);
        bind(gl, P.gly, flyVB); gl.drawArrays(gl.POINTS, 0, NFLY);
      }
      show(ui.bits, live && t < T_U10);
      if (live && t < T_U10) {                                         // kept inside the hologram on narrow screens
        const q = proj([SRC_C[0], SRC_C[1] + 0.85, SRC_C[2]]), hw = ui.bits.offsetWidth / 2 + 8;
        place(ui.bits, [clamp(q[0], hw, Math.max(hw, W - hw)), Math.max(q[1], ui.bits.offsetHeight + 8)]);
      }

      // the opened chip
      if (live && chipA > 0.01) {
        const n = drawChip(t, chipA * cutFade, fiF);
        gl.useProgram(P.line.p); gl.uniformMatrix4fv(P.line.u.uVP, false, VP); gl.uniformMatrix4fv(P.line.u.uM, false, ident);
        gl.uniform1f(P.line.u.uA, 1); gl.uniform1f(P.line.u.uOpen, 0); gl.uniform1f(P.line.u.uDim, 0);
        bind(gl, P.line, wireVB); gl.drawArrays(gl.LINES, 0, n.wires * 2);
        gl.useProgram(P.sq.p); gl.uniformMatrix4fv(P.sq.u.uVP, false, VP); gl.uniformMatrix4fv(P.sq.u.uM, false, ident);
        gl.uniform1f(P.sq.u.uPx, px); gl.uniform1f(P.sq.u.uSize, CP * 0.92); gl.uniform1f(P.sq.u.uA, 1);
        bind(gl, P.sq, cellVB); gl.drawArrays(gl.POINTS, 0, n.n);
        gl.useProgram(P.gly.p); gl.uniformMatrix4fv(P.gly.u.uVP, false, VP); gl.uniform1f(P.gly.u.uPx, px); gl.uniform1f(P.gly.u.uSize, CP * 0.82);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(P.gly.u.uTex, 0);
        bind(gl, P.gly, glyVB); gl.drawArrays(gl.POINTS, 0, n.n);
        // two shock rings spread from the burst's bits in the FI row as they flip (none when error_mask is 0)
        const mk = up.p.mask;
        if (mk && !reduce) {
          const hiB = 31 - Math.clz32(mk), loB = lowBit(mk), cx = (fx(hiB) + fx(loB)) / 2, half = (fx(loB) - fx(hiB)) / 2 + FP / 2;
          gl.useProgram(P.pts.p); gl.uniformMatrix4fv(P.pts.u.uVP, false, VP); gl.uniform1f(P.pts.u.uPx, px); gl.uniform1f(P.pts.u.uSize, 0.06);
          bind(gl, P.pts, shockVB);
          for (const d0 of [0.15, 0.45]) { const q = clamp((t - T_FI - d0) / 0.8, 0, 1); if (q <= 0 || q >= 1) continue;
            const rr2 = 0.1 + 1.3 * ease(q);
            gl.uniformMatrix4fv(P.pts.u.uM, false, M4.tr(PC[0] + cx, PC[1] + ROW_Y[2], PC[2] + 0.02, half + rr2, 0.12 + rr2 * 0.55, 1));
            gl.uniform1f(P.pts.u.uA, chipA * cutFade * (1 - q)); gl.drawArrays(gl.POINTS, 0, shockVB.n); }
        }
      }
      // overlay: stage list (current block lit), block labels of the current stage, the answer
      const inChip = live && chipA > 0.5;
      const capTxt = live ? caption(t) : "";
      setHTML(ui.cap, capTxt); show(ui.cap, !!capTxt); ui.cap.classList.toggle("top", inChip);
      if (up) up.shown = Object.assign(up.shown || {}, { caption: ui.cap.textContent && capTxt ? ui.cap.textContent : "", lit });
      for (const b of blk) {
        const on = inChip && t >= b.t0 && t < b.t1 && !(b.above && fiF > 0.3);   // the dimmed rows' labels step aside at the FI
        if (b.fi) b.e.classList.toggle("al", !!(up && up.p.mask) && fiF > 0.3);
        show(b.e, on);
        if (on) { const a = b.at(); place(b.e, proj([PC[0] + a[0], PC[1] + a[1], PC[2]])); }
      }
      // DEC labels carry each decoder's flags once it has decided
      const endOn = inChip && t >= T_DEC + 0.3;
      for (const b of decLab) {
        const d = up && up.p.r.dec[b.k], e = up && up.p.end[b.k];
        setHTML(b.e, `DEC${b.k}${endOn && d ? (d.double_err ? `<em class="w">double_err</em>` : d.single_err ? `<em>single_err</em>` : "") : ""}`);
        b.e.classList.toggle("w", !!(endOn && e === "warn")); b.e.classList.toggle("al", !!(endOn && e === "bad"));
      }
      // the answer card waits until the chip has closed (so it never covers the rows), then stays for the way back
      const resA = live ? (reduce ? (t >= T_OUT1 ? 1 : 0) : sm(T_OUT0 + 0.2, T_OUT1, t)) : 0;
      if (resA > 0) {
        setHTML(ui.res, up.resHTML); show(ui.res, true); ui.res.style.opacity = resA.toFixed(2);
        ui.res.style.transform = `translateY(${Math.round((1 - ease(resA)) * 70)}px)`;     // the answer rises into place
        up.shown = Object.assign(up.shown || {}, { card: readCard(), rise: Math.round((1 - ease(resA)) * 70) });
      } else show(ui.res, false);

      // automatic dot reduction on slow machines (the reference's)
      if (freeze === null && dt > 0) {
        fpsHist.push(dt); if (fpsHist.length > 60) fpsHist.shift();
        const fps = fpsHist.length / fpsHist.reduce((s, x) => s + x, 0);
        if (fpsHist.length >= 60 && fps < 45) { lowFor += dt; if (lowFor > 3 && level < LEVELS.length - 1) { level++; lowFor = 0; fpsHist = []; } } else lowFor = 0;
      }
      raf = requestAnimationFrame(frame);
    }
    // the answer exactly as the card shows it (read back from the DOM, for the checks)
    function readCard() {
      const q = (s) => ui.res.querySelector(s);
      const fl = [...ui.res.querySelectorAll(".flag")].map(e => e.textContent);
      return { verdict: q(".hr-v") && q(".hr-v").textContent, data_out: q(".hr-o b") && q(".hr-o b").textContent, flags: fl,
               warn: q(".hr-warn") ? q(".hr-warn").textContent : "" };
    }

    kick();                                                            // the projector alone, before Connect
    function onKey(e) { if (e.key === "Escape" && state === "play") api.skip(); }
    addEventListener("keydown", onKey);
    api._debug = () => ({ state, level, boardDots: boardVB.n, t: up ? upTime(performance.now()) : null, rendering: !!raf, yaw: view.yaw, tilt: view.tilt, spinV, frameAt: lastNow,
      tris: triVB.n / 3, lines: edgeVB.n / 2, topTris: bd.topTris / 3, topLines: bd.topLines / 2, joints: bd.joints, bottom: bd.bottom, depthBits,
      fps: fpsHist.length ? fpsHist.length / fpsHist.reduce((s2, x) => s2 + x, 0) : null });
    // for the hidden-line check (dashboard/verify/holo/run_twin_check.mjs): draw one frame now, with or without the
    // underside parts, at the time at (ms), and sum the pixels in a box of r CSS px around the middle of part id. With the
    // depth test, the underside parts change nothing in the picture while the top faces the viewer.
    api._probe = (id, noBottom, at, r = 30) => {
      const [x0p, z0p, x1p, z1p] = WR(PART(id)), pl = [(x0p + x1p) / 2, PART(id).side === "bottom" ? -PCB_T : 0, (z0p + z1p) / 2];
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      probe = { noBottom: !!noBottom };
      try {
        frame(at || performance.now());               // the same time for both pictures: the scan ring, the glow and the glyphs stand still
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        const c = proj(M4.xf(modelM(), pl)), s = canvas.width / Math.max(1, W), x0 = Math.round((c[0] - r) * s), y0 = Math.round((H - c[1] - r) * s), n = Math.round(2 * r * s);
        const buf = new Uint8Array(n * n * 4); gl.readPixels(x0, y0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let sum = 0; for (let i = 0; i < buf.length; i += 4) sum += buf[i] + buf[i + 1] + buf[i + 2];
        return { sum, at: c.map(Math.round) };
      } finally { probe = null; kick(); }
    };
    return api;
  }

  root.BEHOLO = { create, buildBoard, PARTS, PX, T: { T_U10, T_FPGA, T_BITS, T_ZOOM, T_DIN, T_ENC, T_IL, T_MASK, T_FI, T_DIL, T_DEC, T_END, T_OUT0, T_OUT1, T_BACK, T_BACK2, T_ALL }, NOTE };
})(window);
