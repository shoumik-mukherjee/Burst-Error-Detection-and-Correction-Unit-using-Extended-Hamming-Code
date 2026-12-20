// Burst fault-injection testbench.
// For burst length 1 to 16, every start position (0 to 32-len),
// and 20 data values, a burst (all bits in the burst flipped) is injected.
//
// Two systems get the SAME burst:
//   A) burst_ecc_top : with interleaving
//   B) no interleaving : 4 encoders joined as {cw3,cw2,cw1,cw0},
//      burst applied directly, then 4 decoders
//
// Each trial is counted as:
//   DETECTED  : uncorrectable flag = 1
//   CORRECTED : no uncorrectable flag and data_out == data_in
//   WRONG     : no uncorrectable flag but data_out != data_in (silent error)

`timescale 1ns/1ps
module tb_burst;
    reg  [15:0] data_in;
    reg  [31:0] mask;

    // ---------- system A: with interleaving ----------
    wire [15:0] out_a;
    wire        corr_a, unc_a;

    burst_ecc_top DUT (.data_in(data_in), .error_mask(mask),
                       .data_out(out_a), .corrected(corr_a), .uncorrectable(unc_a));

    // ---------- system B: without interleaving ----------
    wire [7:0]  c0, c1, c2, c3;
    wire [31:0] frame_b, frame_b_bad;
    wire [15:0] out_b;
    wire        s0, s1, s2, s3, d0, d1, d2, d3;
    wire        unc_b;

    hamming_enc E0 (.data(data_in[3:0]),   .cw(c0));
    hamming_enc E1 (.data(data_in[7:4]),   .cw(c1));
    hamming_enc E2 (.data(data_in[11:8]),  .cw(c2));
    hamming_enc E3 (.data(data_in[15:12]), .cw(c3));

    assign frame_b = {c3, c2, c1, c0};     // codewords one after another
    fault_injector FB (.frame_in(frame_b), .error_mask(mask), .frame_out(frame_b_bad));

    hamming_dec D0 (.cw(frame_b_bad[7:0]),   .data(out_b[3:0]),   .single_err(s0), .double_err(d0));
    hamming_dec D1 (.cw(frame_b_bad[15:8]),  .data(out_b[7:4]),   .single_err(s1), .double_err(d1));
    hamming_dec D2 (.cw(frame_b_bad[23:16]), .data(out_b[11:8]),  .single_err(s2), .double_err(d2));
    hamming_dec D3 (.cw(frame_b_bad[31:24]), .data(out_b[15:12]), .single_err(s3), .double_err(d3));
    assign unc_b = d0 | d1 | d2 | d3;

    // ---------- test loop ----------
    integer len, start, k, trials;
    integer corr_cnt_a, det_cnt_a, wrong_cnt_a;
    integer corr_cnt_b, det_cnt_b, wrong_cnt_b;
    integer seed;

    initial begin
        seed = 2024;   // fixed seed so the result is the same every run

        $display("");
        $display("                  |  WITH interleaving        |  WITHOUT interleaving");
        $display(" burst  trials    |  CORR   DET    WRONG      |  CORR   DET    WRONG");
        $display("------------------------------------------------------------------------");

        for (len = 1; len <= 16; len = len + 1) begin
            corr_cnt_a = 0; det_cnt_a = 0; wrong_cnt_a = 0;
            corr_cnt_b = 0; det_cnt_b = 0; wrong_cnt_b = 0;
            trials = 0;

            for (start = 0; start <= 32 - len; start = start + 1) begin
                for (k = 0; k < 20; k = k + 1) begin
                    data_in = $random(seed);
                    // len ones, shifted to the start position
                    mask = ((32'd1 << len) - 1) << start;
                    #1;
                    trials = trials + 1;

                    // system A
                    if (unc_a)                  det_cnt_a   = det_cnt_a + 1;
                    else if (out_a == data_in)  corr_cnt_a  = corr_cnt_a + 1;
                    else                        wrong_cnt_a = wrong_cnt_a + 1;

                    // system B
                    if (unc_b)                  det_cnt_b   = det_cnt_b + 1;
                    else if (out_b == data_in)  corr_cnt_b  = corr_cnt_b + 1;
                    else                        wrong_cnt_b = wrong_cnt_b + 1;
                end
            end

            $display("  %2d     %4d     | %5d %5d %5d       | %5d %5d %5d",
                     len, trials, corr_cnt_a, det_cnt_a, wrong_cnt_a,
                     corr_cnt_b, det_cnt_b, wrong_cnt_b);
        end

        $display("------------------------------------------------------------------------");
        $finish;
    end
endmodule
