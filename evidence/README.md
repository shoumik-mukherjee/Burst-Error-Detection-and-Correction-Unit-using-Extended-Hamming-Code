# evidence/: board results measured on the EDGE Artix 7 (xc7a50tftg256-1)

Both logs were written by the dashboard (`dashboard/js/board.js`, "Long test on the board" then "Save log") while the
board was connected over UART (115200 8N1, USB 403:6010). They are unchanged copies of the saved files.
Each log runs the 7,840 cases of tb/tb_burst.v as command 01 frames and compares every reply with the JavaScript
model `dashboard/js/ecc.js` (itself checked against Vivado xsim).

| Log | Bitstream | SHA-256 of the bitstream |
|---|---|---|
| `board_long_test_2026-12-21T05-58-42-796Z.txt` | v1: UART link only (`board/build/burst_ecc_uart_v1.bit`) | `4b5af80fbba940bdb29b7aa15e192099d4001497af6f5da2c18f8b8eaf3ab5a6` |
| `board_long_test_2026-12-21T07-11-21-027Z.txt` | current: UART link + 7-segment display + flag LEDs D5/D6 (`board/build/burst_ecc_uart.bit`) | `86e8c69174ccd7f51cc221f4f2c08f262bdc6b49861fb5079d77187de2a998e2` |

The bitstreams themselves are not in git (board/build/ is ignored); the hashes were computed from the files on the
build computer. The current bitstream was written at 06:57:22 UTC (file time), before the second log started (07:11:21 UTC).

## Result of each log (measured on the EDGE Artix 7 over UART)
Both logs: `CASES 7840 of 7840`, `MISMATCHES 0`, `LINK ERRORS 0`; board verdicts CORRECTED 2440, DETECTED 4380,
SILENT ERROR 1020. Ping: TX `a5 00 00`, RX `5a 00 42 45 01 88`. Run time: 2 min 6 s (v1) and 2 min 6 s (current).

## Display check (second log, current bitstream)
The last case of the second log is case 7840: data `90c0`, mask `ffff0000`, reply `5a 00 7e 2e 00 ac`
(data_out `7e2e`, flags 00: SILENT ERROR, both the board and the model). The board's 7-segment display then showed
`7E2E`, the data_out of that reply (observed on the board, not written in the log). The state of the flag LEDs
D5 / D6 at that moment is not recorded.
