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
set_property -dict { PACKAGE_PIN J1  IOSTANDARD LVCMOS33 } [get_ports { led[2] }];  # D5
set_property -dict { PACKAGE_PIN K1  IOSTANDARD LVCMOS33 } [get_ports { led[3] }];  # D6

## 7-segment display: 4 digits, common anode. digit[3:0]: 1 = digit on (each anode is switched by an NPN transistor).
## Seven_Seg[7:0]: 0 = segment on. The segment pins are shared with SDRAM address lines (SDRAM not used here).
set_property -dict { PACKAGE_PIN F2  IOSTANDARD LVCMOS33 } [get_ports { digit[0] }]; # DISP1 (left)
set_property -dict { PACKAGE_PIN E1  IOSTANDARD LVCMOS33 } [get_ports { digit[1] }]; # DISP2
set_property -dict { PACKAGE_PIN G5  IOSTANDARD LVCMOS33 } [get_ports { digit[2] }]; # DISP3
set_property -dict { PACKAGE_PIN G4  IOSTANDARD LVCMOS33 } [get_ports { digit[3] }]; # DISP4 (right)
set_property -dict { PACKAGE_PIN G2  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[0] }]; # A
set_property -dict { PACKAGE_PIN G1  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[1] }]; # B
set_property -dict { PACKAGE_PIN H5  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[2] }]; # C
set_property -dict { PACKAGE_PIN H4  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[3] }]; # D
set_property -dict { PACKAGE_PIN J5  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[4] }]; # E
set_property -dict { PACKAGE_PIN J4  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[5] }]; # F
set_property -dict { PACKAGE_PIN H2  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[6] }]; # G
set_property -dict { PACKAGE_PIN H1  IOSTANDARD LVCMOS33 } [get_ports { Seven_Seg[7] }]; # DP

## Configuration bank voltage (removes the CFGBVS DRC warning)
set_property CFGBVS VCCO [current_design]
set_property CONFIG_VOLTAGE 3.3 [current_design]
