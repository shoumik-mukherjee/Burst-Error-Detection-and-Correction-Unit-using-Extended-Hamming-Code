# HANDOFF: board tested on the EDGE Artix 7 (both bitstreams pass), (f2) and (g) approved on 23 December 2026; state on 2026-12-21

## NEXT SESSION
- Git: branch main-full-local (full old history) is LOCAL ONLY, never push it. Documents (.docx/.pptx/.pdf) are not
  pushed. Nothing is pushed until the user types "push". Nothing is approved until the user says so.

## HARDWARE RESULT (measured on the EDGE Artix 7 over UART, 2026-12-21; files in `evidence/`, see evidence/README.md)
- `evidence/board_long_test_2026-12-21T05-58-42-796Z.txt`, bitstream v1 (`board/build/burst_ecc_uart_v1.bit`, UART
  link only, SHA-256 4b5af80fbba940bdb29b7aa15e192099d4001497af6f5da2c18f8b8eaf3ab5a6): CASES 7840 of 7840,
  MISMATCHES 0, LINK ERRORS 0; board verdicts CORRECTED 2440, DETECTED 4380, SILENT ERROR 1020; ping 5a 00 42 45 01 88.
- `evidence/board_long_test_2026-12-21T07-11-21-027Z.txt`, current bitstream (`board/build/burst_ecc_uart.bit`, with
  display and flag LEDs, SHA-256 86e8c69174ccd7f51cc221f4f2c08f262bdc6b49861fb5079d77187de2a998e2): CASES 7840 of
  7840, MISMATCHES 0, LINK ERRORS 0; same verdict counts.
- Display check (user, by eye): after the last case of the second log (case 7840: data 90c0, mask ffff0000, reply
  5a 00 7e 2e 00 ac) the 7-segment display showed 7E2E = that reply's data_out. Which way D5/D6 were at that moment
  is not recorded (flags 00, so both should be off).
- Honest-failure checks (user, on the lab PC): with no board answer, Connect gives an error with no result and no
  hologram; "Use simulation instead" then gives a clearly marked SIMULATION MODE.
- `board/ping.ps1`: user's fixes committed (ConvertTo-UartHex, Write-Host). The old Write-Output lines went into
  Test-Reply's return value, so a -Demo MISMATCH would still have ended "ALL REPLIES MATCH"; fixed by Write-Host.
- Still to decide with the user: where the board result goes in the report, and whether the Hardware tab should cite
  `evidence/` (today Part B is filled live from the page only).
- Demo launchers in the project root (committed 2026-12-22): `1_Program_Board.bat` (program the board, prints BOARD
  PROGRAMMED / PROGRAMMING FAILED) and `2_Open_Dashboard.bat` (demo page in Chrome, else Edge). See board/MONDAY.md.

## VIVADO PROJECT RETARGETED (2026-12-22)
- `vivado_proj/burst_ecc.xpr`: project, synth_1 and impl_1 on xc7a50tftg256-1; differs from the old file only in those
  3 part lines (sources already relative via $PPRDIR; no names, USNs or emails found; the <Project Path> header is
  written by Vivado and accepted as is). synth_1 rerun: 41 of 32,600 LUTs (0.13%), 66 of 170 IOB, 0 registers.
- Both testbenches run from the project in xsim: tb_hamming PASS 592 FAIL 0; tb_burst 7,840 trials, with interleaving
  2,440 corrected / 4,380 detected / 1,020 silent. Sim top left on tb_burst.
- Fix: the agent shell sets NoDefaultCurrentDirectoryInExePath=1, which makes project `launch_simulation` fail with
  "Spawn failed" (compile.bat calls bare xvlog). Unset it for the Vivado child only:
  `cmd /c "set "NoDefaultCurrentDirectoryInExePath=" & vivado.bat -mode batch -source ..."`.
- README: new "FPGA board" section. Report, presentation and poster updated by the user for the EDGE Artix 7 (kept
  local only, never committed).

## DASHBOARD VISUAL UPDATE (2026-12-22, approved and committed on 23 December 2026; rollback point e479631)
- Demo hologram is now a 3D twin (js/holo.js): faces + outlines with depth-buffer hidden-line removal, underside
  (standoffs, resistor/capacitor rows, Q2-Q5, tantalums, solder joints) placed from the back photo, heights from the edge
  photos. Drag (mouse/touch, touch-action pan-y), arrow keys, Home, "Reset view" button; turns about the fixed board centre;
  stops drawing off screen (a 250 ms tick keeps the replay clock); no spin under reduced motion.
