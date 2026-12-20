@echo off
rem board/run_uart_sim.bat -- runs board/tb_burst_ecc_uart.v in Vivado xsim on board/burst_ecc_uart_top.v + rtl/ (unchanged).
rem Builds in %TEMP% (no Vivado files in the project), copies uart_frames.txt and uart_sim_result.txt back to board/,
rem then compares the replies with dashboard/js/ecc.js (board/check_sweep_js.js; Node runs only the JS copy).
rem Expected: "UART TB: N checks, FAILED 0" and "MISMATCHES 0".
setlocal
set "HERE=%~dp0"
set "RTL=%HERE%..\rtl"
set "VBIN=D:\vivado\2026.1\Vivado\bin"
set "WORK=%TEMP%\burst_ecc_uart_sim"
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%"
pushd "%WORK%"
call "%VBIN%\xvlog.bat" "%RTL%\hamming_enc.v" "%RTL%\hamming_dec.v" "%RTL%\interleaver.v" "%RTL%\deinterleaver.v" "%RTL%\fault_injector.v" "%RTL%\burst_ecc_top.v" "%HERE%uart_rx.v" "%HERE%uart_tx.v" "%HERE%burst_ecc_uart_top.v" || goto :fail
call "%VBIN%\xvlog.bat" -sv "%HERE%tb_burst_ecc_uart.v" || goto :fail
call "%VBIN%\xelab.bat" tb_burst_ecc_uart -debug off -s uart_sim || goto :fail
call "%VBIN%\xsim.bat" uart_sim -R || goto :fail
if not exist uart_sim_result.txt goto :fail
copy /y uart_frames.txt "%HERE%" >nul
copy /y uart_sim_result.txt "%HERE%" >nul
popd
type "%HERE%uart_sim_result.txt"
node "%HERE%check_sweep_js.js" || exit /b 1
findstr /c:"FAILED 0" "%HERE%uart_sim_result.txt" >nul || exit /b 1
exit /b 0
:fail
popd
echo Vivado step failed.
exit /b 1
