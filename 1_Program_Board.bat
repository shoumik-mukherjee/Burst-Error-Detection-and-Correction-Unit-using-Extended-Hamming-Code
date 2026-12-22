@echo off
cd /d "%~dp0"
echo Plug in the USB cable and switch the EDGE Artix 7 board on, then wait...
echo.
if not exist "D:\vivado\2026.1\Vivado\bin\vivado.bat" (
  echo Vivado not found at D:\vivado\2026.1\Vivado\bin\vivado.bat
  echo PROGRAMMING FAILED - see board\build\program.log
  pause
  exit /b 1
)
if exist board\build\program.log del /q board\build\program.log
call "D:\vivado\2026.1\Vivado\bin\vivado.bat" -mode batch -source board\program.tcl -log board\build\program.log -journal board\build\program.jou
set RC=%ERRORLEVEL%
echo.
echo ================================================================
if exist board\build\program.log findstr /b /c:"PROGRAMMED OK" /c:"NO BOARD FOUND" board\build\program.log
findstr /b /c:"PROGRAMMED OK" board\build\program.log >nul 2>&1
if %RC%==0 if not errorlevel 1 (
  echo BOARD PROGRAMMED
  goto end
)
echo PROGRAMMING FAILED - see board\build\program.log
:end
echo ================================================================
pause
