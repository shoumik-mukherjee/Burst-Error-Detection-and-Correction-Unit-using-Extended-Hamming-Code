# CLAUDE.md: ADDC PBL, burst-error detection and correction (EC234AI, Topic 13, RVCE)
Model plan: routine work (HANDOFF.md section c) on a cheaper model (Sonnet); heavy work (section d) on Opus.
Read HANDOFF.md first before any work.
Push rule: local commits only. NEVER push until the user types "push".

Extended Hamming (8,4) SECDED on 4 nibbles of a 16-bit word, 4-way interleaving, fault injection (purely
combinational, `rtl/burst_ecc_top.v`). `dashboard/` is a plain JS/CSS site (opens from file://) that explains and
checks it. Its look comes from the old repo `fpga-accelerator-for-sparse-nn` (branch `el-phase3`), which is read only.
Team names and USNs are kept out of the repo (local file dashboard/verify/site/names.local.txt).

## Status
Dashboard parts (a)-(f) are committed; (f2) design changes and (g) board link are NOT approved. Commits, results and
what is left: HANDOFF.md.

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

## Checks
Commands and expected results for every check (xsim, schematic, browser, board, layout): skill `dashboard-checks`
(`.claude/skills/dashboard-checks/SKILL.md`). Run them after any dashboard change.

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

## Board link (g) (protocol: board/burst_ecc_uart_top.v header, HANDOFF.md; dashboard side: js/board.js)
- Board results exist only from a real reply; until then "not available yet". The plumbing-test stub
  (`dashboard/verify/board/serial_stub.js`) is labelled as such and never loaded by index.html.
