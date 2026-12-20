// Extended Hamming (8,4) SECDED decoder - dataflow style
// Takes an 8-bit codeword (maybe with errors) and gives back 4 data bits.
//   single_err = 1 : one bit was wrong and it has been corrected
//   double_err = 1 : two bits were wrong, detected but NOT corrected
//
// Bit positions are the same as in hamming_enc.v:
//   position : 7   6   5   4   3   2   1   0
//   bit      : d3  d2  d1  p4  d0  p2  p1  p0

module hamming_dec (
    input  [7:0] cw,
    output [3:0] data,
    output       single_err,
    output       double_err
);
    wire s1, s2, s4;      // syndrome bits
    wire [2:0] syn;       // syndrome = position of the wrong bit
    wire par_err;         // 1 when overall parity is wrong

    // recompute each parity check
    assign s1 = cw[1] ^ cw[3] ^ cw[5] ^ cw[7];
    assign s2 = cw[2] ^ cw[3] ^ cw[6] ^ cw[7];
    assign s4 = cw[4] ^ cw[5] ^ cw[6] ^ cw[7];
    assign syn = {s4, s2, s1};

    // XOR of all 8 bits should be 0 for a good codeword
    assign par_err = cw[0] ^ cw[1] ^ cw[2] ^ cw[3] ^ cw[4] ^ cw[5] ^ cw[6] ^ cw[7];

    // decision rules:
    //  syn = 0 and parity ok    -> no error
    //  parity wrong             -> single error, flip the bit at position syn
    //                              (syn = 0 means only p0 was wrong, data is fine)
    //  syn != 0 and parity ok   -> double error, only detect
    assign single_err = par_err;
    assign double_err = (~par_err) & (syn != 3'b000);

    // correct a data bit only if it is a single error AND syn points at that bit
    assign data[0] = cw[3] ^ (par_err & (syn == 3'd3));
    assign data[1] = cw[5] ^ (par_err & (syn == 3'd5));
    assign data[2] = cw[6] ^ (par_err & (syn == 3'd6));
    assign data[3] = cw[7] ^ (par_err & (syn == 3'd7));
endmodule
