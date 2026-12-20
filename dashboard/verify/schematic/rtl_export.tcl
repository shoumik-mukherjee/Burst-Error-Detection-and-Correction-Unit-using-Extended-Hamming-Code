# dashboard/verify/schematic/rtl_export.tcl
# Elaborates burst_ecc_top from rtl/ in Vivado (synth_design -rtl, no synthesis) and exports its blocks and nets,
# bit by bit, to rtl_netlist.txt next to this file. check_schematic.js compares the How it works schematic with it.
# Run:  vivado -mode batch -source rtl_export.tcl [-tclargs <part>]
# Lines written:
#   PORT <name> <in|out> <bit>                     a top-level port bit
#   CELL <instance> <module or RTL primitive>      every cell, top level and one level down
#   PIN <instance>/<pin> <in|out> <upper net> <lower net>
#        upper = the net outside the instance (in burst_ecc_top), lower = the net inside it ("-" for primitives)
#   PROP <instance> <SEL_VAL|INV> <value>           mux select values and inverted inputs of RTL primitives
set PART xc7a50tftg256-1
if {[llength $argv] > 0} { set PART [lindex $argv 0] }
set here [file dirname [file normalize [info script]]]
set rtl  [file normalize [file join $here .. .. .. rtl]]
foreach f {hamming_enc.v hamming_dec.v interleaver.v deinterleaver.v fault_injector.v burst_ecc_top.v} {
  read_verilog -library xil_defaultlib [list [file join $rtl $f]]
}
synth_design -rtl -top burst_ecc_top -part $PART
set out [open [file join $here rtl_netlist.txt] w]
puts $out "# rtl_netlist.txt -- written by rtl_export.tcl: Vivado [version -short], synth_design -rtl -top burst_ecc_top -part $PART"
puts $out "# source: rtl/*.v. Do not edit by hand."
foreach p [lsort -dictionary [get_ports]] {
  puts $out "PORT $p [string tolower [get_property DIRECTION $p]]"
}
proc net_of {pin boundary} {
  set n [get_nets -quiet -of_objects $pin -boundary_type $boundary]
  if {[llength $n] == 0} { return "-" }
  return [lindex $n 0]
}
set cells [lsort -dictionary [concat [get_cells] [get_cells -quiet -hierarchical -filter {PARENT != ""}]]]
set seen {}
foreach c [lsort -unique -dictionary [get_cells -hierarchical]] {
  puts $out "CELL $c [get_property REF_NAME $c]"
  foreach k {SEL_VAL INV} {
    set v [get_property -quiet $k $c]
    if {$v ne ""} { puts $out "PROP $c $k $v" }
  }
  foreach p [lsort -dictionary [get_pins -of_objects $c]] {
    set dir [string tolower [get_property DIRECTION $p]]
    set up [net_of $p upper]
    set lo [expr {[get_property IS_PRIMITIVE $c] ? "-" : [net_of $p lower]}]
    puts $out "PIN $p $dir $up $lo"
  }
}
close $out
puts "DONE: [file join $here rtl_netlist.txt]"
