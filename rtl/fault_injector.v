// Fault injector
// Every 1 in error_mask flips the matching bit of the frame.
// The testbench decides the mask (where the burst is and how long).

module fault_injector (
    input  [31:0] frame_in,
    input  [31:0] error_mask,
    output [31:0] frame_out
);
    assign frame_out = frame_in ^ error_mask;
endmodule
