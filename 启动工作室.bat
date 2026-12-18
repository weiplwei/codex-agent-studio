@echo off
setlocal
call "%~dp0scripts\start.bat" %*
set "studio_exit=%errorlevel%"
if not "%studio_exit%"=="0" pause
exit /b %studio_exit%
