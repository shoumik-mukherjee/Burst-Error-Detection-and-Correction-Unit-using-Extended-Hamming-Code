// dashboard/verify/tb_js_check.v -- reference outputs for checking the JavaScript copy (dashboard/js/ecc.js).
// Does not replace or change anything in tb/. Run with Vivado xsim (see run_js_check.bat). Writes:
//   xsim_js_check.txt  C lines: one encoder + one decoder, all 16 data values x all 256 error patterns (4096 cases)
//                      T lines: burst_ecc_top, every burst length 0..32 at every start 0..32-len, 8 data values,
//                               with every internal signal (codewords, frames, received codewords, flags per decoder)
//   xsim_tb_burst_trials.txt  B lines: the exact trial sequence of tb/tb_burst.v (same loops, same $random(seed = 2024)
//                               call order), with the outputs of both systems (with / without interleaving)
`timescale 1ns/1ps
module tb_js_check;
    // ---------- codec: one encoder + one decoder (as tb/tb_hamming.v) ----------
    reg  [3:0] cd;
    reg  [7:0] ce;
    wire [7:0] ccw;
    wire [7:0] ccw_bad = ccw ^ ce;
    wire [3:0] cdo;
    wire       cse, cde;
    hamming_enc CENC (.data(cd), .cw(ccw));
    hamming_dec CDEC (.cw(ccw_bad), .data(cdo), .single_err(cse), .double_err(cde));

    // ---------- full design (system A) ----------
    reg  [15:0] data_in;
    reg  [31:0] mask;
    wire [15:0] out_a;
    wire        corr_a, unc_a;
    burst_ecc_top DUT (.data_in(data_in), .error_mask(mask),
                       .data_out(out_a), .corrected(corr_a), .uncorrectable(unc_a));

    // ---------- system B: no interleaving, exactly as in tb/tb_burst.v ----------
    wire [7:0]  c0, c1, c2, c3;
    wire [31:0] frame_b, frame_b_bad;
    wire [15:0] out_b;
    wire        s0, s1, s2, s3, d0, d1, d2, d3;
    wire        unc_b = d0 | d1 | d2 | d3;
    wire        corr_b = s0 | s1 | s2 | s3;
    hamming_enc E0 (.data(data_in[3:0]),   .cw(c0));
    hamming_enc E1 (.data(data_in[7:4]),   .cw(c1));
    hamming_enc E2 (.data(data_in[11:8]),  .cw(c2));
    hamming_enc E3 (.data(data_in[15:12]), .cw(c3));
    assign frame_b = {c3, c2, c1, c0};
    fault_injector FB (.frame_in(frame_b), .error_mask(mask), .frame_out(frame_b_bad));
    hamming_dec D0 (.cw(frame_b_bad[7:0]),   .data(out_b[3:0]),   .single_err(s0), .double_err(d0));
    hamming_dec D1 (.cw(frame_b_bad[15:8]),  .data(out_b[7:4]),   .single_err(s1), .double_err(d1));
    hamming_dec D2 (.cw(frame_b_bad[23:16]), .data(out_b[11:8]),  .single_err(s2), .double_err(d2));
    hamming_dec D3 (.cw(frame_b_bad[31:24]), .data(out_b[15:12]), .single_err(s3), .double_err(d3));

    reg [15:0] DV [0:7];
    integer f, g, d, e, len, start, k, seed;

    initial begin
        DV[0] = 16'h0000; DV[1] = 16'hFFFF; DV[2] = 16'hA3C5; DV[3] = 16'h5A5A;
        DV[4] = 16'h1234; DV[5] = 16'h8001; DV[6] = 16'h0F0F; DV[7] = 16'hBEEF;
        f = $fopen("xsim_js_check.txt", "w");
        g = $fopen("xsim_tb_burst_trials.txt", "w");

        // C <data> <err> <cw> <data_out> <single_err> <double_err>
        for (d = 0; d < 16; d = d + 1)
            for (e = 0; e < 256; e = e + 1) begin
                cd = d; ce = e;
                #1;
                $fwrite(f, "C %h %h %h %h %b %b\n", cd, ce, ccw, cdo, cse, cde);
            end

        // T <len> <start> <data_in> <mask> <cw0..3> <frame_tx> <frame_rx> <rcw0..3> <data_out> <corr> <unc> <se3..0> <de3..0>
        for (len = 0; len <= 32; len = len + 1)
            for (start = 0; start <= 32 - len; start = start + 1)
                for (k = 0; k < 8; k = k + 1) begin
                    data_in = DV[k];
                    mask = ((32'd1 << len) - 1) << start;      // len = 0 gives 0; len = 32 gives FFFFFFFF
                    #1;
                    $fwrite(f, "T %0d %0d %h %h %h %h %h %h %h %h %h %h %h %h %h %b %b %b%b%b%b %b%b%b%b\n",
                            len, start, data_in, mask,
                            DUT.cw0, DUT.cw1, DUT.cw2, DUT.cw3, DUT.frame_tx, DUT.frame_rx,
                            DUT.rcw0, DUT.rcw1, DUT.rcw2, DUT.rcw3, out_a, corr_a, unc_a,
                            DUT.se3, DUT.se2, DUT.se1, DUT.se0,
                            DUT.de3, DUT.de2, DUT.de1, DUT.de0);
                end

        // B <len> <start> <data_in> <mask> <out_a> <corr_a> <unc_a> <out_b> <corr_b> <unc_b>
        // same loops and the same $random call order as tb/tb_burst.v
        seed = 2024;
        for (len = 1; len <= 16; len = len + 1)
            for (start = 0; start <= 32 - len; start = start + 1)
                for (k = 0; k < 20; k = k + 1) begin
                    data_in = $random(seed);
                    mask = ((32'd1 << len) - 1) << start;
                    #1;
                    $fwrite(g, "B %0d %0d %h %h %h %b %b %h %b %b\n", len, start, data_in, mask,
                            out_a, corr_a, unc_a, out_b, corr_b, unc_b);
                end

        $fclose(f); $fclose(g);
        $display("tb_js_check: done");
        $finish;
    end
endmodule