- Auto-spin (2026-12-23): 0.13 rad/s about the vertical axis through the board's centre, direction and speed of e479631, before
  and after a replay. A drag or key stops it; 2 s after the last touch it eases back up (1.2 s) from the same angle and tilt.
  Reset view: start view, then it spins on. During a replay: front view, no spin. No drawing off screen or in a hidden tab.
- Layout check done at all 6 sizes at 100% and 150%: 0 problems. After the auto-spin only the Demo page was rerun (1280x800
  and 390x844, 100%): 0 problems.
- Layout fixes: projector circle fits above the caption; reveal no longer slides "Show details" over "All results";
  How page gaps removed (how.css, .nw scoped to .how); Pipeline step 8 text wraps at 390 px (pipeline.css).
- New check: `node dashboard\verify\holo\run_twin_check.mjs` (71 checks, FAILED 0). Photos only in docs_assets\ (ignored).

## LEFT TO DO
1. (done 2026-12-22) Layout check at 150%: all 6 sizes, 0 problems (ONE size per run: a full run ran out of memory).
2. The screenshot script (section d).
3. (done 2026-12-23) The user's approval of (f2) (and of (g) / g5).
4. (done 2026-12-22) Hologram polish: cluttered, overlapping lines; the bottom circle is cut off by the caption text; a 3D drag-to-rotate
   digital-twin view about a fixed axis; the buttons "Show details" and "All results" overlap; large gaps on the
   How it works page.
5. (done 2026-12-22) Pipeline step 8 text runs past the window at 390x844.
6. (done 2026-12-22) `vivado_proj/burst_ecc.xpr` retargeted, see above.
7. (done 2026-12-22, by the user) report, presentation and poster updated; local only.

## g5. Board display: LEDs D5/D6 + 7-segment (commits 2ea343a, 8cca8bf; run on the board, see above; approved on 23 December 2026)
- Pins: supplied by the user from the official EDGE XDC rev 2.1 (the page itself could not be fetched: bot check, then
  auto mode blocked the archive copy). led[2] J1 D5 = corrected, led[3] K1 D6 = uncorrectable (last valid run);
  digit[0..3] F2 E1 G5 G4 (DISP1 left .. DISP4 right), Seven_Seg[0..7] G2 G1 H5 H4 J5 J4 H2 H1 (A..G, DP). 4 digits,
  common anode; "Seven_Seg: 0 = segment on", "digit: 1 = digit on (NPN)". led[0] J3 D3 / led[1] H3 D4 unchanged.
- `board/burst_ecc_uart_top.v`: parameters SEG_ACTIVE_LOW = 1, DIGIT_ACTIVE_HIGH = 1 (the only polarity setting),
  REFRESH_BITS = 16 (1.31 ms full refresh = 762.9 Hz, 327.68 us per digit). digit[0] (left) = data_out[15:12]. Dashes
  and D5/D6 off until the first valid run; ping / bad checksum / unknown cmd / dropped frame change nothing; DP off.
  UART protocol and replies unchanged.
- `board/tb_burst_ecc_uart.v` test 10 (polarities written in the TB from the XDC text, not read from the design):
  digit lines 0000 before the first clock; display read from the pins over 1.4 ms and decoded with the TB's own 0-F +
  dash table, one digit on at a time, DP off; power-up dashes; all 8 demo exchanges; unchanged after ping, bad
  checksum, unknown cmd, half frame; extra run 0x178E (digits 1 7 8 e). UART TB: 4843 checks, FAILED 0 (589
  exchanges); JS vs xsim: 580 runs, MISMATCHES 0. Dashboard board check: CHECKS 1265, FAILED 0 (was 1263: +1 exchange).
- Build (Vivado 2026.1, routed): Slice LUTs 294 (was 271), Slice Registers 408 (362), Bonded IOB 19 (5),
  WNS +13.163 ns (+12.916), WHS +0.131 ns (+0.047), 0 failing endpoints, ERROR 0, CRITICAL WARNING 0, WARNING 2
  (the old FSM-reset one + [Synth 8-3917] Seven_Seg[7] driven by constant 1 = DP off, intended), DRC 0. IO report
  pins match the XDC. Reports copied (copy_reports.js now also replaces the Host name with <host>); hw_data.js
  regenerated (Hardware tab shows the new numbers; hardware check 217, FAILED 0).
