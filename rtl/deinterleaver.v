// Bit de-interleaver - only wires, no logic
// Undoes the interleaver: cw_k[i] = frame[4*i + k]

module deinterleaver (
    input  [31:0] frame,
    output [7:0]  cw0,
    output [7:0]  cw1,
    output [7:0]  cw2,
    output [7:0]  cw3
);
    assign cw0 = {frame[28], frame[24], frame[20], frame[16], frame[12], frame[8], frame[4], frame[0]};
    assign cw1 = {frame[29], frame[25], frame[21], frame[17], frame[13], frame[9], frame[5], frame[1]};
    assign cw2 = {frame[30], frame[26], frame[22], frame[18], frame[14], frame[10], frame[6], frame[2]};
    assign cw3 = {frame[31], frame[27], frame[23], frame[19], frame[15], frame[11], frame[7], frame[3]};
endmodule
