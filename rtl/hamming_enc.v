// Extended Hamming (8,4) encoder - dataflow style
// Takes 4 data bits and makes an 8-bit codeword.
//
// Codeword bit positions (cw[i] = position i):
//   position : 7   6   5   4   3   2   1   0
//   bit      : d3  d2  d1  p4  d0  p2  p1  p0
// p1, p2, p4 are the normal Hamming parity bits.
// p0 is the overall parity bit (XOR of all other 7 bits).

module hamming_enc (
    input  [3:0] data,
    output [7:0] cw
);
    wire p1, p2, p4, p0;

    // p1 checks positions 3, 5, 7
    assign p1 = data[0] ^ data[1] ^ data[3];
    // p2 checks positions 3, 6, 7
    assign p2 = data[0] ^ data[2] ^ data[3];
    // p4 checks positions 5, 6, 7
    assign p4 = data[1] ^ data[2] ^ data[3];
    // overall parity makes the XOR of all 8 bits equal to 0
    assign p0 = p1 ^ p2 ^ data[0] ^ p4 ^ data[1] ^ data[2] ^ data[3];

    // put the bits in their positions
    assign cw = {data[3], data[2], data[1], p4, data[0], p2, p1, p0};
endmodule
