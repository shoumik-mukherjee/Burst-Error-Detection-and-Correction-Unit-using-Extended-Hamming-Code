# MONDAY.md: first test of the UART link on the EDGE Artix 7 (lab checklist)

Run every command in PowerShell from the project root (the folder that holds `board\` and `dashboard\`). One command
per block. If a step fails, stop, copy what the step says to send, and send it. Do not skip ahead.

Bring: the EDGE Artix 7 board, its USB Type-B cable, the laptop with Vivado 2026.1 and Chrome (or Edge).

## 1. Bitstream present
`board\build\` is not in git. On the laptop that ran stage G2 it already exists. On any other PC, build it first
(about 2 minutes):

```powershell
& "D:\vivado\2026.1\Vivado\bin\vivado.bat" -mode batch -source board\build.tcl -log board\build\build.log -journal board\build\build.jou
```

Expected: the last lines show `BUILD DONE: ...burst_ecc_uart.bit`.
If it fails, send: the last 30 lines of `board\build\build.log`.

## 2. Power and cable
Set the power switch SW2 to USB (user manual, step 1). Connect the USB cable to the USB JTAG port U9 and switch on.
Do not connect anything to the external JTAG header J8 at the same time.
If no power LED lights up, send: a photo of the board (keep it outside the project folder; never commit it).

## 3. COM port in Device Manager
```powershell
devmgmt.msc
```

Expected (user manual): "USB Serial Converter A" and "USB Serial Converter B" under Universal Serial Bus controllers,
and "USB Serial Port (COMn)" under Ports (COM & LPT). Write down n. Also:

```powershell
powershell -ExecutionPolicy Bypass -File board\ping.ps1
```

This lists the COM ports. The board is the `USB Serial Port (COMn)` line (the Bluetooth ports are not the board).
If no USB Serial Port appears, send: a screenshot of Device Manager with both sections opened.

## 4. Program the board
```powershell
& "D:\vivado\2026.1\Vivado\bin\vivado.bat" -mode batch -source board\program.tcl -log board\build\program.log -journal board\build\program.jou
```

Expected: `PROGRAMMED OK: DONE pin is 1.` and LED D3 (led[0]) blinks once a second.
If it prints `NO BOARD FOUND`, `WRONG DEVICE` or `PROGRAMMING FAILED`, send: that line and the last 40 lines of
`board\build\program.log`. (`NO BOARD FOUND` with the board on usually means the Vivado cable drivers are missing:
the user manual's fix is Vivado's `install_drivers_wrapper.bat`.)
Note: programming loads configuration memory only. After switching the board off, run step 4 again.

## 5. Ping without the dashboard
Replace COM5 with the n from step 3:

```powershell
powershell -ExecutionPolicy Bypass -File board\ping.ps1 -Port COM5
```

Expected: board reply `5a 00 42 45 01 88`, `reply checksum ok`, `MATCH`, `ALL REPLIES MATCH`. LED D4 (led[1]) toggles
on every good frame.
Then the 4 demo runs:

```powershell
powershell -ExecutionPolicy Bypass -File board\ping.ps1 -Port COM5 -Demo
```

Expected: 5 times `MATCH` (the expected bytes are from Vivado xsim, `board\uart_frames.txt`).
If anything says `MISMATCH` or `(nothing within 500 ms)`, send: the whole output. Also say whether D3 blinks.
If the ping gets nothing back, also try the other channel: if Device Manager shows a second COM port for the board,
run the ping on it and send both outputs. Which FT2232H channel carries the UART is not stated in the user manual.

## 6. Dashboard
Close every program that has the COM port open (ping.ps1 ends by itself). Only one program can hold the port.

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" "$PWD\dashboard\index.html#/demo"
```

(Edge: `& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" "$PWD\dashboard\index.html#/demo"`.)
Web Serial works on the file:// page in the installed Chrome 159 (`dashboard\verify\board\webserial_probe_result.txt`).

1. Press **Connect board**. Chrome shows its serial-port picker: pick the `USB Serial Port (COMn)` from step 3.
2. Expected: the strip says "LIVE BOARD - EDGE Artix 7", the hologram forms, and the line under the buttons says
   `Board link open: ping a5 00 00 answered 5a 00 42 45 01 88`. If instead a red box appears ("No serial port chosen",
   "The board did not answer the ping", ...), nothing is simulated: do NOT press "Use simulation instead" for the test.
3. Run the 4 examples (buttons above Connect, then **Run it**). Each result says "The board gives", "Measured on the
   board", and below it "expected" (computed from the model) with **MATCH**. A MISMATCH is shown in red with the
   differing values: do not ignore it.
4. The live waveform below the hologram fills with one step per run (board values; syn is computed from board values).
   Open **Show details** on a result: flags bit 2 must say the copy agrees.
5. Press **Long test on the board** (7,840 runs; wire time 7,840 x 15 bytes x 86.8 us = 10.2 s, computed; the USB
   delay per exchange is not known until the board run). Expected at the end: `7,840 of 7,840 cases: 0 mismatches,
   0 link errors`. Then **Save log** (a text file in Downloads).
6. Open the **Hardware** tab: Part B "Measured on the board" now shows the ping, the runs and the long test.

If Connect shows an error, send: a screenshot of the page, and of the console (F12, Console tab).
If any result says MISMATCH, send: the saved log (step 5) and a screenshot.
Send the saved long-test log in any case: it is the board result for the report.

## 7. After the test
Switch the board off. Do not commit board photos. The board result is valid only from the saved log and the screenshots
of the real run.
