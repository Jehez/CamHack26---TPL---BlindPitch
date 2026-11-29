# Blind Pitch: build history

A 2v2 blind-planning football game, built for a hackathon with the theme **Out of Sync**. This document records every build from the first prototype to v9: what changed and how it works.

**Stack**
- **Game:** React 18 and Tailwind v3 (CLI), bundled with esbuild into one self-contained `index.html`, plus a single-file `.jsx` source.
- **Training kit:** Node.js (`worker_threads`), plus Python/NumPy for one fitting step.

---

## 0. Concept phase

Six "out of sync" game concepts were each built as a single-file playable demo:

| Concept | Idea |
|---|---|
| Vector Drift | Map-and-timeline guessing game (Haversine distance, equirectangular map) |
| Phase Cage | Two-player oscilloscope / Lissajous duel (P1 horizontal, P2 vertical) |
| Cliffhanger | Two-player climbing robot: both hands released means a fall |
| RelayLap | Relay time-trial assembled from separately recorded sectors (deterministic input replay) |
| Lag Line | One player drives the pedals, the other steers, with a speed-dependent steering delay |
| **Blind Pitch** | **Blind simultaneous football planning. Taken forward.** |

---

## 1. Version timeline

| Version | Headline |
|---|---|
| v1 | Playable slice: simultaneous 5-step resolution, hot-seat curtain, goal widening; later the same day, 2v2 Blue vs Orange |
| v2 | Pings, teammate Step 1 visible, steps per stage 1–5, hover help, cleaner pitch |
| v3 | Half-line rules, goals-to-win, fixed goal width, keeper dive, shared "play" pause |
| v4 | AI rebuilt: playstyles, evaluation function, Monte Carlo planner; blind kickoff placement; training kit |
| v5 | AI-vs-AI auto-play with rewind; AI teammates may play different styles; league + SPRT |
| v6 | Home screen, locked match setup, playstyle fixed per match |
| v7 | Style rework: distinctness over strength; tiki-taka redefined |
| v8 | Multithreaded in-browser AI with identical plans; kit uses all threads; High-press retuned |
| v8.x | Keyboard shortcuts; switching footballer jumps to its first empty step (base for both demos) |
| v8.1 | Demo: encrypted public "touchline calls" (cipher). **Dropped.** |
| v8.2 | Demo: touchline camera + alternating plan order. **Kept.** |
| v9 | Save protection, loose-ball fixes, 2 pings, UI clean-up, standalone package |

---

## 2. Versions in detail

### v1: playable vertical slice
- **Board:** 12×8 grid, 4 controllers (`A1 A2 B1 B2`), each controlling 2 footballers (8 in total).
- **Stage:** each controller plans 5 steps; then all plans resolve **simultaneously, step by step**.
- **Actions:**
  - Move/dribble (1 tile, 8 directions).
  - Pass (≤ 4 tiles).
  - Shoot (≤ 5 tiles).
  - Tackle (lunge 1 tile).
  - Hold. A blank step is a hold.
- **Conditional actions:** a pass or shot queued before you have the ball resolves to Hold with a **NO BALL!** callout.
- **Interception:** any opponent on the pass or shot line (Bresenham) intercepts it.
- **"Sudden Opening"** guarantees every match ends:

  | Stages | Goal width | Extra rule |
  |---|---|---|
  | 1–2 | 2 tiles | — |
  | 3–4 | 4 tiles | Pass Magnet: a pass landing next to a teammate snaps to them |
  | 5+ | 6 tiles | Long-Shot Boost: 6-tile shots that can't be blocked on the way |
- **Scoring:** the first goal wins.
- **Hot-seat:** a full-screen privacy curtain between planners; nobody sees anyone else's plan.
- **AI:** a heuristic `aiPlan` (seeded RNG, role-based: forwards / defender / keeper). Any seat can be switched between Human and AI.
- **Tools:** Auto-Fill, Clear Step, Replay Stage, ghost paths showing your own future positions.
- **Same-day update (still v1):**
  - Teams renamed **Blue vs Orange**, with player labels BLUE 1/2 and ORANGE 1/2.
  - All four seats are human by default.
  - Added a **New Match** button.

### v2
- Each seat gets a segmented Human/AI toggle.
- **Steps per stage** adjustable from 1 to 5.
- **Pings:** mark a tile for your teammate, tagged with the selected step. Max 3.
- **Teammates see each other's Step 1**, shown as a dotted path.
- Info text moved into hover ⓘ tooltips; less text on the pitch.

