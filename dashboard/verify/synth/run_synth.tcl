# dashboard/verify/synth/run_synth.tcl
# Re-runs Vivado synthesis for the three blocks, with the same settings as vivado_proj
# ("Vivado Synthesis Defaults": synth_design -top <top> -part <part>, no extra options).
# Writes only utilization reports into this folder. Does not touch vivado_proj.
# Run from any folder:
#   vivado -mode batch -source run_synth.tcl -tclargs <part>
# The part is set in ONE place: the PART line below (or the first -tclargs argument).
set PART xc7a50tftg256-1
if {[llength $argv] > 0} { set PART [lindex $argv 0] }

set here [file dirname [file normalize [info script]]]
set rtl  [file normalize [file join $here .. .. .. rtl]]

proc run_one {top files} {
    global PART here rtl
    foreach f $files { read_verilog -library xil_defaultlib [list [file join $rtl $f]] }
    synth_design -top $top -part $PART
    report_utilization -file [file join $here "${top}_utilization_synth_${PART}.rpt"]
    close_design
    # start fresh for the next block
    remove_files -quiet [get_files -quiet]
}

run_one hamming_enc   {hamming_enc.v}
run_one hamming_dec   {hamming_dec.v}
run_one burst_ecc_top {hamming_enc.v hamming_dec.v interleaver.v deinterleaver.v fault_injector.v burst_ecc_top.v}
# shorten the project folder in the reports to <project> (only the path; see ../path_note.txt)
if {[catch {exec node [file join $here .. shorten_paths.js]} msg]} { puts "shorten_paths.js failed: $msg" }
puts "DONE: reports for $PART written to $here"
