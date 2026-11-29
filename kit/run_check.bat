@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul || (echo Node.js not found. Install it, then open a NEW Command Prompt. & goto :err)
set "PY=py"
where py >nul 2>nul || set "PY=python"
echo Style check under the Monte Carlo planner (one agent per style, ~2-5 min)
node scripts\league.mjs --config league_styles.json || goto :err
copy /y out\league.md out\league_styles.md >nul
echo.
echo DONE. Report: out\league_styles.md
pause
exit /b 0
:err
echo.
echo FAILED at the step above. Copy the error text and send it to Claude.
pause
exit /b 1
