#!/usr/bin/env bash
# Linux/macOS. Full recalibration: ./run_all.sh   ·   style check only: ./run_all.sh check
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "check" ]; then node scripts/league.mjs --config league_styles.json && cp out/league.md out/league_styles.md; exit 0; fi
node scripts/calibrate_styles.mjs --styles long,press,block,wing && node scripts/apply_params.mjs --only styles
node scripts/gen_eval_data.mjs && python3 fit_eval.py && node scripts/apply_params.mjs --only eval
node scripts/apply_params.mjs --only none --jsx ../BlindPitch_v9.jsx --html ../index.html
echo "done → params.json"
