# board/program.tcl -- loads a bitstream into the EDGE Artix 7 over JTAG (Vivado Hardware Manager).
# Default: board/build/burst_ecc_uart.bit. Another file: give it after -tclargs, either a bare name in board/build/
# (for example burst_ecc_uart_v1.bit, the build without the display) or a full path.
# Configuration memory only (not flash): the design is lost when the board is switched off.
# Run from the project root (PowerShell, one line):
#   & "D:\vivado\2026.1\Vivado\bin\vivado.bat" -mode batch -source board\program.tcl -log board\build\program.log -journal board\build\program.jou
#   & "D:\vivado\2026.1\Vivado\bin\vivado.bat" -mode batch -source board\program.tcl -log board\build\program.log -journal board\build\program.jou -tclargs burst_ecc_uart_v1.bit
# Exit code 0 = PROGRAMMED OK. Exit code 1 = a message says why (NO BITSTREAM, NO HW SERVER, NO BOARD FOUND,
# WRONG DEVICE, PROGRAMMING FAILED). It never waits for input.
set here [file dirname [file normalize [info script]]]
set bit  [file join $here build burst_ecc_uart.bit]
if {[info exists argv] && [llength $argv] > 0} {
    set arg [lindex $argv 0]
    if {[file exists $arg]} { set bit [file normalize $arg] } else { set bit [file join $here build $arg] }
}
puts "bitstream: $bit"

proc quit_with {code msg} {
    puts $msg
    catch {close_hw_target}
    catch {disconnect_hw_server}
    catch {close_hw_manager}
    exit $code
}

if {![file exists $bit]} { quit_with 1 "NO BITSTREAM: $bit not found. Run board\\build.tcl first." }

open_hw_manager
if {[catch {connect_hw_server -url localhost:3121} msg]} { quit_with 1 "NO HW SERVER: $msg" }

if {[catch {get_hw_targets} targets] || [llength $targets] == 0} {
    quit_with 1 "NO BOARD FOUND: check USB cable, power switch and driver"
}
puts "hardware targets: $targets"

# open each target until one holds an xc7a50t
set dev ""
set seen {}
foreach t $targets {
    if {[catch {open_hw_target $t} msg]} { puts "cannot open $t: $msg"; continue }
    foreach d [get_hw_devices -quiet] {
        lappend seen [get_property PART $d]
        if {[string match -nocase "xc7a50t*" [get_property PART $d]]} { set dev $d; break }
    }
    if {$dev ne ""} break
    catch {close_hw_target}
}
if {$dev eq ""} {
    if {[llength $seen] == 0} { quit_with 1 "NO BOARD FOUND: a JTAG cable answered but no FPGA was seen (power on?)" }
    quit_with 1 "WRONG DEVICE: expected xc7a50t, found: $seen"
}
puts "device: $dev ([get_property PART $dev])"

current_hw_device $dev
set_property PROGRAM.FILE $bit $dev
if {[catch {program_hw_devices $dev} msg]} { quit_with 1 "PROGRAMMING FAILED: $msg" }
refresh_hw_device -quiet $dev
set done [get_property REGISTER.CONFIG_STATUS.BIT14_DONE_PIN $dev]
if {$done eq "1"} { quit_with 0 "PROGRAMMED OK: DONE pin is 1. led\[0\] (D3) should now blink once a second." }
quit_with 1 "PROGRAMMING FAILED: DONE pin is $done"
