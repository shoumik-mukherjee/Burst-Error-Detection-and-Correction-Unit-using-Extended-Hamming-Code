# board/build.tcl -- bitstream for burst_ecc_uart_top on the EDGE Artix 7 (xc7a50tftg256-1), Vivado non-project flow.
# rtl/ is read unchanged. Everything Vivado writes goes to board/build/ (ignored by git); the reports are copied into
# dashboard/verify/board/ afterwards (with the project folder shortened to <project>).
# Run from the project root (one Vivado job at a time):
#   D:\vivado\2026.1\Vivado\bin\vivado.bat -mode batch -source board\build.tcl -log board\build\build.log -journal board\build\build.jou
set PART xc7a50tftg256-1
set TOP  burst_ecc_uart_top

set here [file dirname [file normalize [info script]]]
set rtl  [file normalize [file join $here .. rtl]]
set out  [file join $here build]
file mkdir $out
cd $out

foreach f {hamming_enc.v hamming_dec.v interleaver.v deinterleaver.v fault_injector.v burst_ecc_top.v} {
    read_verilog [list [file join $rtl $f]]
}
foreach f {uart_rx.v uart_tx.v burst_ecc_uart_top.v} {
    read_verilog [list [file join $here $f]]
}
read_xdc [list [file join $here edge_artix7.xdc]]

synth_design -top $TOP -part $PART
report_utilization -file [file join $out ${TOP}_utilization_synth.rpt]

opt_design
place_design
route_design

report_utilization      -file [file join $out ${TOP}_utilization_impl.rpt]
report_timing_summary   -file [file join $out ${TOP}_timing_summary.rpt]
report_drc              -file [file join $out ${TOP}_drc.rpt]
report_io               -file [file join $out ${TOP}_io.rpt]

write_bitstream -force [file join $out burst_ecc_uart.bit]
puts "BUILD DONE: [file join $out burst_ecc_uart.bit]"
