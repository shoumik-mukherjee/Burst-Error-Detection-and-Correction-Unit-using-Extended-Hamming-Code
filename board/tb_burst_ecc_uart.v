// board/tb_burst_ecc_uart.v -- Vivado xsim testbench for board/burst_ecc_uart_top.v (compile with xvlog -sv).
// Sends real UART frames (bit by bit on usb_uart_rxd, 434 clocks per bit at 50 MHz) and decodes usb_uart_txd with its
// own receiver. Every expected reply is built from a SEPARATE reference instance of burst_ecc_top (rtl/, unchanged) and,
// for the detailed reply, a reference copy of the rtl/ sub-modules. The wrapper uses its real parameters
// (divisor 434, timeout 50 ms), so the simulated design is the bitstream design.
//
// Tests (fixed in the approved design):
//   1 ping            2 the 4 demo examples (0xA3C5, burst at bit 12: none, 4, 8, 12 bits), cmd 01 and cmd 02
//   3 bad checksum (and burst_ecc_top inputs unchanged)   4 unknown command (reply 02, then bytes dropped for 50 ms)
//   5 half frame (no reply, then a ping works)            6 junk bytes before A5
//   7 back-to-back frames                                 8 baud margin: frames sent 2 % fast and 2 % slow
//   9 sweep on 0xA3C5: every burst length 1-32 at every start (528 runs, cmd 01) + length 1-32 at start 0 (cmd 02)
// Pass criteria: every reply byte equals the expected byte; every expected reply has exactly 6 (or 23) bytes and
// arrives within 200 ms; no reply where none is expected; flags bit 2 = 0 (part of the expected bytes); no framing
// error on the reply line. One check = one byte compared, plus one per reply length, plus the extra checks named below.
// Output: uart_frames.txt (every frame and reply), uart_sim_result.txt ("UART TB: N checks, FAILED F").

