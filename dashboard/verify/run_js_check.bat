@echo off
rem dashboard/verify/run_js_check.bat -- runs tb_js_check.v in Vivado xsim, then compares with the JavaScript copy.
rem Builds in %TEMP% (no Vivado files in the project), copies the two output files back here, then runs check_js.js.
rem Needs Vivado 2026.1 at D:\vivado\2026.1\Vivado\bin and Node.js (Node only runs the JavaScript copy, it is not a simulator).
setlocal
set "HERE=%~dp0"
set "RTL=%HERE%..\..\rtl"
set "VBIN=D:\vivado\2026.1\Vivado\bin"
set "WORK=%TEMP%\burst_ecc_js_check"
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%"
pushd "%WORK%"
call "%VBIN%\xvlog.bat" "%RTL%\hamming_enc.v" "%RTL%\hamming_dec.v" "%RTL%\interleaver.v" "%RTL%\deinterleaver.v" "%RTL%\fault_injector.v" "%RTL%\burst_ecc_top.v" "%HERE%tb_js_check.v" || goto :fail
call "%VBIN%\xelab.bat" tb_js_check -debug off -s js_check || goto :fail
call "%VBIN%\xsim.bat" js_check -R || goto :fail
copy /y xsim_js_check.txt "%HERE%" >nul
copy /y xsim_tb_burst_trials.txt "%HERE%" >nul
popd
node "%HERE%check_js.js"
exit /b %errorlevel%
:fail
popd
echo Vivado step failed.
exit /b 1
