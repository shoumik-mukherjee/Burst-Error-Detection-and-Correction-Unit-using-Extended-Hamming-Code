# Burst-Error Detection and Correction using Extended Hamming Code (with Fault Injection)

## Aim
To design a circuit in Verilog that corrects and detects **burst errors** (several neighbouring bits
flipped together) using an extended Hamming (8,4) SECDED code with bit interleaving, and to test it
by injecting faults in simulation (Vivado).

## Theory (in simple words)
- **Hamming (7,4):** 4 data bits + 3 parity bits (p1, p2, p4). Each parity bit checks a group of
  positions. At the receiver the 3 checks are recomputed to get the **syndrome**. If exactly one bit
  is wrong, the syndrome is the position of that bit, so we flip it back.
- **Extended Hamming (8,4) = SECDED:** we add one more bit p0 = XOR of all other bits (overall parity).
  - syndrome = 0, parity OK -> no error
  - parity wrong -> single error -> correct the bit at position "syndrome"
  - syndrome != 0, parity OK -> double error -> **detected**, not corrected
- **Burst problem:** one codeword can fix only 1 error. A burst of 3 bits inside one codeword
  gives 3 errors, and the decoder "corrects" the wrong bit (silent wrong data).
- **Interleaving:** we send bit 0 of all 4 codewords, then bit 1 of all 4, and so on. Bits next to
  each other in the frame now belong to *different* codewords. So a burst of up to 4 bits puts at
  most 1 error in each codeword (all corrected), and a burst of 5 to 8 bits puts at most 2 errors in
  each codeword (all detected).

Codeword layout (bit position 7 ... 0): `d3 d2 d1 p4 d0 p2 p1 p0`

```
p1 = d0 ^ d1 ^ d3      p2 = d0 ^ d2 ^ d3      p4 = d1 ^ d2 ^ d3
p0 = p1 ^ p2 ^ d0 ^ p4 ^ d1 ^ d2 ^ d3
```

## Block diagram
```
 data_in[15:0]
   |  [3:0]    [7:4]    [11:8]   [15:12]
   v    v        v        v
 +-----+  +-----+  +-----+  +-----+
 | ENC0|  | ENC1|  | ENC2|  | ENC3|     4 x hamming_enc   (4 -> 8 bits)
 +-----+  +-----+  +-----+  +-----+
    cw0      cw1      cw2      cw3
     \        |        |        /
      +-------------------------+
      |       interleaver       |      frame = cw0[0],cw1[0],cw2[0],cw3[0],cw0[1],...
      +-------------------------+
                 | 32 bits
      +-------------------------+
      |     fault_injector      |<---- error_mask[31:0]  (burst from testbench)
      +-------------------------+
                 | 32 bits
      +-------------------------+
      |      deinterleaver      |
      +-------------------------+
     /        |        |        \
 +-----+  +-----+  +-----+  +-----+
 | DEC0|  | DEC1|  | DEC2|  | DEC3|     4 x hamming_dec (single_err, double_err)
 +-----+  +-----+  +-----+  +-----+
   |  data_out[15:0]
   corrected     = OR of all single_err
   uncorrectable = OR of all double_err
```

## Files
| File | What it does |
|---|---|
| `rtl/hamming_enc.v` | 4-bit data -> 8-bit codeword (dataflow) |
| `rtl/hamming_dec.v` | 8-bit codeword -> 4-bit data, `single_err`, `double_err` |
| `rtl/interleaver.v`, `rtl/deinterleaver.v` | bit interleaving (only wires) |
| `rtl/fault_injector.v` | `frame_out = frame_in ^ error_mask` |
| `rtl/burst_ecc_top.v` | top level (structural) |
| `tb/tb_hamming.v` | all 16 data values x (no error, all 8 single errors, all 28 double errors) |
| `tb/tb_burst.v` | bursts of length 1-16 at every start position, 20 data values each, with and without interleaving |

## How to run (Vivado GUI)
1. Vivado -> **Create Project** -> RTL Project -> tick "Do not specify sources at this time" -> part **xc7a50tftg256-1**.
2. **Add Sources -> Add or create design sources** -> add all 6 files in `rtl/`.
3. **Add Sources -> Add or create simulation sources** -> add both files in `tb/`.
4. In the Sources window, under *Simulation Sources*, right-click `tb_hamming` (or `tb_burst`) ->
   **Set as Top**.
5. **Run Simulation -> Run Behavioral Simulation**. The results print in the **Tcl Console**.

## Results (measured in Vivado 2026.1 xsim)
**tb_hamming:** 592 tests, **PASS = 592, FAIL = 0**.

**tb_burst** (7840 trials; CORR = data correct, DET = uncorrectable flag raised, WRONG = wrong data with no flag):

