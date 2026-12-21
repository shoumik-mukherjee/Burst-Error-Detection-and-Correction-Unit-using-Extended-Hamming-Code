// board/burst_ecc_uart_top.v -- UART link to burst_ecc_top for the EDGE Artix 7 board (xc7a50tftg256-1).
// burst_ecc_top (rtl/) is instantiated UNCHANGED. 115200 8N1 from the 50 MHz clock (divisor 434).
//
// Frames from the PC (chk = sum of the bytes after the marker, mod 256; data and mask most significant byte first):
//   Ping            : A5 00 chk                                   (A5 00 00)
//   Run             : A5 01 dH dL m3 m2 m1 m0 chk                 (9 bytes)
//   Run, detailed   : A5 02 dH dL m3 m2 m1 m0 chk                 (9 bytes)
// Replies (chk = sum of the bytes after 5A, mod 256):
//   Ping            : 5A 00 42 45 01 chk                          ('B' 'E', version 01; chk = 88)
//   Run             : 5A status doH doL flags chk                 (6 bytes)
//   Run, detailed   : 5A status doH doL flags cw0 cw1 cw2 cw3 ftx(4) frx(4) rcw0 rcw1 rcw2 rcw3 sede chk  (23 bytes)
//   Errors          : 5A 01 00 00 00 01 (bad checksum), 5A 02 00 00 00 02 (unknown command)
//   flags: bit 0 = corrected, bit 1 = uncorrectable (both from burst_ecc_top),
//          bit 2 = the structural copy below disagrees with burst_ecc_top (expected 0), bits 7..3 = 0
//   sede : bit k = single_err of decoder k, bit 4+k = double_err of decoder k (k = 0..3)
//   ftx / frx: frame_tx / frame_rx, most significant byte first.
// Example (12-bit burst at bit 12): A5 01 A3 C5 00 FF F0 00 58 (01+A3+C5+00+FF+F0+00 = 0x358 -> 58)
//                          reply:   5A 00 90 F6 01 87
//
// Receiver rules: bytes other than A5 are ignored while idle. A frame not finished within TIMEOUT_CLKS (50 ms) of its
// last byte, or a byte with a bad stop bit, drops the frame without a reply. Bad checksum: reply 01, burst_ecc_top
// inputs are not changed. Unknown command: reply 02 straight after the command byte, then every byte is dropped until
// the line has been quiet for 50 ms. Bytes that arrive while a reply is being sent are dropped (half-duplex).
//
// The detailed reply needs internal wires of burst_ecc_top that are not ports. rtl/ stays unchanged, so the wrapper
// wires a second structural copy of the rtl/ sub-modules from the same registers; flags bit 2 reports any difference
// between the copy's data_out / corrected / uncorrectable and burst_ecc_top's.
//
// LEDs: led[0] blinks (0.5 s on, 0.5 s off) while the bitstream runs; led[1] toggles on every frame with a good
// checksum and a known command; led[2] = corrected and led[3] = uncorrectable of the LAST valid run (cmd 01 or 02).
// 7-segment display (4 digits, common anode; official EDGE XDC rev 2.1): data_out of the LAST valid run in hex.
// digit[0] = DISP1 = LEFT digit = data_out[15:12] ... digit[3] = DISP4 = right digit = data_out[3:0].
// Seven_Seg[0..6] = segments A..G, Seven_Seg[7] = DP (always off).
// Before the first valid run after power-up every digit shows a dash (segment G) and led[2], led[3] are off.
// A ping, a bad checksum, an unknown command or a dropped frame changes neither the display nor led[2] / led[3].
// Multiplexing: the selected digit = refresh counter bits [REFRESH_BITS-1 -: 2]; with REFRESH_BITS = 16 each digit is
// lit for 2^14 clocks (327.68 us) and the whole display is refreshed every 2^16 clocks = 1.31072 ms (762.9 Hz at
// 50 MHz), far above the ~60 Hz where flicker becomes visible, and slow enough for the NPN anode transistors.
// Polarity (set ONLY by these two parameters): XDC page "Seven_Seg[7:0]: 0 = segment on" -> SEG_ACTIVE_LOW = 1;
// "digit[3:0]: 1 = digit on (each anode is switched by an NPN transistor)" -> DIGIT_ACTIVE_HIGH = 1.
// A digit that is not selected drives its line to the off level (low with DIGIT_ACTIVE_HIGH = 1); in the first clock
// after configuration no digit is selected, so all four digit lines are low.

