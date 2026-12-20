## board/edge_artix7.xdc -- constraints for burst_ecc_uart_top on the EDGE Artix 7 (xc7a50tftg256-1).
## Every pin line below is copied unchanged from the official EDGE Artix 7 master XDC (rev 2.1, "Pin assignments checked
## against schematic ARTIX7_V3"): https://allaboutfpga.com/edge-artix-7-fpga-kit-xdc-pin-details/
## Only these lines are used. No Basys 3 pins.

## 50 MHz clock (oscillator Y2)
set_property -dict { PACKAGE_PIN N11 IOSTANDARD LVCMOS33 } [get_ports { clk }];
create_clock -period 20.000 -name sys_clk_pin -waveform {0.000 10.000} [get_ports { clk }];

## USB UART (FT2232H), also available on header J9 (pin 1 = D4 line, pin 2 = C4 line, pin 3 = GND).
## Port names are from the FPGA's point of view.
set_property -dict { PACKAGE_PIN C4  IOSTANDARD LVCMOS33 } [get_ports { usb_uart_txd }]; # FPGA -> PC
set_property -dict { PACKAGE_PIN D4  IOSTANDARD LVCMOS33 } [get_ports { usb_uart_rxd }]; # PC -> FPGA

## LEDs (1 = on). Board labels D3-D19 (D7 is the Bluetooth status LED).
set_property -dict { PACKAGE_PIN J3  IOSTANDARD LVCMOS33 } [get_ports { led[0] }];  # D3  (LSB)
set_property -dict { PACKAGE_PIN H3  IOSTANDARD LVCMOS33 } [get_ports { led[1] }];  # D4

## Configuration bank voltage (removes the CFGBVS DRC warning)
set_property CFGBVS VCCO [current_design]
set_property CONFIG_VOLTAGE 3.3 [current_design]