| Burst | Trials | With interleaving: CORR / DET / WRONG | Without interleaving: CORR / DET / WRONG |
|---|---|---|---|
| 1  | 640 | 640 / 0 / 0 | 640 / 0 / 0 |
| 2  | 620 | 620 / 0 / 0 | 60 / 560 / 0 |
| 3  | 600 | 600 / 0 / 0 | 0 / 120 / 480 |
| 4  | 580 | 580 / 0 / 0 | 0 / 220 / 360 |
| 5  | 560 | 0 / 560 / 0 | 0 / 120 / 440 |
| 6  | 540 | 0 / 540 / 0 | 0 / 360 / 180 |
| 7  | 520 | 0 / 520 / 0 | 0 / 240 / 280 |
| 8  | 500 | 0 / 500 / 0 | 0 / 120 / 380 |
| 9  | 480 | 0 / 480 / 0 | 0 / 240 / 240 |
| 10 | 460 | 0 / 460 / 0 | 0 / 240 / 220 |
| 11 | 440 | 0 / 440 / 0 | 0 / 200 / 240 |
| 12 | 420 | 0 / 0 / 420 | 0 / 100 / 320 |
| 13 | 400 | 0 / 160 / 240 | 0 / 200 / 200 |
| 14 | 380 | 0 / 200 / 180 | 0 / 200 / 180 |
| 15 | 360 | 0 / 240 / 120 | 0 / 160 / 200 |
| 16 | 340 | 0 / 280 / 60 | 0 / 80 / 260 |

**Why the table looks like this (with interleaving):** with 4 codewords, a burst of length L
puts about L/4 errors into each codeword.
- **1-4:** at most 1 error per codeword, so all are corrected.
- **5-8:** at most 2 errors per codeword, so the frame is always flagged.
- **9-11:** some codewords get 3 errors and are wrongly "corrected", but at least one other
  codeword gets exactly 2 errors and raises `double_err`, so the frame is still flagged.
- **12:** every codeword gets exactly 3 errors. All four decoders see odd parity, treat it as a
  single error and flip the wrong bit. No `double_err` is raised, so all 420 trials fail silently.
- **13-16:** codewords get 3 or 4 errors. A 4-error codeword is flagged only when its syndrome
  is non-zero, and that depends on which 4 bit positions were hit (the start position).
  So only some of these trials are detected.

Each count is a multiple of 20 (the 20 data values per start position). This means the outcome
depended only on the burst length and start position, not on the data value.

## FPGA board
- **Board:** EDGE Artix 7 (Invent Logics), part **xc7a50tftg256-1**. The project `vivado_proj/burst_ecc.xpr` uses this part.
- **`burst_ecc_top` after synthesis:** 41 of 32,600 LUTs (0.13%), 66 of 170 I/O, 0 registers (it is purely combinational).
- **Board build** (`board/burst_ecc_uart_top.v`, the UART wrapper around the unchanged `burst_ecc_top`): 294 LUTs and
  408 flip-flops after implementation (`dashboard/verify/board/burst_ecc_uart_top_utilization_impl.rpt`).
- **Board result:** all 7,840 cases of `tb_burst` were sent to the board over UART, and **7,840 of 7,840 matched** the
  expected result, with **0 link errors** (logs in `evidence/`).

**How to run it on the board**
1. Only once, after cloning: build the bitstream. The `.bit` file is not in the repository (`board/build/` is
   gitignored). This needs Vivado with Artix-7 device support installed. From the project root (PowerShell or cmd):
   ```
   mkdir board\build
   D:\vivado\2026.1\Vivado\bin\vivado.bat -mode batch -source board\build.tcl -log board\build\build.log -journal board\build\build.jou
   ```
   It ends with `BUILD DONE` and writes `board\build\burst_ecc_uart.bit`, the file `1_Program_Board.bat` loads.
2. Plug in the USB cable, switch the board on and double-click `1_Program_Board.bat`. It should print `BOARD PROGRAMMED`.
3. Double-click `2_Open_Dashboard.bat`. It opens the dashboard demo in Chrome or Edge (the board link needs Web Serial).
4. Click **Connect** and pick the board's serial port.

On another computer, change the Vivado path in the build command and inside `1_Program_Board.bat` (`D:\vivado\2026.1\Vivado\bin\vivado.bat`).

## Conclusion
- The (8,4) SECDED codec on its own corrects every single-bit error and detects every double-bit
  error (592/592 tests passed).
- Without interleaving, only 1-bit bursts are always corrected. Every burst length from 3 to 16
  gave silent wrong data in 33%-80% of trials (e.g. 480/600 for a 3-bit burst).
- **Final measured capability with 4-way bit interleaving:**

| Burst length | Result |
|---|---|
| 1-4   | **always corrected** (100%) |
| 5-11  | **always detected** (100%, 0 silent errors) |
| 12    | **always fails silently** (420/420 wrong, no flag) |
| 13-16 | **partly detected, rest silent**: detected 40% / 53% / 67% / 82%, silent 60% / 47% / 33% / 18% for lengths 13 / 14 / 15 / 16 |

- The interleaver and deinterleaver are only wires (no extra gates). They turn the code from
  failing on most 3-bit bursts into one that safely handles every burst up to 11 bits.
  The design should **not** be trusted for bursts of 12 bits or more.
