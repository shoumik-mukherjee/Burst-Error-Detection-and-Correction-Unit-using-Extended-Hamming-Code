# CLAUDE.md: ADDC PBL, burst-error detection and correction (EC234AI, Topic 13, RVCE)
Model plan: routine work (HANDOFF.md section c) on a cheaper model (Sonnet); heavy work (section d) on Opus.
Read HANDOFF.md first before any work.
Push rule: local commits only. NEVER push until the user types "push".

Extended Hamming (8,4) SECDED on 4 nibbles of a 16-bit word, 4-way interleaving, fault injection (purely
combinational, `rtl/burst_ecc_top.v`). `dashboard/` is a plain JS/CSS site (opens from file://) that explains and
checks it. Its look comes from the old repo `fpga-accelerator-for-sparse-nn` (branch `el-phase3`), which is read only.
Team names and USNs are kept out of the repo (local file dashboard/verify/site/names.local.txt).

## Status of the dashboard parts (branch main, local commits only, nothing pushed)
- (a) shell, Welcome: `21e897a`. Layout fix: `ce441cb`, `98d3b6f`
- (b) Demo, simulation mode: `2b18768`
- (c) hologram of the board: `236e7c3`
- (d) How it works, schematic checked against Vivado: `4a194dc`
- (e) Pipeline: `9cac036`
- (f) Hardware tab with the xsim waveform viewer: `df7ec79`
- (f2) design changes: NOT approved. Hologram done `a6da3e1`. Four features have EQUAL priority: hologram (Demo),
  live waveform (Demo + Hardware), Pipeline, schematic (How it works). Done and left: see HANDOFF.md.
- (g) board link over UART + display/flag LEDs (g5): NOT approved. Run on the board 2026-12-21: 7840/7840, 0 mismatches,
  0 link errors for both bitstreams (logs in `evidence/`, see evidence/README.md). Left to do: HANDOFF.md "LEFT TO DO".

## Board
EDGE Artix 7 (Invent Logics), part `xc7a50tftg256-1`. 50 MHz clock on N11. UART: C4 = FPGA to PC (TX),
D4 = PC to FPGA (RX). Take pins only from the official EDGE XDC; never reuse Basys 3 pins. The constraints file will be
`board/edge_artix7.xdc`. Keep board photos outside the project and never commit them.

## Rules
- Use Vivado only (D:\vivado\2026.1\Vivado\bin) for simulation and synthesis. No other simulator.
- Ask before changing rtl/, tb/, README.md, the report, the presentation, the poster or vivado_proj/.
  New testbenches go in dashboard/verify/.
- Every bit and verdict on a page comes from `dashboard/js/ecc.js`, which is checked against xsim.
- Every number comes from a file in `dashboard/verify/`, read by a script, with its badge
  (board / Vivado report / simulation / computed / design) and source file.
  If a value is missing, show "not available yet". Never estimate.
- Never show a simulated result as a board result. SIMULATION MODE stays visible. Never hide silent errors.
- One part at a time: check it in a browser, show screenshots next to the reference, then wait for "next".
  After "next", commit that part locally.
- NEVER push until the user types "push".
- PowerShell commands for the user: one command per block.

## Checks (PowerShell, from the project root; Chrome must be installed)
Vivado xsim, JS copy vs RTL. Expected `MISMATCHES: 0`: `cmd /c dashboard\verify\run_js_check.bat`
Waveform VCD for the Hardware tab. Expected `5 cases recorded`: `cmd /c dashboard\verify\wave\run_wave.bat`
Schematic vs Vivado netlist, expected 839 / 0 mismatches / 4 not traceable: `node dashboard\verify\schematic\check_schematic.js`
Regenerate the page data from the copied files: `node dashboard\verify\make_burst_data.js`,
`node dashboard\verify\make_hw_data.js` and `node dashboard\verify\wave\vcd_to_js.js`.
Browser checks. Each writes `*_check_result.txt` next to it and must end with `FAILED 0`:
`node dashboard\verify\how\run_how_check.mjs` (270 checks)
`node dashboard\verify\holo\run_holo_check.mjs` (246)
`node dashboard\verify\pipeline\run_pipeline_check.mjs` (479)
`node dashboard\verify\hardware\run_hw_check.mjs` (217, viewer vs VCD 15,864 values, 0 mismatches)
`node dashboard\verify\live\run_live_check.mjs` (35) and `node dashboard\verify\site\run_site_check.mjs` (8)
`node dashboard\verify\board\run_board_check.mjs` (1,263: frames vs xsim, stub end to end). Board xsim (expected
`FAILED 0`, `MISMATCHES 0`): `cmd /c board\run_uart_sim.bat`. Bitstream: see `board/build.tcl` header.
Layout at 6 sizes, expected `TOTAL PROBLEMS: 0` (run ONE SIZE AT A TIME: a full run ran out of memory; see HANDOFF):
`node dashboard\verify\layout\run_layout_check.mjs`  (quick run of some pages: add `--pages=hardware`)

## Design facts (from rtl/)
- `cw[0..7]` = p0, p1, p2, d0, p4, d1, d2, d3 (`hamming_enc.v:26`). p0 = overall parity.
- Frame: `frame[4*i + k] = cw_k[i]` (`interleaver.v`, `deinterleaver.v`). Burst mask = ((1<<len)-1) << start.
- Decoder: syn = {s4, s2, s1}, par_err = XOR of all 8 bits. single_err = par_err;
  double_err = ~par_err & (syn != 0). Data is flipped only when par_err = 1 and syn is 3, 5, 6 or 7
  (`hamming_dec.v:38-41`). Parity bits are never corrected.
- Verdict: DETECTED if uncorrectable; otherwise NO ERROR or CORRECTED when data_out == data_in; otherwise SILENT ERROR.
- With interleaving (`xsim_tb_burst.txt`): 1-4 bits always corrected, 5-11 always detected,
  12 bits always silent (420/420), 13-16 partly silent.
- Miscorrection: a 12-bit burst at bit 0 on 0xA3C5 hits p0, p1, p2 of every codeword. So syn = 3 and par_err = 1,
  and each decoder flips its untouched d0. data_out = 0xB2D4, SILENT ERROR. A 12-bit burst at bit 12 gives 0x90F6.
  Pages label such bits "flipped by the decoder", never "repaired".

## Board link (g), as built (details: board/burst_ecc_uart_top.v header, HANDOFF.md)
- `board/burst_ecc_uart_top.v` wraps `burst_ecc_top` unchanged; 115200 8N1, divisor 434; ping A5 00 00 -> 5A 00 42 45 01 88;
  run cmd 01 (6-byte reply), detailed cmd 02 (23 bytes: cw, frames, rcw, se/de from a structural copy; flags bit 2 = copy
  disagrees); 50 ms frame timeout. Dashboard: `js/board.js` (Web Serial; works on file:// in Chrome 159).
- Board results exist only from a real reply; until then "not available yet". The plumbing-test stub
  (`dashboard/verify/board/serial_stub.js`) is labelled as such and never loaded by index.html.
