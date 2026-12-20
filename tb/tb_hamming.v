// Testbench for one encoder + one decoder.
// For all 16 data values it tries:
//   - no error            (expect same data, no flags)
//   - every 1-bit error   (8 cases,  expect same data, single_err=1)
//   - every 2-bit error   (28 cases, expect double_err=1)
// Total = 16 x (1 + 8 + 28) = 592 tests.

`timescale 1ns/1ps
module tb_hamming;
    reg  [3:0] data_in;
    reg  [7:0] err;          // which codeword bits to flip
    wire [7:0] cw;           // encoder output
    wire [7:0] cw_bad;       // codeword after errors
    wire [3:0] data_out;
    wire       single_err, double_err;

    integer d, i, j;
    integer pass, fail;

    hamming_enc ENC (.data(data_in), .cw(cw));
    assign cw_bad = cw ^ err;
    hamming_dec DEC (.cw(cw_bad), .data(data_out), .single_err(single_err), .double_err(double_err));

    initial begin
        pass = 0;
        fail = 0;

        for (d = 0; d < 16; d = d + 1) begin
            data_in = d;

            // 1) no error
            err = 8'b0;
            #1;
            if (data_out == data_in && single_err == 0 && double_err == 0)
                pass = pass + 1;
            else begin
                fail = fail + 1;
                $display("FAIL no-error  data=%h out=%h se=%b de=%b", data_in, data_out, single_err, double_err);
            end

            // 2) every single-bit error
            for (i = 0; i < 8; i = i + 1) begin
                err = 8'b1 << i;
                #1;
                if (data_out == data_in && single_err == 1 && double_err == 0)
                    pass = pass + 1;
                else begin
                    fail = fail + 1;
                    $display("FAIL 1-bit  data=%h bit=%0d out=%h se=%b de=%b", data_in, i, data_out, single_err, double_err);
                end
            end

            // 3) every double-bit error
            for (i = 0; i < 8; i = i + 1) begin
                for (j = i + 1; j < 8; j = j + 1) begin
                    err = (8'b1 << i) | (8'b1 << j);
                    #1;
                    if (double_err == 1 && single_err == 0)
                        pass = pass + 1;
                    else begin
                        fail = fail + 1;
                        $display("FAIL 2-bit  data=%h bits=%0d,%0d se=%b de=%b", data_in, i, j, single_err, double_err);
                    end
                end
            end
        end

        $display("--------------------------------------");
        $display(" tb_hamming : total tests = %0d", pass + fail);
        $display(" PASS = %0d   FAIL = %0d", pass, fail);
        $display("--------------------------------------");
        $finish;
    end
endmodule
