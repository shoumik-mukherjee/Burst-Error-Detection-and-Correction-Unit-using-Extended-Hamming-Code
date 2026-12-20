// Bit interleaver - only wires, no logic
// Mixes 4 codewords bit by bit into one 32-bit frame.
// Frame order (bit 0 first): cw0[0], cw1[0], cw2[0], cw3[0], cw0[1], cw1[1], ...
// So frame[4*i + k] = cw_k[i]. Neighbouring frame bits belong to
// different codewords, so a short burst gets spread out.

module interleaver (
    input  [7:0]  cw0,
    input  [7:0]  cw1,
    input  [7:0]  cw2,
    input  [7:0]  cw3,
    output [31:0] frame
);
    assign frame = {cw3[7], cw2[7], cw1[7], cw0[7],
                    cw3[6], cw2[6], cw1[6], cw0[6],
                    cw3[5], cw2[5], cw1[5], cw0[5],
                    cw3[4], cw2[4], cw1[4], cw0[4],
                    cw3[3], cw2[3], cw1[3], cw0[3],
                    cw3[2], cw2[2], cw1[2], cw0[2],
                    cw3[1], cw2[1], cw1[1], cw0[1],
                    cw3[0], cw2[0], cw1[0], cw0[0]};
endmodule
