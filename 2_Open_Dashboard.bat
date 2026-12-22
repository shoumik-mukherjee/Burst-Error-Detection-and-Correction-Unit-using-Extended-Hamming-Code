@echo off
cd /d "%~dp0"
set "PAGE=file:///%~dp0dashboard/index.html#/demo"
set "PAGE=%PAGE:\=/%"
set "CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe"
set "EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if exist "%CHROME%" (
  echo Opening the dashboard demo in Chrome...
  start "" "%CHROME%" "%PAGE%"
  exit /b 0
)
if exist "%EDGE%" (
  echo Chrome not found. Opening the dashboard demo in Edge...
  start "" "%EDGE%" "%PAGE%"
  exit /b 0
)
echo Neither Chrome nor Edge was found:
echo   %CHROME%
echo   %EDGE%
echo Install Chrome: the board link needs Web Serial (Chrome or Edge only).
pause
exit /b 1