module burst_ecc_uart_top #(
    parameter CLKS_PER_BIT   = 434,          // 50,000,000 / 115,200 = 434.03
    parameter TIMEOUT_CLKS   = 2_500_000,    // 50 ms at 50 MHz
    parameter HEARTBEAT_CLKS = 25_000_000,   // 0.5 s at 50 MHz
    parameter REFRESH_BITS   = 16,           // display refresh = 50 MHz / 2^16 = 762.9 Hz (each digit 190.7 Hz duty 1/4)
    parameter SEG_ACTIVE_LOW    = 1,         // 1: Seven_Seg = 0 lights a segment (XDC: "0 = segment on")
    parameter DIGIT_ACTIVE_HIGH = 1          // 1: digit = 1 turns a digit on (XDC: "1 = digit on", NPN transistor)
) (
    input        clk,
    input        usb_uart_rxd,               // PC -> FPGA (pin D4)
    output       usb_uart_txd,               // FPGA -> PC (pin C4)
    output [3:0] led,                        // led[0] J3 D3, led[1] H3 D4, led[2] J1 D5 corrected, led[3] K1 D6 uncorrectable
    output [7:0] Seven_Seg,                  // [0] A ... [6] G, [7] DP (never lit)
    output [3:0] digit                       // digit[0] = left (data_out[15:12]) ... digit[3] = right (data_out[3:0])
);
    // ------------------------------------------------------------------ UART
    wire [7:0] rx_byte;
    wire       rx_valid, rx_ferr;
    reg        tx_go   = 1'b0;
    reg  [7:0] tx_byte = 8'd0;
    wire       tx_busy;

    uart_rx #(.CLKS_PER_BIT(CLKS_PER_BIT)) RX (.clk(clk), .rxd(usb_uart_rxd),
                                               .data(rx_byte), .valid(rx_valid), .frame_err(rx_ferr));
    uart_tx #(.CLKS_PER_BIT(CLKS_PER_BIT)) TX (.clk(clk), .start(tx_go), .data(tx_byte),
                                               .txd(usb_uart_txd), .busy(tx_busy));

    // ------------------------------------------------------------------ the design, unchanged
    reg  [15:0] data_reg = 16'd0;
    reg  [31:0] mask_reg = 32'd0;
    wire [15:0] top_out;
    wire        top_corr, top_unc;

    burst_ecc_top DUT (.data_in(data_reg), .error_mask(mask_reg),
                       .data_out(top_out), .corrected(top_corr), .uncorrectable(top_unc));

    // ------------------------------------------------------------------ structural copy for the detailed reply
    wire [7:0]  c_cw0, c_cw1, c_cw2, c_cw3;
    wire [31:0] c_ftx, c_frx;
    wire [7:0]  c_rcw0, c_rcw1, c_rcw2, c_rcw3;
    wire [15:0] c_out;
    wire        c_se0, c_se1, c_se2, c_se3, c_de0, c_de1, c_de2, c_de3;

    hamming_enc    CENC0 (.data(data_reg[3:0]),   .cw(c_cw0));
    hamming_enc    CENC1 (.data(data_reg[7:4]),   .cw(c_cw1));
    hamming_enc    CENC2 (.data(data_reg[11:8]),  .cw(c_cw2));
    hamming_enc    CENC3 (.data(data_reg[15:12]), .cw(c_cw3));
    interleaver    CIL   (.cw0(c_cw0), .cw1(c_cw1), .cw2(c_cw2), .cw3(c_cw3), .frame(c_ftx));
    fault_injector CFI   (.frame_in(c_ftx), .error_mask(mask_reg), .frame_out(c_frx));
    deinterleaver  CDIL  (.frame(c_frx), .cw0(c_rcw0), .cw1(c_rcw1), .cw2(c_rcw2), .cw3(c_rcw3));
    hamming_dec    CDEC0 (.cw(c_rcw0), .data(c_out[3:0]),   .single_err(c_se0), .double_err(c_de0));
    hamming_dec    CDEC1 (.cw(c_rcw1), .data(c_out[7:4]),   .single_err(c_se1), .double_err(c_de1));
    hamming_dec    CDEC2 (.cw(c_rcw2), .data(c_out[11:8]),  .single_err(c_se2), .double_err(c_de2));
    hamming_dec    CDEC3 (.cw(c_rcw3), .data(c_out[15:12]), .single_err(c_se3), .double_err(c_de3));

    wire c_corr = c_se0 | c_se1 | c_se2 | c_se3;
    wire c_unc  = c_de0 | c_de1 | c_de2 | c_de3;
    wire copy_differs = (c_out != top_out) | (c_corr != top_corr) | (c_unc != top_unc);

    // ------------------------------------------------------------------ frame state machine
    localparam S_IDLE = 3'd0, S_CMD = 3'd1, S_PAY = 3'd2, S_EXEC = 3'd3, S_REPLY = 3'd4, S_DRAIN = 3'd5;
    reg [2:0]  st       = S_IDLE;
    reg [2:0]  after    = S_IDLE;     // state after the reply
    reg [7:0]  cmd      = 8'd0;
    reg [7:0]  sum      = 8'd0;       // running checksum of the received bytes
    reg [2:0]  need     = 3'd0;       // bytes still to come (payload + chk)
    reg [47:0] pay      = 48'd0;      // dH dL m3 m2 m1 m0
    reg [21:0] tmo      = 22'd0;      // timeout counter

    // reply fields
    reg [7:0]  r_status = 8'd0;
    reg [15:0] r_do     = 16'd0;
    reg [7:0]  r_flags  = 8'd0;
    reg [31:0] r_cw     = 32'd0;      // {cw3, cw2, cw1, cw0}
    reg [31:0] r_ftx    = 32'd0;
    reg [31:0] r_frx    = 32'd0;
    reg [31:0] r_rcw    = 32'd0;      // {rcw3, rcw2, rcw1, rcw0}
    reg [7:0]  r_sede   = 8'd0;
    reg [4:0]  r_len    = 5'd0;       // 6 or 23
    reg [4:0]  r_idx    = 5'd0;
    reg [7:0]  r_sum    = 8'd0;

    reg        led1     = 1'b0;

    // last valid run, for the display and led[2], led[3]
    reg        shown    = 1'b0;       // 0 until the first valid run after power-up
    reg [15:0] show_do  = 16'd0;
    reg        show_c   = 1'b0;
    reg        show_u   = 1'b0;

    // reply byte r_idx (the last byte, the checksum, is r_sum)
    reg [7:0] r_byte;
    always @(*) begin
        case (r_idx)
            5'd0:  r_byte = 8'h5A;
            5'd1:  r_byte = r_status;
            5'd2:  r_byte = r_do[15:8];
            5'd3:  r_byte = r_do[7:0];
            5'd4:  r_byte = r_flags;
            5'd5:  r_byte = r_cw[7:0];
            5'd6:  r_byte = r_cw[15:8];
            5'd7:  r_byte = r_cw[23:16];
            5'd8:  r_byte = r_cw[31:24];
            5'd9:  r_byte = r_ftx[31:24];
            5'd10: r_byte = r_ftx[23:16];
            5'd11: r_byte = r_ftx[15:8];
            5'd12: r_byte = r_ftx[7:0];
            5'd13: r_byte = r_frx[31:24];
            5'd14: r_byte = r_frx[23:16];
            5'd15: r_byte = r_frx[15:8];
            5'd16: r_byte = r_frx[7:0];
            5'd17: r_byte = r_rcw[7:0];
            5'd18: r_byte = r_rcw[15:8];
            5'd19: r_byte = r_rcw[23:16];
            5'd20: r_byte = r_rcw[31:24];
            5'd21: r_byte = r_sede;
            default: r_byte = 8'h00;
        endcase
    end

    always @(posedge clk) begin
        tx_go <= 1'b0;
        case (st)
            S_IDLE: begin
                tmo <= 22'd0;
                if (rx_valid && rx_byte == 8'hA5) st <= S_CMD;
            end

            S_CMD: begin
                if (rx_ferr || tmo == TIMEOUT_CLKS - 1) st <= S_IDLE;          // drop the frame, no reply
                else if (rx_valid) begin
                    tmo <= 22'd0;
                    cmd <= rx_byte;
                    sum <= rx_byte;
                    if (rx_byte == 8'h00) begin
                        need <= 3'd1;
                        st   <= S_PAY;
                    end else if (rx_byte == 8'h01 || rx_byte == 8'h02) begin
                        need <= 3'd7;
                        st   <= S_PAY;
                    end else begin                                             // unknown command
                        r_status <= 8'h02; r_do <= 16'd0; r_flags <= 8'd0;
                        r_len <= 5'd6; r_idx <= 5'd0; r_sum <= 8'd0;
                        after <= S_DRAIN;
                        st    <= S_REPLY;
                    end
                end else
                    tmo <= tmo + 22'd1;
            end

            S_PAY: begin
                if (rx_ferr || tmo == TIMEOUT_CLKS - 1) st <= S_IDLE;
                else if (rx_valid) begin
                    tmo  <= 22'd0;
                    need <= need - 3'd1;
                    if (need != 3'd1) begin                                    // a payload byte
                        pay <= {pay[39:0], rx_byte};
                        sum <= sum + rx_byte;
                    end else begin                                             // the checksum byte
                        r_idx <= 5'd0; r_sum <= 8'd0; r_len <= 5'd6;
                        after <= S_IDLE;
                        if (rx_byte != sum) begin
                            r_status <= 8'h01; r_do <= 16'd0; r_flags <= 8'd0;
                            st <= S_REPLY;
                        end else if (cmd == 8'h00) begin
                            r_status <= 8'h00; r_do <= 16'h4245; r_flags <= 8'h01;   // 'B' 'E' version 01
                            led1 <= ~led1;
                            st <= S_REPLY;
                        end else begin
                            data_reg <= pay[47:32];
                            mask_reg <= pay[31:0];
                            led1 <= ~led1;
                            st <= S_EXEC;
                        end
                    end
                end else
                    tmo <= tmo + 22'd1;
            end

            S_EXEC: begin                                                      // data_reg / mask_reg hold the new run
                r_status <= 8'h00;
                r_do     <= top_out;
                r_flags  <= {5'd0, copy_differs, top_unc, top_corr};
                r_cw     <= {c_cw3, c_cw2, c_cw1, c_cw0};
                r_ftx    <= c_ftx;
                r_frx    <= c_frx;
                r_rcw    <= {c_rcw3, c_rcw2, c_rcw1, c_rcw0};
                r_sede   <= {c_de3, c_de2, c_de1, c_de0, c_se3, c_se2, c_se1, c_se0};
                r_len    <= (cmd == 8'h02) ? 5'd23 : 5'd6;
                shown    <= 1'b1;
                show_do  <= top_out;
                show_c   <= top_corr;
                show_u   <= top_unc;
                st       <= S_REPLY;
            end

            S_REPLY: begin                                                     // received bytes are ignored here
                if (!tx_busy && !tx_go) begin
                    if (r_idx == r_len) begin
                        tmo <= 22'd0;
                        st  <= after;
                    end else begin
                        tx_byte <= (r_idx == r_len - 5'd1) ? r_sum : r_byte;
                        if (r_idx != 5'd0) r_sum <= r_sum + r_byte;
                        tx_go <= 1'b1;
                        r_idx <= r_idx + 5'd1;
                    end
                end
            end

            S_DRAIN: begin                                                     // wait for 50 ms of quiet
                if (rx_valid || rx_ferr) tmo <= 22'd0;
                else if (tmo == TIMEOUT_CLKS - 1) st <= S_IDLE;
                else tmo <= tmo + 22'd1;
            end

            default: st <= S_IDLE;
        endcase
    end

    // ------------------------------------------------------------------ LEDs
    reg [24:0] hb  = 25'd0;
    reg        led0 = 1'b0;
    always @(posedge clk) begin
        if (hb == HEARTBEAT_CLKS - 1) begin
            hb   <= 25'd0;
            led0 <= ~led0;
        end else
            hb <= hb + 25'd1;
    end
    assign led = {show_u, show_c, led1, led0};

    // ------------------------------------------------------------------ 7-segment display
    reg  [REFRESH_BITS-1:0] refresh = {REFRESH_BITS{1'b0}};
    always @(posedge clk) refresh <= refresh + 1'b1;
    wire [1:0] sel = refresh[REFRESH_BITS-1 -: 2];     // selected digit 0 (left) .. 3 (right)

    reg [3:0] nib;
    always @(*) begin
        case (sel)
            2'd0: nib = show_do[15:12];
            2'd1: nib = show_do[11:8];
            2'd2: nib = show_do[7:4];
            default: nib = show_do[3:0];
        endcase
    end

    reg [6:0] seg_on;                 // 1 = segment lit, bit 0 = a ... bit 6 = g
    always @(*) begin
        if (!shown) seg_on = 7'b1000000;                   // dash
        else case (nib)
            4'h0: seg_on = 7'b0111111;  4'h1: seg_on = 7'b0000110;
            4'h2: seg_on = 7'b1011011;  4'h3: seg_on = 7'b1001111;
            4'h4: seg_on = 7'b1100110;  4'h5: seg_on = 7'b1101101;
            4'h6: seg_on = 7'b1111101;  4'h7: seg_on = 7'b0000111;
            4'h8: seg_on = 7'b1111111;  4'h9: seg_on = 7'b1101111;
            4'hA: seg_on = 7'b1110111;  4'hB: seg_on = 7'b1111100;
            4'hC: seg_on = 7'b0111001;  4'hD: seg_on = 7'b1011110;
            4'hE: seg_on = 7'b1111001;  default: seg_on = 7'b1110001;   // F
        endcase
    end

    // registered outputs (no glitches on the pins); one clock behind the refresh counter
    reg [6:0] seg_q = 7'd0;           // 1 = lit
    reg [3:0] dig_q = 4'd0;           // 1 = selected; none selected at configuration
    always @(posedge clk) begin
        seg_q <= seg_on;
        dig_q <= 4'b0001 << sel;
    end
    wire [7:0] seg_lit = {1'b0, seg_q};                // DP never lit
    assign Seven_Seg = SEG_ACTIVE_LOW    ? ~seg_lit : seg_lit;
    assign digit     = DIGIT_ACTIVE_HIGH ?  dig_q   : ~dig_q;
endmodule
