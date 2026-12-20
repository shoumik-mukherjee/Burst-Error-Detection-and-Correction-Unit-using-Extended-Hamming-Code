// board/uart_rx.v -- UART receiver, 8N1, LSB first, idle high.
// CLKS_PER_BIT = clock / baud. 50 MHz / 115200 = 434.03 -> 434 (115,207.37 baud, +0.0064 %).
// The input goes through 2 flip-flops first. The start bit is checked again at mid-bit (a short glitch is ignored);
// every data bit and the stop bit are sampled at mid-bit.
//   valid     : 1 clock, data holds the byte (stop bit was 1)
//   frame_err : 1 clock, the stop bit was 0 (byte dropped)

module uart_rx #(
    parameter CLKS_PER_BIT = 434
) (
    input            clk,
    input            rxd,
    output reg [7:0] data      = 8'd0,
    output reg       valid     = 1'b0,
    output reg       frame_err = 1'b0
);
    // 2-flop synchroniser (the line is asynchronous to clk)
    (* ASYNC_REG = "TRUE" *) reg s1 = 1'b1;
    (* ASYNC_REG = "TRUE" *) reg s2 = 1'b1;
    always @(posedge clk) begin
        s1 <= rxd;
        s2 <= s1;
    end

    localparam IDLE = 2'd0, START = 2'd1, DATA = 2'd2, STOP = 2'd3;
    reg [1:0]  st  = IDLE;
    reg [15:0] cnt = 16'd0;
    reg [2:0]  idx = 3'd0;
    reg [7:0]  sh  = 8'd0;

    always @(posedge clk) begin
        valid     <= 1'b0;
        frame_err <= 1'b0;
        case (st)
            IDLE: begin
                cnt <= 16'd0;
                if (!s2) st <= START;                          // falling edge: maybe a start bit
            end
            START: begin
                if (cnt == (CLKS_PER_BIT - 1) / 2) begin       // middle of the start bit
                    cnt <= 16'd0;
                    idx <= 3'd0;
                    st  <= s2 ? IDLE : DATA;                   // still low: real start bit
                end else
                    cnt <= cnt + 16'd1;
            end
            DATA: begin
                if (cnt == CLKS_PER_BIT - 1) begin             // middle of a data bit
                    cnt <= 16'd0;
                    sh  <= {s2, sh[7:1]};                      // LSB first
                    if (idx == 3'd7) st <= STOP;
                    idx <= idx + 3'd1;
                end else
                    cnt <= cnt + 16'd1;
            end
            STOP: begin
                if (cnt == CLKS_PER_BIT - 1) begin             // middle of the stop bit
                    cnt <= 16'd0;
                    st  <= IDLE;
                    if (s2) begin
                        data  <= sh;
                        valid <= 1'b1;
                    end else
                        frame_err <= 1'b1;
                end else
                    cnt <= cnt + 16'd1;
            end
        endcase
    end
endmodule