### v3
- **Shooting only from the opponent's half** (callout **OWN HALF!**).
- **Tackle vs pass/shot on the same step:** the half the carrier's tile is in decides.
  - In the carrier's own half, the ball is released first (**PASSED FIRST! / SHOT FIRST!**).
  - Otherwise the tackle wins.
- **Goal size** selectable (2 or 4); later made **constant for the whole match**. Stage escalation keeps Pass Magnet (stage 3) and Long-Shot Boost (stage 5).
- **Goals to win:** n = 1–5. After each goal, the team that conceded kicks off.
- **New `ready` phase:** after all locks, a **▶ PLAY STAGE n** button so everyone watches together.
- **Match setup** moved into a ⚙ popover.
- Pings cleared at the end of each stage.
- Input order changed to footballer → tile → action. Reverted in v4.
- **AI:** less over-aggressive; the keeper returns home when possession is lost.
- **Keeper dive:** a shot from ≥ 4 tiles (Chebyshev distance) is saved by an opponent standing next to the target tile (**DIVING SAVE!**). Chosen from several long-shot penalty options.

### v4: AI rebuild + kickoff placement + training kit
- **Input reverted** to step → action → tile.
- **AI seeding:** randomness is seeded by match, point, stage and controller (`hashSeed`), so points stop repeating.
- **Blind kickoff placement**, a new phase before every point, behind the curtain:
  - footballers go in your own half;
  - the kicking team's player 1 must put a taker on the centre spot;
  - the defending team can't start within 1 tile of the centre spot;
  - clashes are bumped deterministically to the nearest free legal tile.
- **AI moved into `ai.js`:**
  - **Rule-aware heuristics:** pass under pressure in own half, dribble away from adjacent defenders, avoid diveable long shots, aim passes to use the magnet, treat the teammate's Step 1 and pings as priors.
  - **Playstyle generator `genPlan(θ)`:** six styles — Balanced, Tiki-taka, Long ball, High press, Low block + counter, Wing play. Each is a parameter vector θ, with per-match jitter θ ~ 𝒩(μₖ, Σₖ). Styles were drawn from a prior with a score/stage "switching" logit.
  - **Evaluation function:** `V = tanh(z/2) = 2σ(wᵀφ) − 1`. φ includes possession, expected threat (xT, by value iteration), xG (dive-aware, plus a Long-Shot Boost term), pressure, loose ball and cover. Fitted by logistic regression on simulated states labelled by who scores next.
  - **Flat Monte Carlo planner:**
    - N candidate plans and M shared opponent samples;
    - successive halving with common random numbers;
    - regret matching (RM+) on the payoff matrix gives a mixed strategy, which is sampled.
    - Think time 0.5 / 2 / 5 s maps to (N, M) = (120, 50) / (300, 150) / (400, 200).
    - Time-sliced on the main thread, with an "AI thinking" bar.
- **Training kit (offline, run locally):**
  - `calibrate_styles` (Robbins–Monro on style levers, plus a strength floor of 40–60% vs Balanced);
  - `meta_game` (style mix);
  - `gen_eval_data` + `fit_eval.py` (xT + IRLS logistic fit);
  - `apply_params` (patches the parameters into the game files);
  - `run_all.bat` / `run_all.sh`.
- Parameters are embedded between `AI_PARAMS` markers and a `<script id="ai-params">` tag. The user's calibration runs were folded into later builds.

### v5
- **AI-vs-AI auto-play:**
  - the match advances on its own;
  - a control bar on the pitch (⏮ ◀ ▶/❚❚ ▶| LIVE, 1×/2×/4×) rewinds through the full match history;
  - pausing freezes the AI's thinking clock too.
- **AI teammates:** a new **Independent** (default) / **Synced** option. Independent teammates may have different styles, which fits the theme.
- **Kit:**
  - `league.mjs`: Bradley–Terry Elo, bootstrap CIs, Nash averaging, behaviour and health tables;
  - `sprt.mjs`: H₀ p = 0.50 vs H₁ p = 0.55, α = β = 0.05;
  - `meta_pairs.mjs`: a pair meta-game.

### v6
- **Home screen** with START, then a **Match setup** screen before every match. Setup is locked during the match.
- **Playstyle fixed for the whole match.** "Random" is one uniform pick at kickoff. Removed: the style prior, score/stage switching and the pair prior. The meta-game scripts became diagnostics only.
- **Kit:** `league_styles.json` + `run_check.bat` (a style check using planner agents).

