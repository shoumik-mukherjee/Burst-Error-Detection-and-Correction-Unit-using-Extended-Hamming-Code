@echo off
rem dashboard/verify/wave/run_wave.bat -- runs tb_wave.v in Vivado xsim and copies tb_wave.vcd and the xsim log here.
rem Builds in %TEMP% (no Vivado files in the project). Needs Vivado 2026.1 at D:\vivado\2026.1\Vivado\bin.
setlocal
set "HERE=%~dp0"
set "RTL=%HERE%..\..\..\rtl"
set "VBIN=D:\vivado\2026.1\Vivado\bin"
set "WORK=%TEMP%\burst_ecc_wave"
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%"
pushd "%WORK%"
call "%VBIN%\xvlog.bat" "%RTL%\hamming_enc.v" "%RTL%\hamming_dec.v" "%RTL%\interleaver.v" "%RTL%\deinterleaver.v" "%RTL%\fault_injector.v" "%RTL%\burst_ecc_top.v" "%HERE%tb_wave.v" || goto :fail
call "%VBIN%\xelab.bat" tb_wave -debug typical -s wave || goto :fail
call "%VBIN%\xsim.bat" wave -R -log xsim_wave.log || goto :fail
copy /y tb_wave.vcd "%HERE%" >nul
copy /y xsim_wave.log "%HERE%xsim_tb_wave.txt" >nul
rem shorten the project folder in the copied log to <project> (only the path; see ..\path_note.txt)
node "%HERE%..\shorten_paths.js" >nul || goto fail
popd
echo DONE: tb_wave.vcd and xsim_tb_wave.txt written to %HERE%
exit /b 0
:fail
popd
echo Vivado step failed.
exit /b 1
