# Blind Pitch v9: AI training and measurement kit

This kit runs offline calibration and measurement for the AI. It uses the same engine (`src/core.js`) and AI (`src/ai.js`) as the game, so everything fitted here applies directly in the game.

**Requirements**
- Node ≥ 18. No npm packages are needed.
- Python 3 with `numpy`, for `fit_eval.py` only.

**Threads.** Scripts use every logical thread by default (16 on a Ryzen 7 7840U). Override with `--threads n`.

## How styles work

Styles exist for variety, not strength; the Monte Carlo planner is what makes the AI strong.

- **Fixed per match.** Each AI keeps one style for the whole match: the one chosen in Match setup, or, for "Random", one uniform pick at kickoff.
- **Player 1 vs player 2.** Player 1 runs the forwards; player 2 runs the defender and keeper.
- **Synced.** A synced all-AI team uses player 1's style for both players.
- **Nothing reweights the picks.** There is no style mix, no per-point redraw and no score/stage switching.

`params.json` ships at v25: your v23 calibration, the v8 press settings (3 pressers, tackle commitment 0.9), and the v9 loose-ball weights `eval.ball` (`win` 0.15: planner bonus for winning the ball during a stage; `loose` 0.03: cost per step the ball is loose). Raise `loose` if AIs still stand off a loose ball; lower `win` if they dive in recklessly.

## v9 rule changes the kit already knows about

`src/core.js` is the v9 engine, so every calibration and league run uses the new rules:
- **Save protection:** the player who saves a shot can't be tackled on the next step.
- **Loose ball:** when both teams step onto a loose ball together, the team whose half it is in gets it.

Because these change the game, rerun `run_check.bat` once to see the styles still differ, and `run_all.bat` if you want the evaluation refitted to the v9 rules.

## Quick start (Windows, from inside this folder)

| Command | What it does | Time (8-core laptop) |
|---|---|---|
| `run_check.bat` | **Style check:** six planner agents, one fixed style each, round-robin → `out\league_styles.md`. Tells you whether styles still look different with the planner on top, and that none is a pushover. | ~2–5 min |
| `run_all.bat` | Full recalibration: styles (tiki excluded) → evaluation fit → patches `..\BlindPitch_v9.jsx` and `..\index.html` | ~5–10 min |

