---
name: dashboard-checks
description: Commands and expected results for the ADDC dashboard checks (Vivado xsim JS-vs-RTL, waveform VCD, schematic vs netlist, browser checks, board xsim, layout). Use after any change under dashboard/ or board/, or when asked to verify.
---

# Dashboard checks (PowerShell, from the project root; Chrome must be installed)

Vivado xsim, JS copy vs RTL. Expected `MISMATCHES: 0`: `cmd /c dashboard\verify\run_js_check.bat`
Waveform VCD for the Hardware tab. Expected `5 cases recorded`: `cmd /c dashboard\verify\wave\run_wave.bat`
Schematic vs Vivado netlist, expected 839 / 0 mismatches / 4 not traceable: `node dashboard\verify\schematic\check_schematic.js`
Regenerate the page data from the copied files: `node dashboard\verify\make_burst_data.js`,
`node dashboard\verify\make_hw_data.js` and `node dashboard\verify\wave\vcd_to_js.js`.

Browser checks. Each writes `*_check_result.txt` next to it and must end with `FAILED 0`:
- `node dashboard\verify\how\run_how_check.mjs` (270 checks)
- `node dashboard\verify\holo\run_holo_check.mjs` (246)
- `node dashboard\verify\pipeline\run_pipeline_check.mjs` (479)
- `node dashboard\verify\hardware\run_hw_check.mjs` (217, viewer vs VCD 15,864 values, 0 mismatches)
- `node dashboard\verify\live\run_live_check.mjs` (35) and `node dashboard\verify\site\run_site_check.mjs` (8)
- `node dashboard\verify\board\run_board_check.mjs` (1,263: frames vs xsim, stub end to end)

Board xsim (expected `FAILED 0`, `MISMATCHES 0`): `cmd /c board\run_uart_sim.bat`. Bitstream: see `board/build.tcl` header.

Layout at 6 sizes, expected `TOTAL PROBLEMS: 0`. Run ONE SIZE AT A TIME: a full run ran out of memory (see HANDOFF.md).
`node dashboard\verify\layout\run_layout_check.mjs`  (quick run of some pages: add `--pages=hardware`)
