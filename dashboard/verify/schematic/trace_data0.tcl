# dashboard/verify/schematic/trace_data0.tcl -- second attempt to trace DECk/data0_i/I1, the XOR input that carries the
# correction term of data[0] (rtl/hamming_dec.v:38). rtl_export.tcl finds no net on that pin in the elaborated design.
# Several other ways are tried here; every answer is written to trace_data0_result.txt next to this file, unedited.
# Run: vivado -mode batch -source trace_data0.tcl
set PART xc7a50tftg256-1
set here [file dirname [file normalize [info script]]]
set rtl  [file normalize [file join $here .. .. .. rtl]]
set out [open [file join $here trace_data0_result.txt] w]
proc say {s} { global out; puts $out $s; puts $s }
proc rd {} {
  global rtl
  foreach f {hamming_enc.v hamming_dec.v interleaver.v deinterleaver.v fault_injector.v burst_ecc_top.v} {
    read_verilog -library xil_defaultlib [list [file join $rtl $f]]
  }
}
say "# trace_data0_result.txt -- written by trace_data0.tcl, Vivado [version -short], part $PART. Do not edit by hand."
rd
synth_design -rtl -top burst_ecc_top -part $PART
say "== elaborated design (synth_design -rtl)"
foreach k {0 1 2 3} {
  set D DEC$k
  set pin [get_pins $D/data0_i/I1]
  say "$D A get_nets -of pin:                     '[get_nets -quiet -of $pin]'"
  say "$D B get_nets -segments -of pin:           '[get_nets -quiet -segments -of $pin]'"
  say "$D C pins on net $D/syn_i_n_3:             '[get_pins -quiet -of [get_nets -quiet $D/syn_i_n_3]]'"
  say "$D D all_fanin -to pin (flat):             '[all_fanin -quiet -flat -to $pin]'"
  say "$D E all_fanout -from $D/syn_i/O\[0\] (flat):  '[all_fanout -quiet -flat -from [get_pins $D/syn_i/O[0]]]'"
  set hit {}
  foreach n [get_nets -quiet -hierarchical -filter "NAME =~ $D/*"] {
    if {[lsearch -exact [get_pins -quiet -of $n] $D/data0_i/I1] >= 0} { lappend hit $n }
  }
  say "$D F every net in $D searched for the pin:  '$hit'"
}
close_design
# full synthesis, hierarchy kept: if the correction term is wired, data[0] of each decoder depends on all 8 codeword bits
# (syn and par_err use them all); without it, data[0] would be cw[3] alone.
rd
synth_design -top burst_ecc_top -part $PART -flatten_hierarchy none
say "== synthesized design (synth_design, -flatten_hierarchy none): codeword bits in the fan-in of each decoder's data\[0\]"
foreach k {0 1 2 3} {
  set D DEC$k
  set cone [all_fanin -quiet -flat -startpoints_only -to [get_pins $D/data[0]]]
  set cws [lsort -dictionary [lsearch -all -inline -regexp $cone "^$D/cw\\\[\\d\\\]$"]]
  if {[llength $cws] == 0} {
    # startpoints may be the top-level ports: map data_out[4k] back through rcw to the frame ports is not needed; list ports instead
    set cws [lsort -dictionary $cone]
  }
  say "$D data\[0\] fan-in: [llength $cws] items: $cws"
}
close $out
puts "DONE"