Linux/macOS: `./run_all.sh check` or `./run_all.sh`. In PowerShell, prefix the .bat files with `.\` (for example `.\run_check.bat`).

### Reading the style check

**The behaviour table is the point.** Styles should differ in:
- possession;
- pass length;
- width;
- defensive line;
- where the ball is won (share won in the opponent's half).

**If two styles look the same,** raise their `lS` in `params.json` (the planner's style-bonus weight, default 0.5, range 0–1) and rerun. Higher `lS` makes the planner favour plans that fit its style.

**What the planner's style bonus measures** (each scaled to about [0, 1]):

| Style | Bonus |
|---|---|
| press | high defensive line + pressure on the carrier + balls won in the opponent's half |
| block | deep, compact defending |
| long | forward distance of passes |
| tiki | pass frequency + longest run of consecutive completed passes, minus long balls |
| wing | ball width in possession |

The planner only generates candidate plans from its own style (`mc.diversity` = 0). The bonus fades as a point drags on: full weight in stages 1–2, ½ in stages 3–4 and ¼ from stage 5, so late in a point the AI goes for goal.

**Strength** is secondary: aim for every style within about ±150 Elo of Balanced.

## Scripts

| Script | Output | Updates in `params.json` |
|---|---|---|
| `calibrate_styles.mjs` | `out/styles.json`, `out/styles_log.csv` | `styles` (`apply_params.mjs --only styles`) |
| `gen_eval_data.mjs` + `fit_eval.py` | `data/*.csv`, `out/eval.json` | `eval` (`--only eval`) |
| `league.mjs` | `out/league.md`, `out/league.json` | — (measurement) |
| `sprt.mjs` | console verdict | — (checkpoint gate) |
| `meta_game.mjs`, `meta_pairs.mjs` | `out/meta*.json` | — (diagnostics only: which styles/pairings beat which) |
| `apply_params.mjs` | `params.json` (+ patched game files with `--jsx`/`--html`) | merges `out/styles.json` / `out/eval.json` |

Every script lists its flags in its header comment. All of them accept `--params`, `--threads` and `--seed`.

## League (measuring progress)

Configure in `league.json` (general) or `league_styles.json` (style check). Each agent has:

| Field | Values |
|---|---|
| `name` | unique label |
| `planner` | `gen` (style AI only, fast) or `mc` (Monte Carlo planner, about 1.6 s per planner-vs-planner match per thread at N60/M30) |
| `mc` | `{N, M}`: planner size |
| `sync` | `true`: both teammates share one style |
| `styles` | `"random"` (uniform, fixed per match), a style key, or `{"attack": …, "defence": …}` |
| `params` | path to a params.json, e.g. a checkpoint |

Each pair of agents plays `n` matches, on mirrored seeds (same seed, sides swapped).

**Ratings.**
- **Bradley–Terry:** $P(i \text{ beats } j)=\gamma_i/(\gamma_i+\gamma_j)$, fitted by MM with a ½–½ pseudo-game per pairing. Reported on the Elo scale, $400\log_{10}(\gamma_i/\gamma_{\text{anchor}})$.
- **95% CIs:** bootstrap over matches within each pairing.

**Nash averaging.** RM+ on the agent win table. "vs Nash mix" is each agent's payoff against the Nash mix: 0 means the agent is in the support; negative means a mix of others beats it.

**Behaviour** per agent: possession, pass completion, pass length, turnovers and shots per 10 steps, conversion, dive-saved share, ball wins in the opponent's half, defensive line, width.

**Health** over all points: stages per point (mean, median, p90, max, share over 20), timeouts, and how often the kicking team wins the point.

## Checkpoint test (SPRT)

```
node scripts\sprt.mjs --candidate path\to\candidate_params.json [--baseline params.json] [--planner gen|mc]
```

This tests H0: p = 0.50 against H1: p = 0.55 with α = β = 0.05, where p = P(candidate wins), on mirrored pairs. It stops as soon as the log-likelihood ratio leaves $[\ln\frac{\beta}{1-\alpha}, \ln\frac{1-\beta}{\alpha}] = [-2.94, 2.94]$, usually within a few hundred matches. Adopt a checkpoint only on "ACCEPT H1".

## Methods

**Style identity.** Robbins–Monro on one lever parameter per signature statistic:

$$\theta_j \leftarrow \mathrm{clip}\big(\theta_j - a_n(\mathrm{hi}_j-\mathrm{lo}_j)(\hat s_j - s^*_j)/\mathrm{scale}_j\big), \qquad a_n = a_0/(n+1+n_0)^{0.602}.$$

| Signature | Lever |
|---|---|
| `passLen` | `L` |
| `possession` | `r` |
| `passRate` (completed passes per 10 possession steps) | `pf` |
| `passRun` (consecutive completed passes per possession) | `lRisk` |
| `wonOppHalf` | `zp` |
| `defLine` | `h` |
| `width` | `w` |
| `shotDist` | `dShot` |

Targets are in `targets.json`.

**Strength floor.** If a style's win rate against Balanced (~1070 mirrored matches, SE ≈ 1.5 pp) falls outside [40, 60]%, β is stepped toward the band.

**Evaluation function.** $V=2\sigma(w^\top\phi)-1$.
- xT by value iteration on possession transitions: $X=s\odot g+PX$.
- Logistic regression (IRLS, no intercept, because the features are antisymmetric). Train/test split by match.
- Reports log loss, Brier, AUC, decile calibration and ECE. Ship if test log loss beats the "before" line and ECE < ~0.02.

**On-policy pass (optional, slow).** Add `--planner mc` to `gen_eval_data.mjs` or `league.mjs` to use the real in-game planner. Cost is about 9 s per match per thread at N80/M40, so cut `--n` / `--matches` accordingly.

## Files

```
src/core.js, src/ai.js     same engine and AI as the game (keep in sync)
scripts/common.mjs         argument parsing, params loading, worker pool, progress bar
scripts/worker.mjs         runs headless matches in worker threads (per-team params / planner / sync)
scripts/calibrate_styles.mjs · gen_eval_data.mjs · league.mjs · sprt.mjs · apply_params.mjs
scripts/meta_game.mjs · meta_pairs.mjs   diagnostics only
fit_eval.py                evaluation fit (numpy)
params.json                current calibrated parameters (v25)
targets.json · league.json · league_styles.json   configuration
run_check.bat · run_all.bat · run_all.sh
```
