// dashboard/verify/wave/tb_wave.v -- records a VCD of burst_ecc_top for the dashboard's waveform viewer (Hardware tab).
// Five cases, data_in = 0xA3C5, one every 100 ns (the design has no clock; 100 ns only spaces the cases on the time axis):
//   0 ns   no burst                 error_mask = 0
//   100 ns 4-bit burst at bit 12    error_mask = 0x0000F000
//   200 ns 8-bit burst at bit 12    error_mask = 0x000FF000
//   300 ns 12-bit burst at bit 12   error_mask = 0x00FFF000
//   400 ns 12-bit burst at bit 0    error_mask = 0x00000FFF   (the miscorrection case)
// The masks follow tb/tb_burst.v: ((1 << len) - 1) << start. The whole design (uut and below) is dumped to tb_wave.vcd.
// Run with run_wave.bat (Vivado xsim). Does not use or change anything in tb/.
`timescale 1ns / 1ps
module tb_wave;
    reg  [15:0] data_in;
    reg  [31:0] error_mask;
    wire [15:0] data_out;
    wire        corrected, uncorrectable;

    burst_ecc_top uut (.data_in(data_in), .error_mask(error_mask), .data_out(data_out),
                       .corrected(corrected), .uncorrectable(uncorrectable));

    function [31:0] burst(input integer len, input integer start);
        burst = ((32'h1 << len) - 1) << start;
    endfunction

    initial begin
        $dumpfile("tb_wave.vcd");
        $dumpvars(0, tb_wave);
        data_in = 16'hA3C5;
        error_mask = 32'h0;           #100;
        error_mask = burst(4, 12);    #100;
        error_mask = burst(8, 12);    #100;
        error_mask = burst(12, 12);   #100;
        error_mask = burst(12, 0);    #100;
        $display("tb_wave: 5 cases recorded to tb_wave.vcd, end at %0d ns", $time);
        $finish;
    end
endmodule