`timescale 1ns/1ps
module tb_burst_ecc_uart;
    localparam real CLK_NS  = 20.0;
    localparam real BIT_NS  = 434 * CLK_NS;          // 8680 ns
    localparam real MS      = 1.0e6;                 // ns per ms
    localparam real WAIT_NS = 200.0 * MS;            // reply deadline

    // ------------------------------------------------------------------ DUT
    reg clk = 1'b0;
    always #(CLK_NS / 2) clk = ~clk;
    reg  rxd = 1'b1;
    wire txd;
    wire [1:0] led;
    burst_ecc_uart_top DUT (.clk(clk), .usb_uart_rxd(rxd), .usb_uart_txd(txd), .led(led));

    // ------------------------------------------------------------------ reference
    reg  [15:0] rd = 16'd0;
    reg  [31:0] rm = 32'd0;
    wire [15:0] r_out;
    wire        r_c, r_u;
    burst_ecc_top REF (.data_in(rd), .error_mask(rm), .data_out(r_out), .corrected(r_c), .uncorrectable(r_u));

    wire [7:0]  e_cw0, e_cw1, e_cw2, e_cw3, e_rcw0, e_rcw1, e_rcw2, e_rcw3;
    wire [31:0] e_ftx, e_frx;
    wire [15:0] e_out;
    wire        e_se0, e_se1, e_se2, e_se3, e_de0, e_de1, e_de2, e_de3;
    hamming_enc    RE0 (.data(rd[3:0]),   .cw(e_cw0));
    hamming_enc    RE1 (.data(rd[7:4]),   .cw(e_cw1));
    hamming_enc    RE2 (.data(rd[11:8]),  .cw(e_cw2));
    hamming_enc    RE3 (.data(rd[15:12]), .cw(e_cw3));
    interleaver    RIL (.cw0(e_cw0), .cw1(e_cw1), .cw2(e_cw2), .cw3(e_cw3), .frame(e_ftx));
    fault_injector RFI (.frame_in(e_ftx), .error_mask(rm), .frame_out(e_frx));
    deinterleaver  RDL (.frame(e_frx), .cw0(e_rcw0), .cw1(e_rcw1), .cw2(e_rcw2), .cw3(e_rcw3));
    hamming_dec    RD0 (.cw(e_rcw0), .data(e_out[3:0]),   .single_err(e_se0), .double_err(e_de0));
    hamming_dec    RD1 (.cw(e_rcw1), .data(e_out[7:4]),   .single_err(e_se1), .double_err(e_de1));
    hamming_dec    RD2 (.cw(e_rcw2), .data(e_out[11:8]),  .single_err(e_se2), .double_err(e_de2));
    hamming_dec    RD3 (.cw(e_rcw3), .data(e_out[15:12]), .single_err(e_se3), .double_err(e_de3));

    // ------------------------------------------------------------------ receiver on usb_uart_txd (independent)
    byte unsigned rxq[$];
    int framing_errs = 0;
    initial begin : RXP
        byte unsigned b;
        forever begin
            @(negedge txd);
            #(BIT_NS * 1.5);
            for (int i = 0; i < 8; i++) begin
                b[i] = txd;
                #(BIT_NS);
            end
            if (txd !== 1'b1) framing_errs++;            // middle of the stop bit
            rxq.push_back(b);
        end
    end

    // ------------------------------------------------------------------ helpers
    int checks = 0, failed = 0, n_tests = 0;
    int ff, fr;

    function automatic string hexs(byte unsigned q[$]);
        string s = "";
        foreach (q[i]) s = {s, (i ? " " : ""), $sformatf("%02x", q[i])};
        return s;
    endfunction

    function automatic byte unsigned sum8(byte unsigned q[$], int from, int to);   // q[from..to] mod 256
        byte unsigned s = 0;
        for (int i = from; i <= to; i++) s += q[i];
        return s;
    endfunction

    function automatic string okstr(input bit ok);
        string s;
        if (ok) s = "OK"; else s = "FAIL";
        return s;
    endfunction

    task automatic send_byte(input byte unsigned b, input real bit_ns);
        rxd = 1'b0; #(bit_ns);
        for (int i = 0; i < 8; i++) begin rxd = b[i]; #(bit_ns); end
        rxd = 1'b1; #(bit_ns);
    endtask

    task automatic send(input byte unsigned f[$], input real bit_ns);
        foreach (f[i]) send_byte(f[i], bit_ns);
    endtask

    typedef byte unsigned bq_t[$];

    // run frame for cmd, data, mask; chk = sum of bytes after the marker
    function automatic bq_t run_frame(input byte unsigned cmd, input [15:0] d, input [31:0] m);
        bq_t f;
        byte unsigned c;
        f = '{8'hA5, cmd, d[15:8], d[7:0], m[31:24], m[23:16], m[15:8], m[7:0]};
        c = sum8(f, 1, 7);
        f.push_back(c);
        return f;
    endfunction

    // expected run reply from the reference (rd / rm must be set and settled)
    function automatic bq_t run_reply(input byte unsigned cmd);
        bq_t e;
        byte unsigned c, dh, dl, fl, sede;
        dh   = r_out[15:8];
        dl   = r_out[7:0];
        fl   = {6'd0, r_u, r_c};
        sede = {e_de3, e_de2, e_de1, e_de0, e_se3, e_se2, e_se1, e_se0};
        e = '{8'h5A, 8'h00, dh, dl, fl};
        if (cmd == 8'h02) begin
            e.push_back(e_cw0); e.push_back(e_cw1); e.push_back(e_cw2); e.push_back(e_cw3);
            e.push_back(e_ftx[31:24]); e.push_back(e_ftx[23:16]); e.push_back(e_ftx[15:8]); e.push_back(e_ftx[7:0]);
            e.push_back(e_frx[31:24]); e.push_back(e_frx[23:16]); e.push_back(e_frx[15:8]); e.push_back(e_frx[7:0]);
            e.push_back(e_rcw0); e.push_back(e_rcw1); e.push_back(e_rcw2); e.push_back(e_rcw3);
            e.push_back(sede);
        end
        c = sum8(e, 1, e.size() - 1);
        e.push_back(c);
        return e;
    endfunction

    // one exchange: send tx at bit_ns, wait for exp.size() bytes (deadline 200 ms after the frame), then 3 byte times
    // more to catch extra bytes (0 bytes expected: wait the full 200 ms). Writes one line to uart_frames.txt.
    task automatic xact(input string test, input string info, input byte unsigned tx[$], input byte unsigned exp[$],
                        input real bit_ns, input bit settle);
        real t0;
        byte unsigned got[$];
        bit ok = 1;
        n_tests++;
        rxq.delete();
        send(tx, bit_ns);
        t0 = $realtime;
        if (exp.size() == 0) #(WAIT_NS);
        else begin
            while (rxq.size() < exp.size() && ($realtime - t0) < WAIT_NS) #(BIT_NS);
            if (settle) #(BIT_NS * 30);
            else wait (txd === 1'b1);
        end
        got = rxq;
        checks++;
        if (got.size() != exp.size()) begin
            ok = 0;
            $display("FAIL %s %s: %0d reply bytes, expected %0d", test, info, got.size(), exp.size());
        end
        for (int i = 0; i < exp.size(); i++) begin
            checks++;
            if (i >= got.size()) begin
                ok = 0;
                $display("FAIL %s %s: byte %0d expected %02x got none", test, info, i, exp[i]);
            end else if (got[i] !== exp[i]) begin
                ok = 0;
                $display("FAIL %s %s: byte %0d expected %02x got %02x", test, info, i, exp[i], got[i]);
            end
        end
        if (!ok) failed++;
        $fdisplay(ff, "%s | %s | TX %s | RX %s | EXP %s | %s", test, info, hexs(tx), hexs(got), hexs(exp),
                  okstr(ok));
    endtask

    task automatic check(input string what, input bit cond);
        checks++;
        if (!cond) begin failed++; $display("FAIL %s", what); end
        $fdisplay(ff, "CHECK | %s | %s", what, okstr(cond));
    endtask

    task automatic do_run(input string test, input byte unsigned cmd, input [15:0] d, input [31:0] m,
                          input real bit_ns, input bit settle);
        byte unsigned f[$], e[$];
        rd = d; rm = m; #1;
        f = run_frame(cmd, d, m);
        e = run_reply(cmd);
        xact(test, $sformatf("cmd=%02x data=%04x mask=%08x", cmd, d, m), f, e, bit_ns, settle);
    endtask

    byte unsigned PING_R[$];          // ping reply 5A 00 42 45 01 88, set at time 0

    // ------------------------------------------------------------------ tests
    initial begin
        byte unsigned f[$];
        reg [15:0] keep_d;
        reg [31:0] keep_m;
        int lens[4];
        PING_R = '{8'h5A, 8'h00, 8'h42, 8'h45, 8'h01, 8'h88};
        ff = $fopen("uart_frames.txt", "w");
        $fdisplay(ff, "# board/uart_frames.txt -- written by board/tb_burst_ecc_uart.v in Vivado xsim.");
        $fdisplay(ff, "# test | info | TX bytes sent | RX bytes received | EXP bytes expected (reference burst_ecc_top) | OK/FAIL");
        $fdisplay(ff, "# baud: bit time 8680 ns (434 clocks of 20 ns) unless info says otherwise. Hex bytes in wire order.");
        #(BIT_NS * 20);

        // 1 ping
        xact("1-ping", "cmd=00", '{8'hA5, 8'h00, 8'h00}, PING_R, BIT_NS, 1);

        // 2 demo examples, burst starts at bit 12
        lens = '{0, 4, 8, 12};
        foreach (lens[i]) begin
            do_run($sformatf("2-demo-%0d", lens[i]), 8'h01, 16'hA3C5, ((32'd1 << lens[i]) - 1) << 12, BIT_NS, 1);
            do_run($sformatf("2-demo-%0d", lens[i]), 8'h02, 16'hA3C5, ((32'd1 << lens[i]) - 1) << 12, BIT_NS, 1);
        end
        check("2-demo-12 data_out = 0x90F6 (CLAUDE.md)", r_out == 16'h90F6 && r_c == 1'b1 && r_u == 1'b0);

        // 3 bad checksum: correct chk would be 0x69 for 01 A3 C5 00 00 F0 00 -> send 0xFF
        keep_d = DUT.data_reg; keep_m = DUT.mask_reg;
        xact("3-badchk", "cmd=01 data=a3c5 mask=0000f000 chk=ff (right: 69)",
             '{8'hA5, 8'h01, 8'hA3, 8'hC5, 8'h00, 8'h00, 8'hF0, 8'h00, 8'hFF},
             '{8'h5A, 8'h01, 8'h00, 8'h00, 8'h00, 8'h01}, BIT_NS, 1);
        check("3-badchk burst_ecc_top data_in unchanged", DUT.data_reg === keep_d);
        check("3-badchk burst_ecc_top error_mask unchanged", DUT.mask_reg === keep_m);

        // 4 unknown command: reply straight after the command byte, then 50 ms of dropping
        xact("4-unknown", "cmd=7f", '{8'hA5, 8'h7F}, '{8'h5A, 8'h02, 8'h00, 8'h00, 8'h00, 8'h02}, BIT_NS, 1);
        xact("4-drain", "ping sent during the 50 ms drain: dropped", '{8'hA5, 8'h00, 8'h00}, {}, BIT_NS, 1);
        xact("4-after", "ping after the drain", '{8'hA5, 8'h00, 8'h00}, PING_R, BIT_NS, 1);

        // 5 half frame
        xact("5-half", "A5 01 A3 then silence: dropped after 50 ms", '{8'hA5, 8'h01, 8'hA3}, {}, BIT_NS, 1);
        xact("5-after", "ping after the half frame", '{8'hA5, 8'h00, 8'h00}, PING_R, BIT_NS, 1);

        // 6 junk before the marker
        xact("6-junk", "00 ff 5a 13 then a ping", '{8'h00, 8'hFF, 8'h5A, 8'h13, 8'hA5, 8'h00, 8'h00}, PING_R, BIT_NS, 1);

        // 7 back-to-back: the next frame starts as soon as the last reply byte has been received
        do_run("7-b2b", 8'h01, 16'h1234, 32'h0000000F, BIT_NS, 0);
        do_run("7-b2b", 8'h02, 16'hFFFF, 32'hF0000000, BIT_NS, 0);
        do_run("7-b2b", 8'h01, 16'h0000, 32'hFFFFFFFF, BIT_NS, 0);
        xact("7-b2b", "ping", '{8'hA5, 8'h00, 8'h00}, PING_R, BIT_NS, 1);

        // 8 baud margin
        foreach (lens[i]) begin
            do_run($sformatf("8-fast2pct-%0d", lens[i]), 8'h01, 16'hA3C5, ((32'd1 << lens[i]) - 1) << 12, BIT_NS * 0.98, 1);
            do_run($sformatf("8-slow2pct-%0d", lens[i]), 8'h01, 16'hA3C5, ((32'd1 << lens[i]) - 1) << 12, BIT_NS * 1.02, 1);
        end

        // 9 sweep on 0xA3C5
        for (int len = 1; len <= 32; len++)
            for (int start = 0; start <= 32 - len; start++)
                do_run($sformatf("9-sweep-%0d-%0d", len, start), 8'h01, 16'hA3C5,
                       (len == 32) ? 32'hFFFFFFFF : (((32'd1 << len) - 1) << start), BIT_NS, 1);
        for (int len = 1; len <= 32; len++)
            do_run($sformatf("9-detail-%0d-0", len), 8'h02, 16'hA3C5,
                   (len == 32) ? 32'hFFFFFFFF : ((32'd1 << len) - 1), BIT_NS, 1);

        #(BIT_NS * 30);
        check("no framing error on usb_uart_txd", framing_errs == 0);

        fr = $fopen("uart_sim_result.txt", "w");
        $fdisplay(fr, "board/uart_sim_result.txt -- Vivado xsim, board/tb_burst_ecc_uart.v on board/burst_ecc_uart_top.v");
        $fdisplay(fr, "exchanges: %0d (frames and replies in board/uart_frames.txt)", n_tests);
        $fdisplay(fr, "simulated time: %0.3f ms", $realtime / MS);
        $fdisplay(fr, "UART TB: %0d checks, FAILED %0d", checks, failed);
        $fclose(fr);
        $fclose(ff);
        $display("UART TB: %0d checks, FAILED %0d (%0d exchanges)", checks, failed, n_tests);
        $finish;
    end
endmodule
