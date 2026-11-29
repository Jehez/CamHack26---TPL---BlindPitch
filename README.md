# ⚽ Blind Pitch v9

**Plan five moves. Blind. Together.**

Blind Pitch is a 2v2 tactical football game:
- You and your teammate each **secretly plan five steps** for your footballers, and the opponents do the same.
- Then every plan plays out **at the same time**, step by step.
- You never see your teammate's full plan, only their first step and a couple of pings. You never see the opponents' plan at all.

Pass to where your teammate *should* be. Tackle where the striker *will* be.

> This folder is **standalone**. It doesn't need any earlier version of Blind Pitch.

---

## Quick start

1. Unzip anywhere.
2. Double-click **`index.html`**. It opens in Chrome, Edge or Firefox.
3. Press **START**, choose your settings, then press **KICK OFF**.

There is nothing to install and no internet connection needed. The whole game is that one file.

---

## What's in the folder

```
BlindPitch_v9/
├── index.html          the game (open this)
├── BlindPitch_v9.jsx   the game's source code (one React file)
├── README.md           this file
└── kit/                optional AI training & measurement kit (see below)
```

---

## How to play

### Teams
- **Blue vs Orange** on a 12×8 pitch, with 4 footballers per team.
- Each team has **two players**:
  - **Player 1** controls the two forwards.
  - **Player 2** controls the defender (#3 / #7) and the keeper (#4 / #8).
- Any of the four seats can be **Human** or **AI**. Humans share one screen; a curtain hides each plan from the others.

### A stage
1. **Plan.** Each player plans up to **5 steps** for both of their footballers. Players plan one at a time, and the team that plans first **alternates every stage**.
2. **Lock.** Your plan is sealed.
3. **Play.** All 8 footballers carry out their steps **simultaneously**, one step at a time.
4. **Repeat** until someone scores. The team that conceded kicks off the next point. The first team to the target score wins.

### Actions

| | Action | Key | What it does |
|---|---|---|---|
| 🏃 | **Move** | M | One tile in any of 8 directions. If you have the ball, you dribble it. |
| ⚽ | **Pass** | P | To any tile up to 4 away. A teammate standing there catches it; otherwise the ball is left loose. An opponent in the ball's path intercepts it. |
| ◎ | **Shoot** | S | At a gold goal tile up to 5 away (6 from Stage 5), and only from the opponent's half. An opponent in the path or on the target saves it. |
| ✕ | **Tackle** | T | Lunge one tile. You win the ball if the carrier ends the step there, swaps tiles with you, or stood still on it. |
| ■ | **Hold** | H | Stand still. Blank steps are holds. |
| ◉ | **Ping** | G | Mark a tile for your teammate, tagged with a step ("be here on step 3"). **2 per player per stage.** |
| 📷 | **Camera** | V | See one opponent's Step 1 (details below). |

**Planning order:** pick a step → pick an action → click a highlighted tile.

You can queue a pass or shot before you have the ball. If the ball hasn't reached you by that step, it fizzles: **NO BALL!**

### What you can see

| You see | You don't see |
|---|---|
| Your teammate's **Step 1** (dotted line on the pitch) and their **pings** | The rest of your teammate's plan |
| One opponent's Step 1, **once per goal**, using the 📷 camera | Anything else the opponents planned |

The camera only works on an opponent whose player has **already planned this stage**. Your teammate sees what you saw.

### Rules worth knowing
- **Shooting:** only allowed from the opponent's half.
- **Tackle vs pass on the same step:** whose half the ball is in decides.
  - In your own half, your pass or shot gets away first (**PASSED FIRST!**).
  - In their half, the tackle wins.
- **Loose-ball race (new in v9):** if both teams step onto a loose ball together, the team whose half it's in gets it (**FIRST TO IT!**).
- **Save protection (new in v9):** a player who saves a shot can't be tackled on the next step (🛡, **SAVE PROTECTED!**).
- **Keeper dive:** a shot from 4+ tiles out can also be saved by an opponent standing next to the target tile (**DIVING SAVE!**).
- **Collisions:** footballers swapping tiles bounce back. A footballer standing still keeps their tile.
- **Every point ends.** Scoring gets easier as a point drags on, but the goal itself never changes size.
  - **Stage 3: Pass Magnet.** Passes snap to a teammate standing right next to the target.
  - **Stage 5: Long-Shot Boost.** Shots reach 6 tiles and can't be blocked on the way.
- **Blind kickoff** (optional): before each point, every player secretly places their footballers in their own half.
  - The kicking team's player 1 puts a taker on the centre spot.
  - The other team can't start inside the red box around it.
  - Two footballers on the same tile: the later one is bumped to the nearest free tile.

---

## Controls

### Mouse
Click a box in the timeline (footballer + step) → click an action → click a tile on the pitch.

Every button has hover help.

### Keyboard

| When | Key | Does |
|---|---|---|
| Planning | `1`–`5` | Choose step |
| | `Tab` | Switch footballer (jumps to its first empty step) |
| | `M` `P` `S` `T` `H` `G` `V` | Move · Pass · Shoot · Tackle · Hold · Ping · Camera |
| | `Del` / `Backspace` | Clear the selected step |
| | `F` | Auto-fill the empty steps |
| | `Enter` | Lock your plan |
| | `Esc` | Cancel the current action |
| Anytime else | `Enter` | Continue (lift curtain, kick off, play, next stage…) |
| | `Space` | Pause / play |
| | `←` `→` | Step backward / forward through the replay |

### Control bar (on the pitch)
- ⏮ jumps to the start of the stage; press again to go to the previous stage.
- ◀ steps back.
- ▶ / ❚❚ plays or pauses.
- ▶| steps forward.
- **LIVE** jumps back to the present.
- **1× / 2× / 4×** sets the playback speed.

---

## Match setup

Everything is chosen on the setup screen and locked for the whole match.

| Setting | Options |
|---|---|
| Each seat | Human or AI |
| AI style (per AI) | Balanced · Tiki-taka · Long ball · High press · Low block + counter · Wing play · Random |
| AI teammates | **Independent** (each has its own style) or **Synced** (both share one style) |
| AI think time | 0.5 s · 2 s · 5 s |
| Steps per stage | 1–5 (default 5) |
| Goal size | 2 or 4 tiles |
| Goals to win | 1–5 |
| Kickoff placement | On (blind) / Off (fixed formation) |
| Match seed | Same seed + same human moves = the same match, exactly |

### AI vs AI
Set all four seats to AI and the match plays itself. Pause (which also freezes the AI's thinking), rewind through every stage, or speed it up to 4×.

---

## The AI, briefly

Each AI keeps **one playstyle for the whole match**. "Random" picks one at kickoff.

| Style | Plays like |
|---|---|
| Balanced | no preference |
| Tiki-taka | passes constantly, in long chains |
| Long ball | goes forward fast with long passes |
| High press | high line, hunts the ball in your half |
| Low block + counter | sits deep and compact |
| Wing play | attacks down the flanks |

**Every AI turn:**
1. The AI writes hundreds of candidate plans in its own style.
2. It guesses hundreds of possible opponent plans.
3. It simulates the combinations with the real game engine: up to ~10,500 full stages per turn.
4. It scores each outcome with a learned position evaluation.
5. It keeps the best plans and picks between them with a **game-theory mixed strategy**, so it isn't predictable.

**The AI plays fair.** It only knows what a human in its seat would know: its teammate's Step 1, its teammate's pings, and its own camera look.

**Multithreaded, same moves everywhere.** The AI spreads its thinking over several browser threads (up to 8). It makes **exactly the same moves** on any machine; only the speed changes.

---

## Training kit (optional)

`kit/` holds the offline tools that tuned the AI:
- style calibration;
- the evaluation-function fit;
- a rating league (Bradley–Terry / Elo with confidence intervals);
- an SPRT test for new AI versions.

You only need it if you want to retrain or measure the AI. The game works without it.

### Setup (Windows, once)
Open **PowerShell** and run:

```
winget install OpenJS.NodeJS.LTS
winget install Python.Python.3.12
```

Close PowerShell, open a **new** PowerShell window, then run:

```
py -m pip install numpy
```

### Run
From inside the `BlindPitch_v9` folder:

```
cd kit
.\run_check.bat
.\run_all.bat
```

| Command | What it does | Time |
|---|---|---|
| `.\run_check.bat` | **Style check:** one AI per style, round-robin → `kit\out\league_styles.md` | ~2–5 min |
| `.\run_all.bat` | **Full recalibration** (see below) | ~5–10 min |

`run_all.bat` runs four steps in order:
1. recalibrates the styles;
2. refits the evaluation function;
3. updates `kit\params.json`, `BlindPitch_v9.jsx` and `index.html`;
4. opens the game.

The kit uses every CPU thread by default. Full details are in `kit\README.md`.

---

## Troubleshooting

- **The game opens blank.** Use an up-to-date Chrome, Edge or Firefox.
- **The AI feels slow.** Pick **0.5 s** think time on the setup screen.
- **You want single-thread AI** (for testing). Add `?workers=0` to the end of the page address. The AI's moves don't change.
- **"node / py is not recognized".** Close PowerShell and open a new window after installing. If `winget` itself is missing, install Node.js LTS from nodejs.org and Python 3 from python.org (tick *Add to PATH*).
- **A `.bat` file fails.** It stops and prints the step that failed. Copy that text when asking for help.

---

## What's new in v9

- **Save protection:** whoever saves a shot can't be tackled on the next step.
- **Loose balls:**
  - a contested loose ball goes to the team whose half it's in;
  - the AI now goes for loose balls instead of waiting (fewer standoffs, shorter points).
- **Pings:** 2 per player per stage.
- **📷 Touchline camera:** one look at an opponent's Step 1 per goal. Teams alternate who plans first.
- **Cleaner planning panel:** your teammate is shown as a one-line Step 1 summary instead of empty boxes.
- **Clearer symbols:** Move is 🏃, Pass is ⚽.
- **Hover help on every button,** rewritten in plain language.
- **Keyboard shortcuts** for everything. Switching footballer jumps to its first empty step.

---

<p align="center"><b>Created by TPL</b></p>
