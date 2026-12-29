@echo off
rem Imperium on Windows: double-click this file. See README.md for help.
rem It needs Node.js 18 or later: it uses the copy on this computer, or offers to put one in
rem .node\ inside this folder. Nothing outside this folder is changed.
setlocal
title Imperium
pushd "%~dp0"
if not exist "web\index.html" goto missing
if not exist "serve.mjs" goto missing

set "TEST=process.exit(parseInt(process.versions.node)>=18?0:1)"
set "NODE=node.exe"
"%NODE%" -e "%TEST%" >nul 2>nul && goto run
set "NODE=%ProgramFiles%\nodejs\node.exe"
"%NODE%" -e "%TEST%" >nul 2>nul && goto run
set "NODE=%~dp0.node\win\node.exe"
"%NODE%" -e "%TEST%" >nul 2>nul && goto run

echo.
echo   Imperium needs Node.js 18 or later, and this computer does not have it.
echo   It can be downloaded from nodejs.org, about 35 MB, into this folder only.
echo.
choice /C YN /N /M "  Download it now? [Y/N] "
if errorlevel 2 goto declined
powershell -NoProfile -ExecutionPolicy Bypass -File "tools\get-node.ps1"
if errorlevel 1 goto failed
"%NODE%" -e "%TEST%" >nul 2>nul || goto unusable

:run
"%NODE%" serve.mjs %*
if errorlevel 1 goto stopped
popd
exit /b 0

:missing
echo.
echo   Some of the game's files are missing. If you opened this from inside a zip file,
echo   right-click the zip, choose Extract All, and start it from the extracted folder.
goto end
:declined
echo.
echo   Nothing was downloaded. You can install Node.js yourself from https://nodejs.org
goto end
:failed
echo.
echo   Node.js was not installed. You can install it yourself from https://nodejs.org
goto end
:unusable
echo.
echo   The downloaded Node.js does not run on this version of Windows. It needs Windows 10 or later.
goto end
:stopped
echo.
echo   Imperium stopped. If there is an error above, README.md may help.
:end
echo.
pause
popd
exit /b 1