### v7: style rework
- **Goal:** style distinctness over strength. Styles may sit within ±100–150 Elo of each other.
- **Tiki-taka redefined** as high pass frequency and long runs of consecutive passes, not just short passes.
  - New style parameter `pf` (pass-frequency bias): tiki 0.8, long −0.2.
  - New signature stats `passRate` (completed passes per 10 possession steps) and `passRun` (consecutive completed passes per possession).
- **Planner style bonus** rewritten: payoff `V + lS·Sₖ`, with lS raised from 0.15 to 0.5. Sₖ per style:

  | Style | Sₖ measures |
  |---|---|
  | press | line height + pressure + balls won high |
  | block | deep, compact defending |
  | long | forward pass distance |
  | tiki | completed passes + longest run − long balls |
  | wing | ball width |
- `mc.diversity` changed from 0.15 to 0: candidates come only from the AI's own style.
- Style tooltips added to the setup screen.

### v8: performance + tuning
- **In-browser Web Worker pool:**
  - size `hardwareConcurrency − 1`, at most 8, started from a Blob URL;
  - 4 s ping handshake; falls back to the main thread (`?workers=0` forces this).
- **Planner split:**
  - `mcCore` (the algorithm) yields `{rows, from, to}` work requests;
  - `mcPlan` (same thread) and `mcPlanPool` (workers) fill them;
  - both produce **identical plans**, verified in Node and the browser.
- **`styleFade`:** the style bonus is weighted ×1 in stages 1–2, ×½ in stages 3–4 and ×¼ from stage 5, so late in a point every AI just goes for goal.
- **High press retuned:** target defensive line 6.0; params `h` 5, `np` 3, `pt` 0.9, `lS` 0.7.
- Params v24 = the user's v23 calibration + the press settings. All six styles were within about 60 Elo.
- **Kit** now uses all logical threads by default (`os.availableParallelism`).

### v8.x (shared base for v8.1 / v8.2)
- **Keyboard shortcuts:**
  - steps 1–5; Tab switches footballer;
  - M / P / S / T / H / G (move, pass, shoot, tackle, hold, ping);
  - Del clears a step; F auto-fills; Enter locks or continues;
  - Space pauses; ← / → scrub the replay; Esc cancels.
- Switching footballer jumps to its **first empty step**.

### v8.1: cipher demo (dropped)
- Pings were replaced by **public touchline calls** (📣, 2 per player). Everyone hears the tile and step.
- **Ciphers:** each team has a secret cipher, one of 8 bijections (literal, ±1 or ±2 columns, mirrored rows, ±1 step), re-rolled after every goal.
- **Bluffing:** "shout literally" sends an uncoded call. Humans keep a notebook guess of the opponents' cipher.
- **AI decoding:** a Bayesian posterior over the 8 ciphers, from each call and the footballers' subsequent behaviour.
- **Teams alternate who plans first:** odd stages `A1 A2 B1 B2`, even stages `B2 B1 A2 A1`.

### v8.2: touchline camera demo (kept)
- **Once per point,** each team may reveal **one opponent footballer's Step 1**, only for an opponent whose player has already planned this stage. Both teammates see the reveal.
- **AI use:** an AI uses its camera if:
  - the opponents have the ball, or
  - the ball is within 4 columns of its own goal, or
  - the stage is ≥ 3.

  It targets the opponent carrier, otherwise the opponent nearest the ball. The planner then fixes the revealed Step 1 in every opponent sample.
- Same alternating plan order as v8.1.

### v9: final
- **Engine:**
  - **Save protection:** whoever saves a shot (`save` or `dive`) holds `ball.safe` for exactly one step. Tackles on them that step emit **SAVE PROTECTED!** This closes the "shoot at the keeper, then tackle him" exploit.
  - **Contested loose ball:** movers from the team whose half the ball is in win the tile. Within a side, a tackle beats a move, then the lowest id wins. Everyone else bounces back (**FIRST TO IT!**).
- **AI:**
  - **Payoff:** +0.15 for winning the ball within a stage, −0.03 per step the ball is loose (`eval.ball`).
  - **`genPlan`:** a footballer adjacent to a loose ball always goes for it.
  - **Effect** over 30 planner matches, v8 → v9:
    - steps with a loose ball: 3.7% → 2.2%;
    - longest loose spell: 9 steps → 5;
    - stages per point: 12.1 → 8.2.
- **Game:**
  - Cipher dropped; pings restored at **2 per player per stage**; camera kept.
