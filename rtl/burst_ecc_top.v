// Top level - structural style
// 16-bit data -> 4 encoders -> interleaver -> fault injector
//             -> deinterleaver -> 4 decoders -> 16-bit data
//   corrected     = 1 if any decoder fixed a single error
//   uncorrectable = 1 if any decoder found a double error

module burst_ecc_top (
    input  [15:0] data_in,
    input  [31:0] error_mask,
    output [15:0] data_out,
    output        corrected,
    output        uncorrectable
);
    // codewords before the channel
    wire [7:0] cw0, cw1, cw2, cw3;
    // frames
    wire [31:0] frame_tx, frame_rx;
    // codewords after the channel (may have errors)
    wire [7:0] rcw0, rcw1, rcw2, rcw3;
    // flags from each decoder
    wire se0, se1, se2, se3;
    wire de0, de1, de2, de3;

    // one encoder for each nibble
    hamming_enc ENC0 (.data(data_in[3:0]),   .cw(cw0));
    hamming_enc ENC1 (.data(data_in[7:4]),   .cw(cw1));
    hamming_enc ENC2 (.data(data_in[11:8]),  .cw(cw2));
    hamming_enc ENC3 (.data(data_in[15:12]), .cw(cw3));

    interleaver IL (.cw0(cw0), .cw1(cw1), .cw2(cw2), .cw3(cw3), .frame(frame_tx));

    fault_injector FI (.frame_in(frame_tx), .error_mask(error_mask), .frame_out(frame_rx));

    deinterleaver DIL (.frame(frame_rx), .cw0(rcw0), .cw1(rcw1), .cw2(rcw2), .cw3(rcw3));

    // one decoder for each codeword
    hamming_dec DEC0 (.cw(rcw0), .data(data_out[3:0]),   .single_err(se0), .double_err(de0));
    hamming_dec DEC1 (.cw(rcw1), .data(data_out[7:4]),   .single_err(se1), .double_err(de1));
    hamming_dec DEC2 (.cw(rcw2), .data(data_out[11:8]),  .single_err(se2), .double_err(de2));
    hamming_dec DEC3 (.cw(rcw3), .data(data_out[15:12]), .single_err(se3), .double_err(de3));

    assign corrected     = se0 | se1 | se2 | se3;
    assign uncorrectable = de0 | de1 | de2 | de3;
endmodule