- `board/build/burst_ecc_uart_v1.bit` = the old bitstream (sha256 4b5af80f...). `program.tcl -tclargs <file>`.
  `board/MONDAY.md` section 4b (what D3-D6 and the display show; polarity fix).

## g. PART (g): DONE, run on the board 2026-12-21 (7840/7840, see HARDWARE RESULT), approved on 23 December 2026
- G1 `1232f25`: `board/uart_rx.v`, `uart_tx.v`, `burst_ecc_uart_top.v` (115200 8N1, divisor 434 = 115,207.37 baud,
  +0.0064 %; ping, cmd 01 run, cmd 02 detailed; 50 ms timeout; LEDs J3 heartbeat, H3 toggles per good frame),
  `edge_artix7.xdc` (only lines from the official EDGE XDC rev 2.1), `tb_burst_ecc_uart.v` (SystemVerilog, xvlog -sv),
  `run_uart_sim.bat`, `check_sweep_js.js`. Result `board/uart_sim_result.txt`: UART TB: 4737 checks, FAILED 0 (588
  exchanges, 1367 ms simulated); JS vs xsim replies: 579 runs, MISMATCHES 0. Frames in `board/uart_frames.txt`.
  Design correction vs the approved design text: the detailed reply is 23 bytes, not 26 (the 26 was a counting error).
  xsim notes: queue concatenation and push_back on a ref queue misbehave in this xsim; the testbench uses assignment
  patterns and functions that return a queue type.
- G2 `77f066d`: `board/build.tcl` (run from the project root, about 2 min), `board/copy_reports.js`. Vivado 2026.1,
  xc7a50tftg256-1, routed: Slice LUTs 271, Slice Registers 362, Bonded IOB 5, WNS +12.916 ns, WHS +0.047 ns, 0 failing
  endpoints, ERROR 0, CRITICAL WARNING 0, WARNING 1 ([Synth 8-13157] FSM st_reg has no reset; registers start from
  init values), DRC checks found 0. `board/build/burst_ecc_uart.bit` written (board/build/ is git-ignored). Reports in
  `dashboard/verify/board/` (path -> <project>; path_note DIFFERENT 0). NOTE: the reports' "Host" line names the
  laptop, as the older copied reports already did (only the path is shortened, as asked). Ask the user if it should go.
  Whether Vivado merged the structural copy with burst_ecc_top is not visible in these reports (not determined).
- G3 `22ae01f`: `board/program.tcl` (tested with no board: prints NO BOARD FOUND, exit code 1 after 42 s, no hang;
  it left hw_server/cs_server running, which were stopped by hand), `board/ping.ps1` (tested: no port -> COM list,
  exit 2; COM99 -> exit 2; -Demo line parsing checked; never run against a real port), `board/MONDAY.md`.
  User manual (allaboutfpga.com, EDGE Artix 7 user manual): which FT2232H channel is JTAG and which is UART is NOT
  STATED in the manual. It says the FT2232H gives both; Device Manager shows "USB Serial Converter A/B" and "USB Serial
  Port (COMn)"; Vivado cable drivers come with Vivado; SW2 selects USB power. (Only the first ~40,000 of 50,566
  characters of the page were read word for word.)
- G4 `d8fc2a7`: `js/board.js` (new), changes in `js/demo.js`, `js/live.js`, `js/hardware.js`, `css/app.css`,
  `index.html`, `data/burst_seq.js` (+ `verify/board/make_burst_seq.js`), `verify/make_hw_data.js` (boardBuild),
  checks `verify/board/run_board_check.mjs` (1263/0), stub `verify/board/serial_stub.js`, probe
  `verify/board/webserial_probe.mjs`: navigator.serial = object and isSecureContext = true on file:// and on
  http://127.0.0.1, headless and visible, Chrome 159, so NO start_dashboard.ps1 was added. The real port picker on
  file:// has not been seen with a real device (the probe opens no port).
  Connect board: picker, open, ping; anything else -> red box, mode stays none, no hologram, "Use simulation instead".
  The live, holo and pipeline checks now assert that error, then press "Use simulation instead" (no assert removed).
  Hardware check: two asserts rewritten because the truth changed (Part B text "needs a run on the real board";
  timing now from the board build report, compared number by number with the report).
