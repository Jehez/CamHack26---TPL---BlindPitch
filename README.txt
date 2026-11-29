BLIND PITCH v9  -  standalone (needs no earlier version or folder)

CONTENTS
  index.html          the game. Double-click to play in Chrome/Edge/Firefox. Works offline.
  BlindPitch_v9.jsx   the game's source (single React file)
  kit\                offline AI training/measurement kit (optional - only to retrain the AI)

PLAY
  Unzip anywhere, open index.html. Nothing to install.

KIT SETUP (once, only to retrain). In PowerShell:
  winget install OpenJS.NodeJS.LTS
  winget install Python.Python.3.12
  (close PowerShell, open a new one)
  py -m pip install numpy

RUN THE KIT. In PowerShell, from inside the BlindPitch_v9 folder:
  cd kit
  .\run_check.bat      style check, ~2-5 min  -> kit\out\league_styles.md
  .\run_all.bat        full recalibration, ~5-10 min -> updates kit\params.json,
                       ..\BlindPitch_v9.jsx and ..\index.html, then opens the game
  Uses all 16 threads by default. Details: kit\README.md

WHAT'S NEW IN v9
  - Save protection: a player who saves a shot can't be tackled on the next step (shield icon).
  - Loose ball: if both teams step onto a loose ball together, the team whose half it's in gets it.
  - AI goes for loose balls (values winning the ball, dislikes leaving it loose).
  - Pings: 2 per player per stage. Cipher dropped; camera kept.
  - Planning panel: teammate's empty boxes removed (one-line Step 1 summary instead).
  - New symbols: Move = running figure / direction arrows, Pass = ball.
  - Hover help on every button, rewritten in plainer language.