- **UI:**
  - Teammate's empty timeline boxes replaced by a one-line Step 1 summary.
  - Move icon changed to 🏃 and Pass to ⚽ (they previously looked alike).
  - Hover help on every button, rewritten in plain language.
- **Packaging:** a standalone zip (game + kit + README) that needs no earlier version. Params v25.

---

## 3. Final architecture (v9)

### Engine (`core.js`)
`resolveStep(state, plans)` is a pure, deterministic function. Each step runs in a strict phase order:
1. **Positioning and collisions:**
   - a footballer standing still keeps their tile;
   - swaps bounce back;
   - a lone tackler wins a contested tile;
   - contested loose ball: home half wins.
2. **Tackles:** subject to the half precedence rule and save protection.
3. **Passes and shots:** Bresenham line, interception, Pass Magnet, keeper dive, Long-Shot Boost.
4. **Loose-ball pickup.**

**State:** `{ pos: {1..8: [c,r]}, ball: { carrier, at, safe? } }`. Events carry `type`, `text`, `id` and `at`.

### AI (`ai.js`)
- `genPlan` (style generator, θ per style) → `mcCore` (candidates × opponent samples, successive halving, RM+) → a plan sampled from the mixed strategy.
- **Payoff:** `V(s) + lS·styleFade·Sₖ + ball terms`. A goal scores ±1.
- **Information:** the AI sees only what its seat sees — its teammate's Step 1 and pings, plus camera reveals. Opponent plans are sampled with uniformly random styles.
- **Simulations per AI turn** (full 5-step stages): about 2,200 at 0.5 s, 7,500 at 2 s and 10,500 at 5 s.

### UI (`BlindPitch.jsx`)
- **Phases:** `home → setup → [curtain → place] → reveal → [curtain → plan | think] ×4 → ready → play → post | goal → over`. The kickoff placement steps run only when placement is on.
- **Match history** feeds the rewind viewer.
- **Worker pool:** `createAIPool`, running the embedded `WORKER_SRC` (an esbuild IIFE of `worker.js`).

### Build (`build.sh`)
1. esbuild bundles the worker.
2. A Python step concatenates engine + AI + worker string + UI into `BlindPitch_v9.jsx`.
3. The Tailwind CLI builds the CSS.
4. esbuild bundles the app.
5. Everything is inlined into `index.html`, together with `<script id="ai-params">`.

### Training kit (`kit/`)
- **Shared code:** the same `core.js` / `ai.js` as the game. Matches run headless on a `worker_threads` pool using all threads.
- **`calibrate_styles`:** Robbins–Monro, `θ ← clip(θ − aₙ(hi−lo)(ŝ − s*)/scale)` with `aₙ = a₀/(n+1+n₀)^0.602`. Levers:

  | Stat | Lever |
  |---|---|
  | passLen | L |
  | possession | r |
  | passRate | pf |
  | passRun | lRisk |
  | wonOppHalf | zp |
  | defLine | h |
  | width | w |
  | shotDist | dShot |

  Plus the strength floor.
- **`gen_eval_data` + `fit_eval.py`:**
  - xT by value iteration, `X = s⊙g + PX`;
  - IRLS logistic regression;
  - reports log loss, Brier score, AUC and ECE.
- **`league`:** Bradley–Terry ratings on mirrored seeds, bootstrap CIs, Nash averaging (RM+), behaviour and health tables.
- **`sprt`:** sequential test with bounds ±2.94.
- **`apply_params`:** patches `params.json` into the `.jsx` and `.html`.

### Testing (throughout)
- **Node checks:**
  - every simulated match ends;
  - targeted engine scenarios (blind combos, save protection, loose-ball races);
  - parity between `mcPlan` and `mcPlanPool`.
- **Playwright (headless Chrome) regression scripts:**
  - human flow and AI-vs-AI flow;
  - rewind;
  - camera;
  - shortcuts;
  - ping cap;
  - worker fallback (no Worker support, worker dying mid-turn);
  - identical stage logs with 4 workers vs 1.

---

## 4. Considered and not pursued

- **8v8 and 6v6:** too complex; the game stays at 4 footballers per side.
- **Tree search, hyper-parameter tuning, online opponent modelling:** discussed and left out.
- **Reinforcement learning:** discussed, not implemented.
- **Forcing AI teammates to share one style:** reversed in v5.
- **Score- or stage-dependent style switching, win-rate-weighted style mixes:** removed in v6.
- **Touchline cipher:** dropped after the v8.1 playtest.

---

*Created by TPL*
