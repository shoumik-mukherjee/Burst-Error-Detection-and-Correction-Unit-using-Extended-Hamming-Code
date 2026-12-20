// board/uart_tx.v -- UART transmitter, 8N1, LSB first, idle high.
// start (1 clock, only while busy = 0) loads data; busy stays 1 for the 10 bit times (start, 8 data, stop).

module uart_tx #(
    parameter CLKS_PER_BIT = 434
) (
    input        clk,
    input        start,
    input  [7:0] data,
    output reg   txd = 1'b1,
    output       busy
);
    reg [9:0]  sh  = 10'h3FF;   // {stop, data[7:0], start}
    reg [3:0]  n   = 4'd0;      // bit being sent, 0..9
    reg [15:0] cnt = 16'd0;
    reg        act = 1'b0;

    always @(posedge clk) begin
        if (!act) begin
            txd <= 1'b1;
            if (start) begin
                sh  <= {1'b1, data, 1'b0};
                act <= 1'b1;
                cnt <= 16'd0;
                n   <= 4'd0;
                txd <= 1'b0;                       // start bit
            end
        end else if (cnt == CLKS_PER_BIT - 1) begin
            cnt <= 16'd0;
            if (n == 4'd9) begin                   // stop bit done
                act <= 1'b0;
                txd <= 1'b1;
            end else begin
                n   <= n + 4'd1;
                txd <= sh[n + 4'd1];
            end
        end else
            cnt <= cnt + 16'd1;
    end

    assign busy = act;
endmodule
