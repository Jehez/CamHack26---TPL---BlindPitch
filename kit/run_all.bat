@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul || (echo Node.js not found. Install it, then open a NEW Command Prompt. & goto :err)
set "PY=py"
where py >nul 2>nul || set "PY=python"
where %PY% >nul 2>nul || (echo Python not found. Install it, then open a NEW Command Prompt. & goto :err)
%PY% -c "import numpy" 2>nul || (echo numpy missing. Run: %PY% -m pip install numpy & goto :err)
echo [1/4] Style calibration (tiki kept at its style-over-strength settings)
node scripts\calibrate_styles.mjs --styles long,press,block,wing || goto :err
node scripts\apply_params.mjs --only styles || goto :err
echo [2/4] Evaluation data
node scripts\gen_eval_data.mjs || goto :err
echo [3/4] Evaluation fit
%PY% fit_eval.py || goto :err
node scripts\apply_params.mjs --only eval || goto :err
echo [4/4] Patching the game files
node scripts\apply_params.mjs --only none --jsx ..\BlindPitch_v9.jsx --html ..\index.html || goto :err
echo.
echo DONE. Opening the game...
start "" "..\index.html"
pause
exit /b 0
:err
echo.
echo FAILED at the step above. Copy the error text and send it to Claude.
pause
exit /b 1