- Checks on the final files (2026-12-20): board 1263/0, live 35/0, hardware 217/0 (viewer vs VCD 15,864 values,
  0 mismatches), holo 246/0, pipeline 479/0, how 270/0, site 8/0, JS vs xsim MISMATCHES 0, schematic 839/0/4,
  board xsim 4737/0, layout (demo + hardware only) 1280x800 and 390x844 at 100%: TOTAL PROBLEMS 0.
- Found, NOT fixed (exists on the commit before part g too, measured on a clean checkout): in headless Chrome at
  1280x800 the Demo result buttons "Show details" (x 272-410) and "All results" (x 380-495) overlap. The layout check
  does not report it; it may be a GSAP animation that has not finished (not confirmed). Look in a visible window.
- Not done: the long test was never run with 7,840 real cases (only the 392 xsim sweep frames through the stub); the
  USB delay per exchange is unknown until the board run. The Demo's board mode makes the page taller (long-test
  panel); the live-waveform-in-view rule (live check G) is checked in simulation mode only.

Layout check on the current files (`run_layout_check.mjs "" <size> <dpr>`, from bash; TOTAL PROBLEMS per size):
- 100%: 1280x800 0, 1280x650 0, 1366x768 0, 1536x864 0, 1920x1080 0, 390x844 **4 (FAILED)**. All 6 sizes run.
- 150%: all 6 sizes 0 (finished 2026-12-22).
- 390x844 at 100%, 4 problems, all on the Pipeline page, not the hologram: `pipeline-12-step8: CUT span.pr-act "treated
  as one error: position 2 is chec..." outside the window (x 33..501, width 390)` (4 times). The text runs past the window
  at phone width (the routine work's `.pr-act` fix does not cover this line). Fixed on 22 December 2026 (pipeline.css).
- MEMORY: the full run (all sizes in one go) was stopped by the system for low memory on 2026-12-20. Run it ONE SIZE AT A
  TIME (about 1 min 45 s each), e.g. `node dashboard/verify/layout/run_layout_check.mjs "" 1280x650 1.5`. One-size runs
  print the table but do not write the result file. In PowerShell empty "" arguments are dropped: use bash.
  The full runs write `layout_check_result.txt` (100%) and `layout_check_result_150.txt` (150%).

Hologram: DONE, commit `a6da3e1` (approved on 23 December 2026). Hologram check 245 / FAILED 0. Other checks on the current files:
how 270/0, pipeline 477/0, hardware 201/0 (viewer vs VCD 15,864 values, 0 mismatches; focus fix `0e7f361`), live 33/0,
site 8/0, visual 8/0, js check MISMATCHES 0, wave 5 cases, schematic 839 / 0 / 4. FPS 60 (visible Chrome, 150%).

Read this first. Then read CLAUDE.md (design facts, board, checks). Nothing is pushed. (f2) is approved on 23 December 2026.
Save point: commit `9f2769f` "WIP (f2): save point before model switch, not approved" (it holds half-done work, see b).
Earlier save point: `b67eccc`. Last approved parts: (f2) and (g), approved on 23 December 2026.

## a. DONE in (f2) (all inside `9f2769f`; items 2, 3, 7 and part of 4 were already in `b67eccc`)
- 2 Schematic bug: GSAP `fromTo` + settle in `js/schem.js`, `css/how.css`; real-screenshot check in `dashboard/verify/visual/`.
- 3 How it works: chart top = heading top; chapter 6 four lines + "480 of 600", read from `BE_BURST`.
- 4 Removals: Guide tab (JS, nav link, `js/icons.js`, CSS) gone; names/USNs/mentor/credits gone from `dashboard/`;
  Demo duplicate data_in value gone; JS note is one line read from `BE_HW.jsCheck`.
- 4 Folder path: DONE (not routine work left). `dashboard/verify/shorten_paths.js` replaced the project folder path
  with `<project>` in 8 copied files (57 places); it checks line count, per-line equality apart from the path and the
  identical number sequence (DIFFERENT 0). Note: `dashboard/verify/path_note.txt`. Regenerated `burst_table.js`,
  `hw_data.js`, `wave_data.js`, `schem_check.js` are byte-identical. `wave/run_wave.bat` and `synth/run_synth.tcl`
  call the script after each copy.
- 4 Welcome row of four links: DONE in `js/app.js` (`nav#w-feats`, CSS `.w-feats`/`.w-feat` in `css/app.css`):
  Hologram -> `#/demo` "Watch one run cross the board"; Live waveform -> `#/hardware?sec=live` "Every run you inject,
  as waves"; Pipeline -> `#/pipeline` "Follow each bit, block by block"; Schematic -> `#/how` "The RTL, checked
  against Vivado".
- 5 + 6 Live waveform and sim/board split: DONE (not routine work left). `js/waveview.js` (BEWAVE, shared viewer,
  axis ns or run) and `js/live.js` (BELIVE: mode none/sim/board, clears on mode change, `add()` refuses a result whose
  `src` differs from the mode, Clear button, "Run a burst to see its waveform"). Loaded in `index.html`.
  Demo: live waveform below the hologram (`#d-live`). Hardware (`js/hardware.js`): Part A "Simulation and Vivado
  reports" (sections 1-5, 5 = live waveform `#hx-live`), 6 = closed `<details id="hx-ev">` "Vivado simulation
  evidence" (viewer built on open, prefix `wv`); Part B "Measured on the board" ("not available yet").
  Board look: `--mode-board`, `.sim-flag.board`, text "LIVE BOARD - EDGE Artix 7" (no board link exists yet).
- 7 One colour per verdict: `--v-corr`, `--v-det`, `--v-silent` and codeword tints `--k0..k3` in `css/app.css`.
- 8 Plan for (g) in CLAUDE.md.
- Demo connect flow: "Connect board" starts simulation mode for now; Run is disabled with "Connect first" until then.

## b. HOLOGRAM: was half done, now DONE in `a6da3e1` (details below are the old state, kept for history)
- `dashboard/js/holo.js`: new board from a measured PARTS table (57 parts from the official top photo, heights =
  usual package heights), projector drawn before Connect, XC7A50T label removed, path U9 > U10 > FPGA and back with
  a lit part and a pulse, one caption at a time, data_in row, error_mask row entering separately at the FI, FI
  caption with the real frame bits, verdict colours read from the CSS, about 9.6 s. Seen in a visible window, all 4
  examples; 59.4 fps at full detail. MISSING: nothing known in the code; not yet passed by its check.
- `dashboard/css/holo.css`: `.holo-cap` caption styles, detected tag uses `--v-det`, old `.holo-stages` rules removed. MISSING: unknown
  until the layout check runs on it.
- `dashboard/js/demo.js`: test links (`sim=1`, `run=1`, `ht=`) connect before the mode listener. MISSING: unknown
  whether `BEDEMO.last()` is set on an `ht=` held link (see d, the crash).
- `dashboard/verify/holo/run_holo_check.mjs`: updated for the new flow (sections 9-11 new). MISSING: it crashes at
  line 243, so `holo_check_result.txt` is the OLD result (167/0 on the old files) and is not valid now.
- Parts table document for the user: NOT written (the data is `BEHOLO.PARTS` in holo.js; the planned printer
  `dashboard/verify/holo/parts_table.mjs` does not exist yet).
- Stage-by-stage comparison with the reference hologram: NOT done.

## c. ROUTINE WORK: DONE on 2026-12-19 (Sonnet). Results on the current files
1. Site check: CHECKS 8, FAILED 0.
2. Welcome at 1280 x 800 (visible Chrome, 150%): hero fits; the row of four links starts just under the fold (the first
   screen shows only their titles). No change made.
3. Live check rerun on current files: CHECKS 33, FAILED 0, 744 + 93 values, 0 mismatches (result file now valid).
4. Pipeline review: DONE. Findings:
   - `js/pipeline.js:87` ("repaired ... flipped back by DEC") can NEVER fire for a miscorrected bit. It needs
     `wasHit` (the burst flipped that bit) and the decoder flipping it: that bit is truly restored. Checked on 3,696 runs
     (7 data words x every length 1-32 x every start, from `js/ecc.js`): "fix" fired 2,352 times, 0 times on a decoder-
     flipped bit; every wrong data bit was either burst-hit or decoder-flipped (0 unclassified). "fix" also shows in
     silent runs (294) and next to a still-wrong bit (728): that is correct per bit, so the wording stays.
   - `:127` CORRECTED text changed to "Every data bit the burst flipped was flipped back: data_out equals data_in."
     (verdict CORRECTED never has a wrong or decoder-flipped data bit: 0 of 3,696 runs).
   - Layout: block label "Deinterleaver" broke mid-word at 1280; fixed in `css/pipeline.css` (font 16px, strip gap 10px,
     padding 7px). Phone width step 8: `.pr-act` ran past the window; fixed (`min-width:0; overflow-wrap:anywhere`).
   - `run_pipeline_check.mjs`: two Demo runs now click Connect first (Run is disabled until Connect since (f2)); no check
     weakened. Pipeline check: CHECKS 477, FAILED 0 (477 = same count as before (f2)).
5. Other checks on current files: hardware 201 / FAILED 0 (viewer vs VCD 15,864 values, 0 mismatches);
   how 270 / FAILED 0 (needed an update: chapter 6 now has four lines + "480 of 600", so two asserts in
   `run_how_check.mjs` were rewritten to the new text, still tied to xsim numbers 420/420, 480/600 and the ranges 1-4,
   5-11, 13-16); js check MISMATCHES: 0 (16 of 16 rows); schematic 839 matched, 0 mismatched, 4 not traceable.
   Not run (belongs to the hologram stage): holo check, layout check, visual check.

## d. HEAVY WORK (Opus): status 2026-12-20
DONE: d1 (crash cause confirmed: the held `ht=` link played a result without storing it in demo.js; fixed; Skip summary
fixed; redesign: camera fill, U9 > U10 > U1 trail, FI moment, rising answer, signal-order note, RC groups not drawn;
`verify/holo/parts_table.mjs` + `.txt`, `reference_comparison.txt`, FPS 60). d2: all checks above; layout 150% partly.
LEFT (layout 150% since done): d3 screenshots (script: session scratchpad `shots.mjs`, may be gone; it takes Demo before
connect, formed, ht=0.5/1.1/3.9/5.1/6.3/7.5/9.0 on ex=3, live wave after 3 runs, schematic, ch 6, Hardware, Pipeline,
Welcome), then d4 = part (g), which now goes FIRST.
Old list:
1. Hologram: fix the check crash, then finish. Crash: `run_holo_check.mjs:243`, `TypeError: Cannot read properties
   of null (reading 'len')`. Line 243 reads `L.len`, where `L` comes from `BEDEMO.last()` inside `HOLD()` (an `ht=`
   held link). So `BEDEMO.last()` is null on a held link. Likely cause (not confirmed): the held replay does not go
   through `run()` in `js/demo.js` (which sets `lastResult`, line 245), or `modeChanged()` clears it (line 180) after
   the test-link auto-connect. Fix in demo.js or read the held result from the hologram; do not weaken the check.
   Then: run the check to FAILED 0, write the parts table (position, how drawn, uncertain ones marked), the reference
   comparison (`fpga-accelerator-for-sparse-nn`, branch `el-phase3`, read only), FPS in a visible window (>= 30).
2. Full checks on the final files, including `node dashboard\verify\layout\run_layout_check.mjs` (TOTAL PROBLEMS: 0,
   about 30 min) and the visual check `dashboard/verify/visual/run_visual_check.mjs` (8/0 earlier, not on current files).
3. Screenshots at 1280 x 800, 150% scaling, visible Chrome (helper `dashboard/verify/visual/chrome_visible.mjs`):
   Demo before connect, hologram formed (+ board photo, kept outside the project), bits at U9, at U10, chip open,
   burst at the FI, spreading, answer, live waveform after 3 runs, finished schematic, chapter 6, Hardware, Pipeline,
   Welcome. Report the torn-line schematic bug as not reproduced; ask for the user's screenshot.
4. Then part (g), the UART board link: plan in CLAUDE.md, approved on 23 December 2026.

## e. FILES THE ROUTINE WORK MUST NOT TOUCH
`dashboard/js/holo.js`, `dashboard/css/holo.css`, the hologram parts of `dashboard/js/demo.js`,
`dashboard/verify/holo/` (check and result), `rtl/`, `tb/`, `vivado_proj/`, and the verified data files:
`dashboard/js/ecc.js`, `dashboard/data/` (`burst_table.js`, `hw_data.js`, `wave_data.js`,
`schem_check.js`), and the copied Vivado files in `dashboard/verify/` (`xsim_*.txt`, `*.rpt`, `*.vcd`, logs).

## f. STANDING RULES
- Never weaken, skip or delete a check to make it pass.
- Stop and report after 2 failed tries at the same problem.
- Local commits only. Never push until the user types "push".
- Wait for "next" before committing a finished part as approved.
- Vivado only (D:\vivado\2026.1\Vivado\bin) for simulation. Ask before changing rtl/, tb/, README, report, slides,
  poster, vivado_proj/. Never show a simulated result as a board result; never estimate a number.
