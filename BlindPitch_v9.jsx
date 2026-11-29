import React, { useEffect, useMemo, useRef, useState } from "react";
/* BlindPitch v9 — single-file build: engine (core) + AI (styles, evaluation, Monte Carlo planner) + UI.
   The DEFAULT_AI_PARAMS block between the AI_PARAMS markers is rewritten by kit/apply_params.mjs. */

/* ════════ ENGINE ════════ */
/* ═══════════════════════ Blind Pitch — deterministic rules engine + AI ═══════════════════════ */
export const COLS = 12, ROWS = 8, STEPS = 5;
export const CTRLS = ["A1", "A2", "B1", "B2"];
export const UNITS = [
  { id: 1, team: "A", ctrl: "A1" }, { id: 2, team: "A", ctrl: "A1" }, { id: 3, team: "A", ctrl: "A2" }, { id: 4, team: "A", ctrl: "A2" },
  { id: 5, team: "B", ctrl: "B1" }, { id: 6, team: "B", ctrl: "B1" }, { id: 7, team: "B", ctrl: "B2" }, { id: 8, team: "B", ctrl: "B2" },
];
export const unitsOf = (ctrl) => UNITS.filter((u) => u.ctrl === ctrl).map((u) => u.id);
export const teamOf = (id) => UNITS[id - 1].team;
export const attackCol = (team) => (team === "A" ? COLS - 1 : 0);     // goal line a team shoots at
export const dirOf = (team) => (team === "A" ? 1 : -1);

/* Sudden Opening schedule */
export function rules(stage, goalBase = 2) {
  const tier = stage >= 5 ? 3 : stage >= 3 ? 2 : 1;
  const w = Math.min(ROWS, goalBase), top = ROWS / 2 - w / 2;   // goal width is fixed for the whole match
  const goalRows = Array.from({ length: w }, (_, i) => top + i);
  return { goalRows, width: w, magnet: tier >= 2, shotRange: tier === 3 ? 6 : 5, unblockable: tier === 3, dive: true, label: `${w}-TILE`, tier };
}
/* Keeper dive applies to shots from this many tiles out (Chebyshev distance). */
export const DIVE_RANGE = 4;
/* Halves: Blue (A) defends cols 0–5, Orange (B) defends cols 6–11. */
export const HALF_COL = COLS / 2;
export const inOwnHalf = (team, col) => (team === "A" ? col < HALF_COL : col >= HALF_COL);

export const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
export const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
export const inB = (p) => p[0] >= 0 && p[0] < COLS && p[1] >= 0 && p[1] < ROWS;
export const key = (p) => `${p[0]},${p[1]}`;
/* Tiles strictly after `a` up to and including `b` (Bresenham). */
export function line(a, b) {
  const out = []; let [x0, y0] = a; const [x1, y1] = b;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  while (!(x0 === x1 && y0 === y1)) { const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } out.push([x0, y0]); }
  return out;
}

export function kickoff(team = "A") {
  const base = { 1: [5, 3], 2: [3, 5], 3: [3, 1], 4: [1, 4], 5: [7, 4], 6: [8, 2], 7: [8, 6], 8: [10, 3] };
  if (team === "A") return { pos: base, ball: { carrier: 1, at: [5, 3] } };
  const m = (p) => [COLS - 1 - p[0], ROWS - 1 - p[1]], pos = {};
  for (let i = 1; i <= 4; i++) { pos[i + 4] = m(base[i]); pos[i] = m(base[i + 4]); }
  return { pos, ball: { carrier: 5, at: [...pos[5]] } };
}
const clone = (s) => ({ pos: Object.fromEntries(Object.entries(s.pos).map(([k, v]) => [k, [...v]])), ball: { carrier: s.ball.carrier, at: [...s.ball.at] } });
export const HOLD = { t: "hold" };
export const actionAt = (plans, id, k) => { const c = UNITS[id - 1].ctrl; return plans[c]?.[id]?.[k] || HOLD; };

/* ─────────── One step, strict phase order ─────────── */
export function resolveStep(state, plans, k, stage, goalBase = 2) {
  const R = rules(stage, goalBase), s = clone(state), ev = [], ids = UNITS.map((u) => u.id);
  const safe = state.ball.safe ?? null;   // v9: the player who saved a shot last step can't be tackled this step (clone drops the flag)
  const act = Object.fromEntries(ids.map((id) => [id, actionAt(plans, id, k)]));
  const start = Object.fromEntries(ids.map((id) => [id, [...s.pos[id]]]));
  const carrier0 = s.ball.carrier;

  // Phase 1 — positioning (Move/Dribble/Tackle)
  const fin = {};
  for (const id of ids) {
    const a = act[id];
    if (a.t === "move" || a.t === "tackle") { const t = [start[id][0] + a.d[0], start[id][1] + a.d[1]]; fin[id] = inB(t) ? t : start[id]; }
    else fin[id] = start[id];
  }
  const hits = []; // [tackler, victim]
  const opp = (a, b) => teamOf(a) !== teamOf(b);
  let changed = true, guard = 0;
  while (changed && guard++ < 50) {
    changed = false;
    const by = {};
    for (const id of ids) (by[key(fin[id])] ||= []).push(id);
    for (const group of Object.values(by)) {
      if (group.length < 2) continue;
      const stayers = group.filter((id) => eq(fin[id], start[id])), movers = group.filter((id) => !eq(fin[id], start[id]));
      // v9: several footballers reach the loose ball's tile → the side whose half it is in gets there first
      if (!carrier0 && !stayers.length && eq(fin[group[0]], state.ball.at)) {
        const home = inOwnHalf("A", state.ball.at[0]) ? "A" : "B", homeMovers = movers.filter((id) => teamOf(id) === home);
        const side = homeMovers.length ? homeMovers : movers, tk = side.filter((id) => act[id].t === "tackle");
        const winner = Math.min(...(tk.length ? tk : side));   // within a side: a tackle beats a move, then the lower number
        for (const m of movers) if (m !== winner) { fin[m] = start[m]; changed = true; }
        if (!ev.some((e) => e.type === "first")) ev.push({ type: "first", id: winner, at: [...state.ball.at], text: "FIRST TO IT!" });
        continue;
      }
      if (stayers.length) {
        for (const m of movers) { if (act[m].t === "tackle" && stayers.some((st) => opp(m, st))) hits.push([m, stayers.find((st) => opp(m, st))]); fin[m] = start[m]; changed = true; }
      } else {
        const tk = movers.filter((id) => act[id].t === "tackle");
        const winner = tk.length === 1 ? tk[0] : null;
        for (const m of movers) if (m !== winner) { if (winner && opp(winner, m)) hits.push([winner, m]); fin[m] = start[m]; changed = true; }
      }
    }
    for (const a of ids) for (const b of ids) {
      if (a < b && !eq(fin[a], start[a]) && !eq(fin[b], start[b]) && eq(fin[a], start[b]) && eq(fin[b], start[a])) {
        if (act[a].t === "tackle" && opp(a, b)) hits.push([a, b]);
        if (act[b].t === "tackle" && opp(b, a)) hits.push([b, a]);
        fin[a] = start[a]; fin[b] = start[b]; changed = true;
      }
    }
  }
  for (const id of ids) s.pos[id] = fin[id];
  if (s.ball.carrier) s.ball.at = [...s.pos[s.ball.carrier]]; // dribble carries the ball
  for (const id of ids) {
    if (!eq(fin[id], start[id])) ev.push({ type: id === s.ball.carrier ? "dribble" : act[id].t === "tackle" ? "lunge" : "move", id, from: start[id], to: fin[id] });
  }

  // Phase 2 — tackles
  if (s.ball.carrier) {
    const c = s.ball.carrier;
    const candidates = ids.filter((id) => act[id].t === "tackle" && opp(id, c)).filter((id) => {
      const tgt = [start[id][0] + act[id].d[0], start[id][1] + act[id].d[1]];
      return eq(tgt, s.pos[c]) || (eq(tgt, start[c]) && eq(start[c], s.pos[c])) || hits.some(([t, v]) => t === id && v === c);
    });
    if (candidates.length && c === safe) {
      ev.push({ type: "shielded", id: c, tackler: candidates[0], at: [...s.pos[c]], text: "SAVE PROTECTED!" });
    } else if (candidates.length) {
      const t = candidates[0], ca = act[c];
      const releasing = ca.t === "pass" || ca.t === "shoot";
      if (releasing && inOwnHalf(teamOf(c), s.pos[c][0])) {
        // Home-half priority: the ball leaves before the tackle lands.
        ev.push({ type: "beat", id: c, by: t, at: [...s.pos[c]], text: ca.t === "pass" ? "PASSED FIRST!" : "SHOT FIRST!" });
      } else {
        s.ball.carrier = t; s.ball.at = [...s.pos[t]];
        ev.push({ type: "tackle", id: t, victim: c, at: [...s.pos[t]], text: "TACKLE!" });
      }
    }
  }
  const mid = clone(s);

  // Phase 3 — passes & shots
  let goal = null;
  for (const id of ids) {
    const a = act[id];
    if (a.t !== "pass" && a.t !== "shoot") continue;
    if (s.ball.carrier !== id) { if (!ev.some((e) => e.type === "tackle" && e.victim === id)) ev.push({ type: "noball", id, at: [...s.pos[id]], text: "NO BALL!" }); continue; }
    if (a.t === "shoot" && inOwnHalf(teamOf(id), s.pos[id][0])) { ev.push({ type: "ownhalf", id, at: [...s.pos[id]], text: "OWN HALF!" }); continue; }
    const from = s.pos[id], path = line(from, a.to);
    let blockedBy = null, blockAt = null;
    for (let i = 0; i < path.length; i++) {
      const occ = ids.find((o) => eq(s.pos[o], path[i]));
      if (occ && opp(occ, id)) {
        const onTarget = i === path.length - 1;
        if (a.t === "shoot" && R.unblockable && !onTarget) continue; // long-shot boost: only a keeper on the target tile can save
        blockedBy = occ; blockAt = path[i]; break;
      }
    }
    // Keeper dive: a shot from 4+ tiles out is also saved by a defender standing next to the target tile.
    if (!blockedBy && a.t === "shoot" && R.dive && cheb(from, a.to) >= DIVE_RANGE) {
      const diver = ids.find((o) => opp(o, id) && cheb(s.pos[o], a.to) === 1);
      if (diver) {
        s.ball.carrier = diver; s.ball.at = [...s.pos[diver]]; s.ball.safe = diver;
        ev.push({ type: "dive", kind: "shoot", target: [...a.to], id, by: diver, from: [...from], to: [...a.to], at: [...s.pos[diver]], text: "DIVING SAVE!" });
        continue;
      }
    }
    if (blockedBy) {
      s.ball.carrier = blockedBy; s.ball.at = [...blockAt]; if (a.t === "shoot") s.ball.safe = blockedBy;
      ev.push({ type: a.t === "shoot" ? "save" : "intercept", kind: a.t, target: [...a.to], id, by: blockedBy, from: [...from], to: [...blockAt], at: [...blockAt], text: a.t === "shoot" ? "SAVED!" : "INTERCEPTED!" });
      continue;
    }
    if (a.t === "shoot") {
      const team = teamOf(id), onGoal = a.to[0] === attackCol(team) && R.goalRows.includes(a.to[1]);
      if (onGoal) {
        goal = { team, scorer: id, step: k, at: [...a.to] };
        s.ball.carrier = null; s.ball.at = [a.to[0] + (team === "A" ? 0.6 : -0.6), a.to[1]];
        ev.push({ type: "goal", kind: "shoot", target: [...a.to], id, from: [...from], to: [...a.to], at: [...a.to], text: "GOAL!" });
        break;
      }
      s.ball.carrier = null; s.ball.at = [...a.to];
      ev.push({ type: "wide", kind: "shoot", target: [...a.to], id, from: [...from], to: [...a.to], at: [...a.to], text: "WIDE!" });
      continue;
    }
    // pass arrival
    let recv = ids.find((o) => o !== id && !opp(o, id) && eq(s.pos[o], a.to)), magnet = false;
    if (!recv && R.magnet) {
      const adj = ids.filter((o) => o !== id && !opp(o, id) && Math.abs(s.pos[o][0] - a.to[0]) + Math.abs(s.pos[o][1] - a.to[1]) === 1);
      if (adj.length) { recv = adj[0]; magnet = true; }
    }
    if (recv) {
      s.ball.carrier = recv; s.ball.at = [...s.pos[recv]];
      ev.push({ type: "connect", kind: "pass", target: [...a.to], id, to: [...s.pos[recv]], from: [...from], recv, magnet, at: [...s.pos[recv]], text: magnet ? "CONNECTED! (magnet)" : "CONNECTED!" });
    } else {
      s.ball.carrier = null; s.ball.at = [...a.to];
      ev.push({ type: "nowhere", kind: "pass", target: [...a.to], id, from: [...from], to: [...a.to], at: [...a.to], text: "PASS TO NOWHERE!" });
    }
  }

  // Phase 4 — loose ball pickup
  if (!goal && !s.ball.carrier) {
    const taker = ids.find((o) => eq(s.pos[o], s.ball.at));
    if (taker) { s.ball.carrier = taker; ev.push({ type: "pickup", id: taker, at: [...s.ball.at], text: "PICKED UP" }); }
  }
  return { mid, end: s, events: ev, goal, actions: act, carrier0 };
}

export function resolveStage(state, plans, stage, steps = STEPS, goalBase = 2) {
  const frames = []; let s = state, goal = null;
  for (let k = 0; k < steps; k++) {
    const r = resolveStep(s, plans, k, stage, goalBase);
    frames.push(r); s = r.end;
    if (r.goal) { goal = r.goal; break; }
  }
  return { frames, final: s, goal };
}

/* ─────────── Planning helpers ─────────── */
export const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
/* Where a unit expects to be at the start of step k (0-based), following its own queued moves. */
export function projected(start, steps, k) {
  let p = [...start];
  for (let i = 0; i < k; i++) { const a = steps?.[i]; if (a && (a.t === "move" || a.t === "tackle")) { const t = [p[0] + a.d[0], p[1] + a.d[1]]; if (inB(t)) p = t; } }
  return p;
}
export function legalTargets(type, from, team, stage, goalBase = 2) {
  const R = rules(stage, goalBase), out = [];
  if (type === "shoot" && inOwnHalf(team, from[0])) return out;
  if (type === "move" || type === "tackle") for (const d of DIRS) { const t = [from[0] + d[0], from[1] + d[1]]; if (inB(t)) out.push(t); }
  if (type === "pass") for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) { const t = [c, r]; const d = cheb(from, t); if (d >= 1 && d <= 4) out.push(t); }
  if (type === "shoot") { const gc = attackCol(team); for (const r of R.goalRows) { const t = [gc, r]; if (cheb(from, t) <= R.shotRange) out.push(t); } }
  return out;
}

/* ─────────── Lightweight heuristic AI (blind: sees board + its own units only) ─────────── */
/* Roles: A1/B1 run the forwards; A2/B2 run a defender and the keeper. */
export const ROLE = { 1: "fwd", 2: "fwd", 3: "def", 4: "gk", 5: "fwd", 6: "fwd", 7: "def", 8: "gk" };

export const clampC = (c) => Math.max(0, Math.min(COLS - 1, c));

/* ─────────── Kickoff placement ───────────
   Each player places their own two footballers in their own half, blind to everyone (teammate included).
   Kicking-off team: its player 1 (A1 / B1) must put one footballer on the centre spot — that one takes the kickoff.
   Defending team: may not start next to the centre spot. Clashes (teammates choosing the same tile) are bumped
   deterministically to the nearest free legal tile. */
export const CENTRE_SPOT = { A: [HALF_COL - 1, 3], B: [HALF_COL, 4] };
export const TAKER_CTRL = { A: "A1", B: "B1" };
export function legalPlacement(team, kickTeam, t) {
  if (!inB(t) || !inOwnHalf(team, t[0])) return false;
  if (team !== kickTeam && cheb(t, CENTRE_SPOT[kickTeam]) <= 1) return false;
  return true;
}
export function placementTiles(team, kickTeam) {
  const out = [];
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (legalPlacement(team, kickTeam, [c, r])) out.push([c, r]);
  return out;
}
/* placements: { ctrl: { id: [c, r] } } in planning order → final state + list of bumps */
export function resolvePlacements(placements, kickTeam, order = CTRLS) {
  const pos = {}, taken = new Set(), bumps = [];
  const spot = CENTRE_SPOT[kickTeam], takerCtrl = TAKER_CTRL[kickTeam];
  const taker = Number(Object.entries(placements[takerCtrl] || {}).find(([, p]) => eq(p, spot))?.[0]) || unitsOf(takerCtrl)[0];
  pos[taker] = [...spot]; taken.add(key(spot));
  for (const ctrl of order) for (const id of unitsOf(ctrl)) {
    if (id === taker) continue;
    const team = teamOf(id), want = placements[ctrl]?.[id];
    let p = want && legalPlacement(team, kickTeam, want) && !taken.has(key(want)) ? want : null;
    if (!p) {
      const start = want || [team === "A" ? 2 : COLS - 3, 3];
      const cand = placementTiles(team, kickTeam).filter((t) => !taken.has(key(t)))
        .sort((a, b) => cheb(a, start) - cheb(b, start) || Math.abs(a[1] - start[1]) - Math.abs(b[1] - start[1]) || a[0] - b[0] || a[1] - b[1]);
      p = cand[0];
      if (want) bumps.push({ id, from: want, to: p });
    }
    pos[id] = [...p]; taken.add(key(p));
  }
  return { state: { pos, ball: { carrier: taker, at: [...spot] } }, bumps, taker };
}

/* ════════ AI ════════ */
/* ═══════════════════════ Blind Pitch v4 — AI: styles, evaluation, Monte Carlo planner ═══════════════════════
   Everything here is deterministic given a seed. The game and the training kit use this same file. */

/* ─────────── Parameters (the training kit rewrites this block; see kit/README.md) ─────────── */
/*AI_PARAMS_BEGIN*/
export const DEFAULT_AI_PARAMS = {"version":28,"styles":{"balanced":{"L":2.5,"bFwd":0.8,"lRisk":1,"r":0.15,"dShot":5,"w":0.5,"h":3,"np":1,"zp":11,"pt":0.55,"f":0.5,"alpha":0.45,"g":0,"beta":1.5,"lS":0,"pf":0},"tiki":{"L":1.6751,"bFwd":0.3,"lRisk":2,"r":0.6,"dShot":4.239,"w":0.5,"h":4,"np":1,"zp":6,"pt":0.5,"f":0.3,"alpha":0.2,"g":0,"beta":3,"lS":0.5,"pf":0.8},"long":{"L":2.1028,"bFwd":1.2,"lRisk":0.6,"r":0.1,"dShot":6,"w":0.6,"h":3,"np":1,"zp":8,"pt":0.6,"f":0.9,"alpha":0.5,"g":0,"beta":1.5,"lS":0.5,"pf":-0.2},"press":{"L":2.5,"bFwd":0.9,"lRisk":1,"r":0.2,"dShot":4,"w":0.5,"h":5,"np":3,"zp":11,"pt":0.9,"f":0.8,"alpha":0.4,"g":1.5,"beta":1.1865,"lS":0.7,"pf":0},"block":{"L":3,"bFwd":1,"lRisk":1.2,"r":0.1,"dShot":4,"w":0.3,"h":1,"np":1,"zp":3,"pt":0.6,"f":0.4,"alpha":0.3,"g":0,"beta":2,"lS":0.5,"pf":0},"wing":{"L":2.5,"bFwd":0.8,"lRisk":1,"r":0.3,"dShot":4.7068,"w":1,"h":4,"np":1,"zp":8,"pt":0.55,"f":0.5,"alpha":0.5,"g":0,"beta":1.5,"lS":0.5,"pf":0}},"styleSigmaFrac":0.12,"eval":{"weights":{"poss":-0.1325,"xT":1.9977,"xG":0.27,"pressure":0.1528,"loose":-0.1524,"cover":-0.1817,"boostXG":0.1575},"xT":[[0.06725,0.06795,0.07189,0.07664,0.07664,0.07189,0.06795,0.06725],[0.07061,0.07307,0.07311,0.07494,0.07494,0.07311,0.07307,0.07061],[0.08149,0.08002,0.08032,0.08072,0.08072,0.08032,0.08002,0.08149],[0.102,0.10095,0.10126,0.10134,0.10134,0.10126,0.10095,0.102],[0.14379,0.14127,0.1367,0.13579,0.13579,0.1367,0.14127,0.14379],[0.20541,0.20106,0.19213,0.18751,0.18751,0.19213,0.20106,0.20541],[0.26989,0.27462,0.25683,0.23899,0.23899,0.25683,0.27462,0.26989],[0.34098,0.35529,0.32807,0.30032,0.30032,0.32807,0.35529,0.34098],[0.53791,0.56444,0.48793,0.44934,0.44934,0.48793,0.56444,0.53791],[0.49152,0.54777,0.47914,0.40634,0.40634,0.47914,0.54777,0.49152],[0.44356,0.45031,0.3807,0.28828,0.28828,0.3807,0.45031,0.44356],[0.40142,0.42634,0.39539,0.36703,0.36703,0.39539,0.42634,0.40142]],"ball":{"win":0.15,"loose":0.03}},"mc":{"budgetMs":5000,"N":400,"M":200,"M0":8,"minSurvivors":8,"rmIters":2000,"diversity":0}};
/*AI_PARAMS_END*/

/* In the browser, a <script id="ai-params" type="application/json"> block (written by kit/apply_params.mjs) overrides the defaults. */
export function loadParams() {
  try {
    const el = typeof document !== "undefined" && document.getElementById("ai-params");
    if (el && el.textContent.trim()) return mergeParams(DEFAULT_AI_PARAMS, JSON.parse(el.textContent));
  } catch (e) { /* fall back to defaults */ }
  return DEFAULT_AI_PARAMS;
}
export function mergeParams(base, over) {
  const out = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k])) out[k] = mergeParams(out[k], v);
    else out[k] = v;
  }
  return out;
}

export const STYLE_KEYS = ["balanced", "tiki", "long", "press", "block", "wing"];
export const STYLE_NAMES = { balanced: "Balanced", tiki: "Tiki-taka", long: "Long ball", press: "High press", block: "Low block + counter", wing: "Wing play" };
export const PARAM_RANGES = {
  L: [1, 4], bFwd: [0, 1.5], lRisk: [0, 2.5], r: [0, 0.6], dShot: [2, 6], w: [0, 1], h: [1, 5], np: [0, 3], zp: [3, 11],
  pt: [0.3, 0.9], f: [0, 1], alpha: [0, 0.6], g: [0, 2], beta: [0.5, 3], lS: [0, 1], pf: [-0.5, 1.5],
};
export const MATE = { A1: "A2", A2: "A1", B1: "B2", B2: "B1" };
export const planOrder = (stage) => (stage % 2 ? ["A1", "A2", "B1", "B2"] : ["B2", "B1", "A2", "A1"]);   // teams alternate who plans first (public calls / cameras)

/* ─────────── Seeded randomness ─────────── */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function hashSeed(...xs) {
  let h = 2166136261 >>> 0;
  for (const x of xs) { const v = typeof x === "string" ? [...x].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) : x >>> 0; h ^= v; h = Math.imul(h, 16777619) >>> 0; h ^= h >>> 13; }
  return h >>> 0;
}
const gauss = (rand) => { const u = Math.max(1e-12, rand()), v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pickWeighted = (rand, entries) => { const tot = entries.reduce((s, [, w]) => s + Math.max(0, w), 0); let x = rand() * tot; for (const [k, w] of entries) { x -= Math.max(0, w); if (x <= 0) return k; } return entries[entries.length - 1][0]; };

/* ─────────── Styles: fixed for the whole match. θ ~ N(μ_k, Σ_k) drawn once per controller per match ─────────── */
export function jitterTheta(mu, rand, frac) {
  const th = {};
  for (const [k, [lo, hi]] of Object.entries(PARAM_RANGES)) th[k] = clamp((mu[k] ?? (k === "pf" || k === "lS" ? 0 : (lo + hi) / 2)) + gauss(rand) * frac * (hi - lo), lo, hi);
  th.np = Math.round(th.np);
  return th;
}
export function styleState(params, key, rand) { return { key, theta: jitterTheta(params.styles[key], rand, params.styleSigmaFrac) }; }
const randomStyle = (rand) => STYLE_KEYS[Math.floor(rand() * STYLE_KEYS.length)];
/* Style keys for the four controllers of one match. Styles exist for variety, not strength, so "random" is uniform.
   forced: {A1: key|'random', ...}; sync: bool or {A, B} — a synced all-AI team uses player 1's style for both.
   Humans are modelled as Balanced (only used as an AI teammate's model of them). */
export function pickMatchStyles(seed, { slots = {}, forced = {}, sync = false } = {}) {
  const out = {};
  for (const t of ["A", "B"]) {
    const c1 = `${t}1`, c2 = `${t}2`, ai = (c) => (slots[c] ?? "ai") === "ai";
    const pick = (c) => (forced[c] && forced[c] !== "random" ? forced[c] : randomStyle(rng(hashSeed(seed >>> 0, c, "style"))));
    const synced = typeof sync === "object" ? !!sync[t] : !!sync;
    out[c1] = ai(c1) ? pick(c1) : "balanced";
    out[c2] = ai(c2) ? (synced && ai(c1) ? out[c1] : pick(c2)) : "balanced";
  }
  return out;
}
export function matchStyles(P, seed, keys) {
  return Object.fromEntries(Object.entries(keys).map(([c, key]) => [c, styleState(P, key, rng(hashSeed(seed >>> 0, c, key, "theta")))]));
}

/* ─────────── Occupancy model: opponent o is uniform on N_ρ(x_o) ∩ pitch ─────────── */
function occGrid(positions, rho) {
  const g = new Float64Array(COLS * ROWS).fill(1);
  for (const p of positions) {
    const cells = [];
    for (let dc = -rho; dc <= rho; dc++) for (let dr = -rho; dr <= rho; dr++) { const c = p[0] + dc, r = p[1] + dr; if (c >= 0 && c < COLS && r >= 0 && r < ROWS) cells.push(c * ROWS + r); }
    const w = 1 / cells.length;
    for (const i of cells) g[i] *= 1 - w;
  }
  for (let i = 0; i < g.length; i++) g[i] = 1 - g[i];
  return g; // q(x) = P(some opponent on x)
}
const qAt = (g, t) => g[t[0] * ROWS + t[1]];
const noneOn = (g, tiles) => tiles.reduce((s, t) => s * (1 - qAt(g, t)), 1);
const nbhd = (t, rho = 1) => { const out = []; for (let dc = -rho; dc <= rho; dc++) for (let dr = -rho; dr <= rho; dr++) { const x = [t[0] + dc, t[1] + dr]; if (inB(x)) out.push(x); } return out; };

/* Shot quality from p at goal tile t.  xG = Π_path(1−q) · (1 − P(opponent on t)) · (1 − 1[d≥4]·P(opponent reaches N1(t)))
   Path tiles use the occupancy grid g; the keeper/dive terms use actual opponent positions with a reach model
   (keepers barely move, so a uniform-neighbourhood model is far too optimistic about long shots). */
const ON_T = [0.6, 0.3, 0.08], REACH = [1, 1, 0.45, 0.15];
function shotXG(p, t, g, R, opp) {
  const path = line(p, t), inner = path.slice(0, -1);
  const pathClear = R.unblockable ? 1 : noneOn(g, inner);
  let keeper = 1, dive = 1;
  for (const o of opp) { const d = cheb(o, t); keeper *= 1 - (ON_T[d] ?? 0); dive *= 1 - (REACH[d] ?? 0); }
  return pathClear * keeper * (cheb(p, t) >= DIVE_RANGE ? dive : 1);
}
/* ─────────── Evaluation V(s) = 2σ(w·φ(s)) − 1 from `team`'s point of view ─────────── */
export const frameOf = (team, p) => (team === "A" ? [p[0], p[1]] : [COLS - 1 - p[0], ROWS - 1 - p[1]]);
export function defaultXT(a, r) { return 0.04 + 0.6 * Math.exp(-(COLS - 1 - a) / 2.5) * (1 - 0.12 * Math.abs(r - (ROWS - 1) / 2)); }
export function xTValue(evalP, team, p) { const [a, r] = frameOf(team, p); return evalP.xT ? evalP.xT[a][r] : defaultXT(a, r); }
export function features(s, team, stage, goalBase) {
  const R = rules(stage, goalBase), opp = team === "A" ? "B" : "A";
  const mine = UNITS.filter((u) => u.team === team).map((u) => u.id), theirs = UNITS.filter((u) => u.team === opp).map((u) => u.id);
  const c = s.ball.carrier, own = c && teamOf(c) === team, oppHas = c && !own;
  const gOpp = occGrid(theirs.map((i) => s.pos[i]), 1), gOwn = occGrid(mine.map((i) => s.pos[i]), 1);
  const bestXG = (shooter, g, tm) => {
    const p = s.pos[shooter]; if (inOwnHalf(tm, p[0])) return 0;
    const foes = (tm === team ? theirs : mine).map((i) => s.pos[i]);
    let best = 0; for (const t of legalTargets("shoot", p, tm, stage, goalBase)) best = Math.max(best, shotXG(p, t, g, R, foes));
    return best;
  };
  const pressureOn = (carrier, foes, tm) => { const p = s.pos[carrier]; const n = foes.filter((i) => cheb(s.pos[i], p) <= 1).length; return n * (inOwnHalf(tm, p[0]) ? 0.5 : 1); };
  const cover = (tm, ids) => { const gc = attackCol(tm === "A" ? "B" : "A"); const rows = R.goalRows; return rows.filter((r) => ids.some((i) => cheb(s.pos[i], [gc, r]) <= 1)).length / rows.length; };
  const xg = (own ? bestXG(c, gOpp, team) : 0) - (oppHas ? bestXG(c, gOwn, opp) : 0);
  let loose = 0;
  if (!c) { const dm = Math.min(...mine.map((i) => cheb(s.pos[i], s.ball.at))), dt = Math.min(...theirs.map((i) => cheb(s.pos[i], s.ball.at))); loose = clamp((dt - dm) / 3, -1, 1); }
  return {
    poss: own ? 1 : oppHas ? -1 : 0,
    own, oppHas, ballFrame: frameOf(team, s.ball.at),
    xG: xg,
    pressure: (oppHas ? pressureOn(c, mine, opp) : 0) - (own ? pressureOn(c, theirs, team) : 0),
    loose,
    cover: cover(team, mine) - cover(opp, theirs),
    boostXG: R.unblockable ? xg : 0,
  };
}
export function evaluate(s, team, stage, goalBase, evalP) {
  const f = features(s, team, stage, goalBase), w = evalP.weights;
  const xT = (f.own ? xTValue(evalP, team, s.ball.at) : 0) - (f.oppHas ? xTValue(evalP, team === "A" ? "B" : "A", s.ball.at) : 0);
  const z = w.poss * f.poss + w.xT * xT + w.xG * f.xG + w.pressure * f.pressure + w.loose * f.loose + w.cover * f.cover + w.boostXG * f.boostXG;
  return Math.tanh(z / 2); // = 2σ(z) − 1
}

/* ─────────── Style bonus S_k(stage) ∈ ~[0, 1]: how much a resolved stage looks like style k (planner payoff += lS·S_k) ───────────
   press: high line + pressure on the carrier when defending + balls won in the opponent's half
   block: deep and compact when defending          long: forward distance of passes
   tiki : pass frequency (completed passes) + longest run of consecutive completed passes − long balls
   wing : ball width while in possession            balanced: 0 */
const WON_TYPES = new Set(["intercept", "save", "dive"]);
export function styleBonus(styleKey, frames, team) {
  if (styleKey === "balanced" || !frames.length) return 0;
  const dir = dirOf(team), ownGoal = attackCol(team === "A" ? "B" : "A"), centre = (ROWS - 1) / 2;
  const outfield = UNITS.filter((u) => u.team === team && ROLE[u.id] !== "gk").map((u) => u.id);
  let defF = 0, line = 0, compact = 0, pressure = 0, wonHigh = 0, possF = 0, width = 0, fwd = 0, done = 0, run = 0, bestRun = 0, longBalls = 0;
  for (const f of frames) {
    const c = f.end.ball.carrier, mine = !!c && teamOf(c) === team;
    if (c && !mine) {
      defF++;
      const d = outfield.map((id) => Math.abs(f.end.pos[id][0] - ownGoal) / (COLS - 1));
      line += d.reduce((x, y) => x + y, 0) / d.length;
      compact += 1 - (Math.max(...d) - Math.min(...d));
      if (outfield.some((id) => cheb(f.end.pos[id], f.end.ball.at) <= 1)) pressure++;
    }
    if (mine) { possF++; width += Math.abs(f.end.ball.at[1] - centre) / centre; }
    for (const e of f.events) {
      if (e.kind === "pass" && e.id && teamOf(e.id) === team) {
        const len = cheb(e.from, e.target), gain = (e.target[0] - e.from[0]) * dir;
        if (gain > 0) fwd += gain / 4;
        if (len >= 3) longBalls++;
        if (e.type === "connect") { done++; run++; if (run > bestRun) bestRun = run; } else run = 0;
      }
      const winner = e.type === "tackle" ? e.id : WON_TYPES.has(e.type) ? e.by : null;
      if (winner && teamOf(winner) === team && !inOwnHalf(team, e.at[0])) wonHigh++;
    }
    if (!mine) run = 0;
  }
  switch (styleKey) {
    case "press": return defF ? 0.35 * (line / defF) + 0.35 * (pressure / defF) + 0.3 * Math.min(1, wonHigh) : 0.3 * Math.min(1, wonHigh);
    case "block": return defF ? 0.6 * (1 - line / defF) + 0.4 * (compact / defF) : 0;
    case "long": return Math.min(1, fwd / 2);
    case "tiki": return 0.5 * Math.min(1, done / 3) + 0.5 * Math.min(1, bestRun / 3) - 0.2 * Math.min(1, longBalls);
    case "wing": return possF ? width / possF : 0;
    default: return 0;
  }
}

/* ─────────── Plan generator g_θ (rule-aware heuristics, softmax in β) ─────────── */
/* ctx: { goalBase, steps, fixed: {id: [action|null]}, mate: { step1: {id: action}, pings: [{c,r,step}] }, greedy } */
export function genPlan(state, ctrl, stage, theta, rand, ctx = {}) {
  const goalBase = ctx.goalBase ?? 2, steps = ctx.steps ?? STEPS, R = rules(stage, goalBase);
  const mine = unitsOf(ctrl), team = teamOf(mine[0]), dir = dirOf(team), gc = attackCol(team), ownGoal = attackCol(team === "A" ? "B" : "A");
  const others = UNITS.map((u) => u.id).filter((id) => !mine.includes(id));
  const oppIds = others.filter((id) => teamOf(id) !== team), mateIds = others.filter((id) => teamOf(id) === team);
  const plan = Object.fromEntries(mine.map((id) => [id, Array.from({ length: steps }, (_, k) => ctx.fixed?.[id]?.[k] || null)]));
  const pp = Object.fromEntries(mine.map((id) => [id, [...state.pos[id]]]));
  const oppPos = oppIds.map((o) => state.pos[o]);
  const occ = [occGrid(oppPos, 1), occGrid(oppPos, 2)];
  const gK = (k) => occ[k >= 1 ? 1 : 0];
  // Teammate (other controller): Step 1 is visible if they planned first; pings hint where they will be.
  const mateStep1 = ctx.mate?.step1 || {}, matePings = ctx.mate?.pings || [];
  const matePos = (id, k) => { const a = mateStep1[id]; const p = state.pos[id]; if (k >= 1 && a && (a.t === "move" || a.t === "tackle")) { const t = [p[0] + a.d[0], p[1] + a.d[1]]; if (inB(t)) return t; } return p; };
  let holder = mine.includes(state.ball.carrier) ? state.ball.carrier : null;
  const teamHas = !!state.ball.carrier && teamOf(state.ball.carrier) === team;
  const bp = state.ball.at, carrierPos = state.ball.carrier ? state.pos[state.ball.carrier] : null;
  const occupied = (t, self, k) => mine.some((m) => m !== self && eq(pp[m], t)) || oppIds.some((o) => eq(state.pos[o], t)) || mateIds.some((m) => eq(matePos(m, k), t));
  const pick = (opts) => {
    if (!opts.length) return null;
    if (ctx.greedy) return opts.reduce((a, b) => (b.u > a.u ? b : a));
    const m = Math.max(...opts.map((o) => o.u)), ws = opts.map((o) => Math.exp(theta.beta * (o.u - m)));
    let x = rand() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < opts.length; i++) { x -= ws[i]; if (x <= 0) return opts[i]; }
    return opts[opts.length - 1];
  };
  const mv = (from, to, t = "move") => ({ t, d: [to[0] - from[0], to[1] - from[1]] });
  const stepToward = (from, to, self, k, jitter = 0.3) => {
    if (eq(from, to)) return from;
    let best = from, bs = -Math.hypot(to[0] - from[0], to[1] - from[1]) - 0.05;
    for (const d of DIRS) { const t = [from[0] + d[0], from[1] + d[1]]; if (!inB(t) || occupied(t, self, k)) continue; const sc = -Math.hypot(to[0] - t[0], to[1] - t[1]) + rand() * jitter; if (sc > bs) { bs = sc; best = t; } }
    return best;
  };
  const apply = (id, a) => { if (a.t === "move" || a.t === "tackle") { const t = [pp[id][0] + a.d[0], pp[id][1] + a.d[1]]; if (inB(t)) pp[id] = t; } };
  const centre = (ROWS - 1) / 2, wTerm = (from, to) => (theta.w - 0.5) * (Math.abs(to[1] - centre) - Math.abs(from[1] - centre)) / centre;
  const tackleRisk = (p, k) => inOwnHalf(team, p[0]) ? 0 : (1 - noneOn(gK(k), nbhd(p, 1).filter((x) => !eq(x, p)))) * 0.5; // precedence: own half = ball leaves first
  const dribbleRisk = (y, k) => (1 - noneOn(gK(k), nbhd(y, 1).filter((x) => !eq(x, y)))) * 0.5;
  const halfEdge = team === "A" ? HALF_COL - 1 : HALF_COL;
  const keepOwnHalf = (c) => (team === "A" ? Math.min(c, halfEdge) : Math.max(c, halfEdge));
  const gRows = R.goalRows, goalMid = (gRows[0] + gRows[gRows.length - 1]) / 2;
  const shotPath = [[...bp], ...line(bp, [ownGoal, clamp(bp[1], gRows[0], gRows[gRows.length - 1])])];
  const onShotLine = (colsOut) => { const c = clampC(ownGoal + colsOut * dir); const hit = shotPath.find((t) => t[0] === c); return hit ? [...hit] : [c, Math.round(goalMid)]; };
  const ballDist = Math.abs(bp[0] - ownGoal);
  const outfield = UNITS.filter((u) => u.team === team && ROLE[u.id] !== "gk").map((u) => u.id);
  const pressers = [...outfield].sort((x, y) => cheb(state.pos[x], bp) - cheb(state.pos[y], bp) || x - y).slice(0, Math.round(theta.np));
  const pressing = ballDist <= theta.zp;

  for (let k = 0; k < steps; k++) {
    const order = holder ? [...mine.filter((m) => m !== holder), holder] : [...mine];
    for (const id of order) {
      if (plan[id][k]) {
        const a = plan[id][k];
        if ((a.t === "pass" || a.t === "shoot") && holder === id) holder = a.t === "pass" ? (mine.find((m) => m !== id && eq(pp[m], a.to)) || null) : null;
        apply(id, a); continue;
      }
      const p = pp[id], role = ROLE[id];
      let a;
      if (holder === id) {
        const opts = [], g = gK(k);
        // shots (only from the opponent's half, within the style's range; keeper-dive aware)
        // tier 3 (long-shot boost): range opens up, but only dive-safe targets score well (xG carries the dive factor)
        const dMax = R.unblockable ? Math.max(theta.dShot, R.shotRange) : theta.dShot, urgency = R.unblockable ? 0.6 : R.magnet ? 0.25 : 0;
        for (const t of legalTargets("shoot", p, team, stage, goalBase)) {
          if (cheb(p, t) > dMax) continue;
          const xg = shotXG(p, t, g, R, oppPos);
          opts.push({ a: { t: "shoot", to: t }, u: 5 * xg - 0.5 + urgency, kind: "shoot" });
        }
        // passes: own partner (exact), other-controller mates (predicted, lead, magnet), pinged tiles
        const partner = mine.find((m) => m !== id), targets = [];
        targets.push({ t: [...pp[partner]], recv: 0.95, own: true });
        for (const m of mateIds) {
          const q = matePos(m, k + 1), sure = mateStep1[m] ? 0.7 : 0.5;
          targets.push({ t: q, recv: sure });
          targets.push({ t: [q[0] + dir, q[1]], recv: sure * 0.7 });
          if (R.magnet) for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) targets.push({ t: [q[0] + d[0], q[1] + d[1]], recv: sure * 0.8 });
        }
        for (const pg of matePings) if (pg.step - 1 === k || pg.step - 1 === k + 1) targets.push({ t: [pg.c, pg.r], recv: 0.75 });
        const seen = new Set();
        for (const { t, recv, own } of targets) {
          const d = cheb(p, t), kk = `${t[0]},${t[1]}`;
          if (!inB(t) || d < 1 || d > 4 || seen.has(kk)) continue; seen.add(kk);
          const comp = recv * noneOn(g, line(p, t)) * (1 - tackleRisk(p, k));
          const dcol = (t[0] - p[0]) * dir;
          const u = theta.bFwd * dcol / 2 - theta.lRisk * (1 - comp) - (d - theta.L) ** 2 / 6 + (dcol <= 0 ? theta.r : 0) + 0.6 * wTerm(p, t) + (theta.pf ?? 0);
          opts.push({ a: { t: "pass", to: [...t] }, u, kind: "pass", own });
        }
        // dribbles and hold
        for (const d of DIRS) {
          const y = [p[0] + d[0], p[1] + d[1]];
          if (!inB(y) || occupied(y, id, k)) continue;
          const dcol = (y[0] - p[0]) * dir;
          opts.push({ a: mv(p, y), u: 0.6 * theta.bFwd * dcol - theta.lRisk * dribbleRisk(y, k) + 0.6 * wTerm(p, y), kind: "dribble" });
        }
        opts.push({ a: HOLD, u: 0.6 * theta.r - theta.lRisk * dribbleRisk(p, k) * (inOwnHalf(team, p[0]) ? 0.5 : 1) - 0.1, kind: "hold" });
        const o = pick(opts);
        a = o.a;
        if (o.kind === "shoot") holder = null;
        else if (o.kind === "pass") holder = o.own ? partner : null;
      } else if (teamHas || holder) {
        const ballNow = holder ? pp[holder] : bp;
        if (role === "gk") a = mv(p, stepToward(p, [clampC(ownGoal + Math.round(theta.g) * dir), clamp(Math.round(goalMid), 0, ROWS - 1)], id, k));
        else if (role === "def") a = mv(p, stepToward(p, [keepOwnHalf(clampC(ownGoal + Math.round(theta.h) * dir)), id % 2 ? 3 : 4], id, k));
        else {
          // forwards: run ahead of the ball (depth f) into a lane (width w); anticipatory shot late in the stage
          const lane = clamp(Math.round(centre + (id % 2 ? -1 : 1) * (0.5 + 3 * theta.w)), 0, ROWS - 1);
          const tgt = [clampC(ballNow[0] + dir * Math.round(1 + 3 * theta.f)), clamp(lane + (rand() < 0.3 ? (rand() < 0.5 ? -1 : 1) : 0), 0, ROWS - 1)];
          const shotsHere = legalTargets("shoot", p, team, stage, goalBase).filter((t) => cheb(p, t) <= theta.dShot);
          if (k >= Math.max(1, steps - 2) && shotsHere.length && rand() < theta.alpha) {
            const g = gK(k); a = { t: "shoot", to: shotsHere.reduce((b, t) => (shotXG(p, t, g, R, oppPos) > shotXG(p, b, g, R, oppPos) ? t : b)) };
          } else a = mv(p, stepToward(p, tgt, id, k));
        }
      } else {
        // defending or loose ball
        if (!carrierPos && role !== "gk" && cheb(p, bp) === 1) {
          // v9: next to a loose ball → go for it (in our half we win the race; away from home a tackle is the better bet)
          a = mv(p, bp, inOwnHalf(team, bp[0]) || rand() < 0.4 ? "move" : "tackle");
        } else if (role === "gk") {
          const home = [clampC(ownGoal), clamp(Math.round(goalMid + (rand() < 0.5 ? 0 : rand() < 0.5 ? -1 : 1)), gRows[0], gRows[gRows.length - 1])];
          if (carrierPos && Math.abs(carrierPos[0] - ownGoal) <= 2 && cheb(p, carrierPos) === 1 && rand() < 0.75) a = mv(p, carrierPos, "tackle");
          else if (!carrierPos && Math.abs(bp[0] - ownGoal) <= 1 + theta.g && cheb(p, bp) <= 2) a = cheb(p, bp) === 1 ? mv(p, bp, rand() < 0.5 ? "tackle" : "move") : mv(p, stepToward(p, bp, id, k));
          else a = mv(p, stepToward(p, home, id, k));
        } else if (pressers.includes(id) && (pressing || !carrierPos)) {
          if (carrierPos && cheb(p, carrierPos) === 1) a = rand() < theta.pt ? mv(p, carrierPos, "tackle") : HOLD;
          else if (!carrierPos && cheb(p, bp) === 1) a = mv(p, bp, rand() < 0.5 ? "tackle" : "move");
          else a = mv(p, stepToward(p, bp, id, k));
        } else if (role === "def") {
          if (carrierPos && inOwnHalf(team, bp[0]) && cheb(p, carrierPos) === 1 && rand() < theta.pt * 0.8) a = mv(p, carrierPos, "tackle");
          else a = mv(p, stepToward(p, onShotLine(Math.max(1, Math.min(Math.round(theta.h), ballDist - 1))), id, k));
        } else {
          const stayHigh = rand() < theta.f;
          const tgt = stayHigh ? [clampC(halfEdge + dir * (1 + Math.round(2 * theta.f))), id % 2 ? 2 : 5] : ballDist > 2 ? onShotLine(ballDist - 2) : [clampC(bp[0] - 2 * dir), id % 2 ? 2 : 5];
          a = mv(p, stepToward(p, tgt, id, k));
        }
      }
      plan[id][k] = a; apply(id, a);
    }
  }
  return plan;
}

/* Pings an AI sends its teammate: where its first pass goes, and where a runner expects to shoot from. */
export function aiPings(plan, state, steps) {
  const out = [], pos = Object.fromEntries(Object.keys(plan).map((id) => [id, [...state.pos[id]]]));
  for (let k = 0; k < steps && out.length < 2; k++) for (const [id, arr] of Object.entries(plan)) {
    const a = arr[k];
    if (a?.t === "pass" && !out.some((x) => x.c === a.to[0] && x.r === a.to[1])) out.push({ c: a.to[0], r: a.to[1], step: k + 1 });
    if (a?.t === "shoot" && state.ball.carrier !== Number(id) && out.length < 2) out.push({ c: pos[id][0], r: pos[id][1], step: k + 1 });
    if (a && (a.t === "move" || a.t === "tackle")) { const t = [pos[id][0] + a.d[0], pos[id][1] + a.d[1]]; if (inB(t)) pos[id] = t; }
  }
  return out.slice(0, 2);
}

/* ─────────── Flat Monte Carlo + successive halving + regret matching ───────────
   mcCore is the algorithm; it never evaluates payoffs itself. Each halving round it yields a work request
   {rows, from, to} and receives back {values: {row: number[to−from]}, complete}. Two drivers fill the requests:
   mcPlan (same thread, time-sliced; Node + browser fallback) and mcPlanPool (Web Workers). Both evaluate the same
   payoff function on the same candidates and samples, so they return the same plan; only speed differs. */
const styleFade = (stage, goalBase) => [1, 0.5, 0.25][rules(stage, goalBase).tier - 1] ?? 0.25;   // style matters less as a point drags on
export function mcPayoffContext({ state, ctrl, stage, steps, goalBase, evalP, myKey, lS, matePlan }) {
  const team = teamOf(unitsOf(ctrl)[0]), mate = MATE[ctrl], ball = evalP.ball || { win: 0.15, loose: 0.03 };
  const had = !!state.ball.carrier && teamOf(state.ball.carrier) === team;
  return (pl, s) => {
    const r = resolveStage(state, { [ctrl]: pl, [mate]: matePlan, ...s }, stage, steps, goalBase);
    let v = r.goal ? (r.goal.team === team ? 1 : -1) : evaluate(r.final, team, stage + 1, goalBase, evalP); // next stage's rules apply
    // v9: winning the ball is worth something, and a ball left loose costs both sides a little — so nobody waits it out
    if (!r.goal) { const c = r.final.ball.carrier; if (!had && c && teamOf(c) === team) v += ball.win; }
    for (const f of r.frames) if (!f.end.ball.carrier) v -= ball.loose;
    return lS ? v + lS * styleBonus(myKey, r.frames, team) : v;
  };
}
export function* mcCore(state, ctrl, stage, ctx) {
  const P = ctx.params, mc = { ...P.mc, ...(ctx.mc || {}) }, rand = rng(ctx.seed), team = teamOf(unitsOf(ctrl)[0]);
  const steps = ctx.steps ?? STEPS, goalBase = ctx.goalBase ?? 2;
  const me = ctx.styles[ctrl], mate = MATE[ctrl], opps = CTRLS.filter((c) => teamOf(unitsOf(c)[0]) !== team);
  const genCtx = { goalBase, steps };
  // Teammate: one predicted plan (Step 1 fixed if visible), not adversarial.
  const mateTheta = ctx.styles[mate]?.theta || P.styles.balanced;
  const mateFixed = ctx.mate?.step1 ? Object.fromEntries(Object.entries(ctx.mate.step1).map(([id, a]) => [id, [a]])) : {};
  const matePlan = genPlan(state, mate, stage, mateTheta, rng(hashSeed(ctx.seed, 11)), { ...genCtx, fixed: mateFixed, greedy: true });
  // Candidates: one greedy plan + stochastic plans, all from the AI's own style (mc.diversity > 0 borrows from others).
  const cands = [], keys = new Set();
  const addCand = (pl) => { const kk = JSON.stringify(pl); if (!keys.has(kk)) { keys.add(kk); cands.push(pl); } };
  const myCtx = { ...genCtx, mate: ctx.mate, fixed: ctx.fixed };
  addCand(genPlan(state, ctrl, stage, me.theta, rand, { ...myCtx, greedy: true }));
  for (let tries = 0; cands.length < mc.N && tries < mc.N * 3; tries++) {
    const th = mc.diversity > 0 && rand() < mc.diversity ? P.styles[STYLE_KEYS[Math.floor(rand() * STYLE_KEYS.length)]] : me.theta;
    addCand(genPlan(state, ctrl, stage, th, rand, myCtx));
  }
  // Opponent samples (joint plans of both opponents), drawn lazily; opponent styles uniform.
  const samples = [];
  /* v8.2 cameras: opponent footballers whose Step 1 this team has seen keep that Step 1 in every sampled plan. */
  const camFixed = {};
  for (const [id, a] of Object.entries(ctx.revealed || {})) { const o = UNITS[Number(id) - 1].ctrl; (camFixed[o] ||= {})[id] = [a]; }
  const drawSample = () => {
    const s = {};
    for (const o of opps) { const key = randomStyle(rand); s[o] = genPlan(state, o, stage, jitterTheta(P.styles[key], rand, P.styleSigmaFrac), rand, camFixed[o] ? { ...genCtx, fixed: camFixed[o] } : genCtx); }
    samples.push(s);
  };
  const pctx = { state, ctrl, stage, steps, goalBase, evalP: P.eval, myKey: me.key, lS: (me.theta.lS ?? 0) * styleFade(stage, goalBase), matePlan, cands };
  const payoff = mcPayoffContext(pctx);
  let total = 0; // exact simulation count of the halving schedule (progress bar)
  for (let n = cands.length, a = 0, b = Math.min(mc.M, mc.M0); ; ) { total += n * (b - a); a = b; if (n <= mc.minSurvivors && a >= mc.M) break; if (n > mc.minSurvivors) n = Math.max(mc.minSurvivors, Math.ceil(n / 2)); b = Math.min(mc.M, a * 2); if (b === a) break; }
  // Successive halving with common random numbers (every survivor sees the same samples).
  let surv = cands.map((_, i) => i), m = 0, target = Math.min(mc.M, mc.M0), sims = 0, timedOut = false;
  const sums = new Float64Array(cands.length), U = cands.map(() => []);
  while (true) {
    while (samples.length < target) drawSample();
    const res = yield { work: { rows: surv, from: m, to: target }, samples, payoff, pctx, total };
    const done = surv.filter((i) => res.values[i] && res.values[i].length === target - m);
    for (const i of done) { const row = res.values[i]; for (let j = m; j < target; j++) { U[i][j] = row[j - m]; sums[i] += row[j - m]; } sims += target - m; }
    if (!res.complete) {   // out of time: keep the rows finished this round, else the previous round as it was
      timedOut = true;
      if (done.length) { surv = done; m = target; }
      break;
    }
    m = target;
    if (surv.length <= mc.minSurvivors && m >= mc.M) break;
    if (surv.length > mc.minSurvivors) surv = [...surv].sort((a, b) => sums[b] - sums[a] || a - b).slice(0, Math.max(mc.minSurvivors, Math.ceil(surv.length / 2)));
    target = Math.min(mc.M, m * 2);
    if (target === m) break;
  }
  if (m === 0) return { plan: cands[0], info: { candidates: cands.length, samples: 0, survivors: 1, sims, timedOut, mean: 0, mix: [1] } };
  // Regret matching (RM+) on the zero-sum matrix survivors × samples.
  const rows = surv, cols = m, Rr = new Float64Array(rows.length), Rc = new Float64Array(cols), xbar = new Float64Array(rows.length);
  const norm = (Rg) => { const pos = Array.from(Rg, (v) => Math.max(0, v)), t = pos.reduce((a, b) => a + b, 0); return t > 0 ? pos.map((v) => v / t) : pos.map(() => 1 / pos.length); };
  for (let t = 0; t < mc.rmIters; t++) {
    const x = norm(Rr), y = norm(Rc);
    const ur = rows.map((i) => { let z = 0; for (let j = 0; j < cols; j++) z += U[i][j] * y[j]; return z; });
    const v = ur.reduce((z, u, a) => z + u * x[a], 0);
    for (let a = 0; a < rows.length; a++) { Rr[a] = Math.max(0, Rr[a] + ur[a] - v); xbar[a] += x[a]; }
    for (let j = 0; j < cols; j++) { let z = 0; for (let a = 0; a < rows.length; a++) z += U[rows[a]][j] * x[a]; Rc[j] = Math.max(0, Rc[j] + (v - z)); }
  }
  const xs = Array.from(xbar), xsum = xs.reduce((a, b) => a + b, 0);
  let pickIdx = 0, r0 = rand() * xsum; for (let a = 0; a < xs.length; a++) { r0 -= xs[a]; if (r0 <= 0) { pickIdx = a; break; } }
  return {
    plan: cands[rows[pickIdx]],
    info: { candidates: cands.length, samples: cols, survivors: rows.length, sims, timedOut, mean: sums[rows[pickIdx]] / cols, mix: xs.map((v) => v / xsum) },
  };
}
/* Same-thread driver (generator): yields {progress, sims} after every candidate row; returns {plan, info}. */
export function* mcPlan(state, ctrl, stage, ctx) {
  const now = ctx.now || (() => 0), deadline = ctx.deadline ?? Infinity, core = mcCore(state, ctrl, stage, ctx);
  let r = core.next(), sims = 0;
  while (!r.done) {
    const { work: { rows, from, to }, samples, payoff, total } = r.value, values = {};
    let complete = true;
    for (const i of rows) {
      const row = new Array(to - from); for (let j = from; j < to; j++) row[j - from] = payoff(r.value.pctx.cands[i], samples[j]);
      values[i] = row; sims += to - from;
      yield { progress: Math.min(0.99, sims / total), sims };
      if (now() > deadline) { complete = false; break; }
    }
    r = core.next({ values, complete });
  }
  return r.value;
}
/* Worker-pool driver. pool: { init(pctx) → Promise, rows(rowIds, samples, opts) → Promise<{values, complete}> }.
   opts: { now, deadline, alive(), onRows(n) } — the pool stops dispatching when the deadline passes or alive() is false. */
export async function mcPlanPool(state, ctrl, stage, ctx, pool, hooks = {}) {
  const now = ctx.now || (() => 0), deadline = ctx.deadline ?? Infinity, core = mcCore(state, ctrl, stage, ctx);
  let r = core.next(), sims = 0, inited = false;
  while (!r.done) {
    const { work: { rows, from, to }, samples, pctx, total } = r.value;
    if (!inited) { await pool.init(pctx); inited = true; }
    const res = await pool.rows(rows, samples.slice(from, to), {
      now, deadline, alive: hooks.alive || (() => true), waitIfPaused: hooks.waitIfPaused,
      onRows: (n) => { sims += n * (to - from); hooks.progress?.(Math.min(0.99, sims / total)); },
    });
    if (hooks.alive && !hooks.alive()) return null;
    r = core.next(res);
  }
  return r.value;
}
export function runSync(gen) { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }
/* Browser driver: runs the generator in ~12 ms slices so the page stays responsive. */
export function runAsync(gen, onProgress) {
  return new Promise((resolve) => {
    const slice = () => {
      const t0 = performance.now();
      let r = gen.next();
      while (!r.done && performance.now() - t0 < 12) r = gen.next();
      if (r.done) resolve(r.value); else { onProgress?.(r.value); setTimeout(slice, 0); }
    };
    setTimeout(slice, 0);
  });
}

/* ─────────── Kickoff placement for AI (style formation + jitter) ─────────── */
export function aiPlacement(ctrl, kickTeam, theta, rand) {
  const team = teamOf(unitsOf(ctrl)[0]), out = {}, used = [];
  const toPitch = ([a, r]) => (team === "A" ? [a, r] : [COLS - 1 - a, ROWS - 1 - r]);
  const isTaker = ctrl === TAKER_CTRL[kickTeam];
  for (const id of unitsOf(ctrl)) {
    const role = ROLE[id];
    let want;
    if (isTaker && id === unitsOf(ctrl)[0]) { out[id] = [...CENTRE_SPOT[kickTeam]]; used.push(out[id]); continue; }
    if (role === "gk") want = [Math.round(theta.g * 0.5), 3 + (rand() < 0.5 ? 0 : 1)];
    else if (role === "def") want = [clamp(Math.round(theta.h * 0.6) + 1, 1, HALF_COL - 2), id % 2 ? 3 : 4];
    else want = [clamp(Math.round(2 + 3 * theta.f), 1, HALF_COL - 1), clamp(Math.round((ROWS - 1) / 2 + (id % 2 ? -1 : 1) * (0.5 + 3 * theta.w)), 0, ROWS - 1)];
    want = [want[0] + (rand() < 0.3 ? -1 : 0), clamp(want[1] + (rand() < 0.3 ? (rand() < 0.5 ? -1 : 1) : 0), 0, ROWS - 1)];
    let t = toPitch(want);
    if (!legalPlacement(team, kickTeam, t) || used.some((u) => eq(u, t))) {
      t = placementTiles(team, kickTeam).filter((x) => !used.some((u) => eq(u, x))).sort((a, b) => cheb(a, toPitch(want)) - cheb(b, toPitch(want)))[0];
    }
    out[id] = t; used.push(t);
  }
  return out;
}

/* ─────────── Headless match runner (training kit + tests) ─────────── */
/* opts: { seed, params, styles: {A1: key|'random', ...} (fixed for the match; 'random' = uniform pick), planner: 'gen'|'mc', mc, sync,
          steps, goalBase, target, placement, maxStages,
          teams: { A: { params, planner, mc, sync }, B: {...} }   (per-team overrides: league / checkpoint tests)
          hook: { stage(start, result, stage, point), point(point, winnerTeam|null) } }
   Seeds per point/stage/controller match the browser game: an all-AI game with the same seed, settings and planner size
   replays this, provided no in-game AI turn hits its think-time deadline. */
export function simulateMatch(opts) {
  const P = opts.params || DEFAULT_AI_PARAMS, steps = opts.steps ?? STEPS, goalBase = opts.goalBase ?? 2, target = opts.target ?? 1;
  const seed = opts.seed >>> 0, maxStages = opts.maxStages ?? 60, forced = opts.styles || {};
  const team = (t) => { const o = opts.teams?.[t] || {}; return { params: o.params || P, planner: o.planner || opts.planner || "gen", mc: o.mc || opts.mc, sync: o.sync ?? opts.sync ?? false }; };
  const T = { A: team("A"), B: team("B") }, slots = { A1: "ai", A2: "ai", B1: "ai", B2: "ai" };
  const stats = { A: newStats(), B: newStats() }, score = { A: 0, B: 0 }, log = [];
  let point = 0, kick = "A";
  const keys = pickMatchStyles(seed, { slots, forced, sync: { A: T.A.sync, B: T.B.sync } });
  const styles = Object.fromEntries(CTRLS.map((c) => [c, styleState(T[c[0]].params, keys[c], rng(hashSeed(seed, c, keys[c], "theta")))]));
  while (score.A < target && score.B < target) {
    let s;
    if (opts.placement !== false) {
      const pl = {}; for (const c of CTRLS) pl[c] = aiPlacement(c, kick, styles[c].theta, rng(hashSeed(seed, point, c, "place")));
      s = resolvePlacementsLocal(pl, kick);
    } else s = kickoffState(kick);
    let goal = null, stage = 1;
    for (; stage <= maxStages && !goal; stage++) {
      const plans = {}, pings = {};
      for (const c of planOrder(stage)) {
        const mate = MATE[c], mateInfo = plans[mate] ? { step1: Object.fromEntries(Object.entries(plans[mate]).map(([id, arr]) => [id, arr[0]])), pings: pings[mate] || [] } : null;
        const sd = hashSeed(seed, point, stage, c, "plan"), tc = T[c[0]];
        if (tc.planner === "mc") plans[c] = runSync(mcPlan(s, c, stage, { params: tc.params, styles, seed: sd, steps, goalBase, mate: mateInfo, mc: tc.mc })).plan;
        else plans[c] = genPlan(s, c, stage, styles[c].theta, rng(sd), { goalBase, steps, mate: mateInfo });
        pings[c] = aiPings(plans[c], s, steps);
      }
      const r = resolveStage(s, plans, stage, steps, goalBase);
      accumulate(stats, s, r.frames);
      opts.hook?.stage?.(s, r, stage, point);
      s = r.final; goal = r.goal;
    }
    opts.hook?.point?.(point, goal ? goal.team : null);
    if (!goal) { log.push({ point, kick, winner: null, stages: stage - 1 }); break; }
    score[goal.team]++; log.push({ point, kick, winner: goal.team, stages: stage - 1 });
    kick = goal.team === "A" ? "B" : "A"; point++;
  }
  return { score, winner: score.A >= target ? "A" : score.B >= target ? "B" : null, stats, log, styles: keys };
}
const resolvePlacementsLocal = (pl, kick) => resolvePlacements(pl, kick).state;
const kickoffState = (kick) => kickoff(kick);

/* Per-team statistics: style signatures (calibration) + behaviour metrics (league). */
export function newStats() { return { passes: 0, passOK: 0, passLen: 0, steps: 0, possSteps: 0, won: 0, wonOpp: 0, defLine: 0, defN: 0, width: 0, widthN: 0, shots: 0, shotDist: 0, goals: 0, dived: 0, turnovers: 0, runCur: 0, runSum: 0, runN: 0 }; }
export function addStats(a, b) { const o = { ...a }; for (const k of Object.keys(b)) if (k !== "runCur") o[k] = (o[k] || 0) + b[k]; return o; }
const closeRun = (st) => { if (st.runCur > 0) { st.runSum += st.runCur; st.runN++; } st.runCur = 0; };
function accumulate(stats, start, frames) {
  let prev = start;
  for (const f of frames) {
    const c = f.end.ball.carrier, c0 = prev.ball.carrier;
    if (c0 && !(c && teamOf(c) === teamOf(c0))) { if (!f.goal) stats[teamOf(c0)].turnovers++; closeRun(stats[teamOf(c0)]); }
    for (const tm of ["A", "B"]) {
      const st = stats[tm]; st.steps++;
      if (c && teamOf(c) === tm) { st.possSteps++; st.width += Math.abs(f.end.ball.at[1] - (ROWS - 1) / 2) / ((ROWS - 1) / 2); st.widthN++; }
      else if (c) { const own = attackCol(tm === "A" ? "B" : "A"); for (const u of UNITS) if (u.team === tm && ROLE[u.id] !== "gk") { st.defLine += Math.abs(f.end.pos[u.id][0] - own); st.defN++; } }
    }
    for (const e of f.events) {
      if (e.kind === "pass" && e.id) { const st = stats[teamOf(e.id)]; st.passes++; st.passLen += cheb(e.from, e.target); if (e.type === "connect") { st.passOK++; st.runCur++; } }
      if (e.kind === "shoot" && e.id) { const st = stats[teamOf(e.id)]; st.shots++; st.shotDist += cheb(e.from, e.target); if (e.type === "goal") st.goals++; if (e.type === "dive") st.dived++; }
      const winner = e.type === "tackle" ? e.id : (e.type === "intercept" || e.type === "save" || e.type === "dive") ? e.by : null;
      if (winner) { const tm = teamOf(winner), st = stats[tm]; st.won++; if (!inOwnHalf(tm, e.at[0])) st.wonOpp++; }
    }
    prev = f.end;
  }
}
export function signatures(st) {
  return {
    passLen: st.passes ? st.passLen / st.passes : 0,
    possession: st.steps ? st.possSteps / st.steps : 0,
    wonOppHalf: st.won ? st.wonOpp / st.won : 0,
    defLine: st.defN ? st.defLine / st.defN : 0,
    width: st.widthN ? st.width / st.widthN : 0,
    shotDist: st.shots ? st.shotDist / st.shots : 0,
    passRate: st.possSteps ? (10 * st.passOK) / st.possSteps : 0,          // completed passes per 10 steps in possession
    passRun: st.runN ? st.runSum / st.runN : 0,                           // mean consecutive completed passes per possession (spells with ≥ 1)
  };
}
export function behaviour(st) {
  const per10 = (x) => (st.steps ? (10 * x) / st.steps : 0);
  return {
    ...signatures(st),
    passCompletion: st.passes ? st.passOK / st.passes : 0,
    turnoversPer10Steps: per10(st.turnovers),
    shotsPer10Steps: per10(st.shots),
    conversion: st.shots ? st.goals / st.shots : 0,
    diveSavedShare: st.shots ? st.dived / st.shots : 0,
  };
}

/* AI worker (bundled engine + AI), started from a Blob URL by createAIPool */
const WORKER_SRC = "(()=>{var N=[{id:1,team:\"A\",ctrl:\"A1\"},{id:2,team:\"A\",ctrl:\"A1\"},{id:3,team:\"A\",ctrl:\"A2\"},{id:4,team:\"A\",ctrl:\"A2\"},{id:5,team:\"B\",ctrl:\"B1\"},{id:6,team:\"B\",ctrl:\"B1\"},{id:7,team:\"B\",ctrl:\"B2\"},{id:8,team:\"B\",ctrl:\"B2\"}],V=e=>N.filter(n=>n.ctrl===e).map(n=>n.id),R=e=>N[e-1].team,I=e=>e===\"A\"?11:0,X=e=>e===\"A\"?1:-1;function G(e,n=2){let c=e>=5?3:e>=3?2:1,i=Math.min(8,n),p=8/2-i/2;return{goalRows:Array.from({length:i},(t,a)=>p+a),width:i,magnet:c>=2,shotRange:c===3?6:5,unblockable:c===3,dive:!0,label:`${i}-TILE`,tier:c}}var W=4,F=12/2,C=(e,n)=>e===\"A\"?n<F:n>=F,T=(e,n)=>Math.max(Math.abs(e[0]-n[0]),Math.abs(e[1]-n[1])),O=(e,n)=>e[0]===n[0]&&e[1]===n[1],q=e=>e[0]>=0&&e[0]<12&&e[1]>=0&&e[1]<8,rt=e=>`${e[0]},${e[1]}`;function z(e,n){let c=[],[i,p]=e,[f,t]=n,a=Math.abs(f-i),l=-Math.abs(t-p),h=i<f?1:-1,g=p<t?1:-1,u=a+l;for(;!(i===f&&p===t);){let B=2*u;B>=l&&(u+=l,i+=h),B<=a&&(u+=a,p+=g),c.push([i,p])}return c}var K=e=>({pos:Object.fromEntries(Object.entries(e.pos).map(([n,c])=>[n,[...c]])),ball:{carrier:e.ball.carrier,at:[...e.ball.at]}}),$={t:\"hold\"},at=(e,n,c)=>{let i=N[n-1].ctrl;return e[i]?.[n]?.[c]||$};function lt(e,n,c,i,p=2){let f=G(i,p),t=K(e),a=[],l=N.map(o=>o.id),h=e.ball.safe??null,g=Object.fromEntries(l.map(o=>[o,at(n,o,c)])),u=Object.fromEntries(l.map(o=>[o,[...t.pos[o]]])),B=t.ball.carrier,w={};for(let o of l){let s=g[o];if(s.t===\"move\"||s.t===\"tackle\"){let r=[u[o][0]+s.d[0],u[o][1]+s.d[1]];w[o]=q(r)?r:u[o]}else w[o]=u[o]}let E=[],x=(o,s)=>R(o)!==R(s),v=!0,L=0;for(;v&&L++<50;){v=!1;let o={};for(let s of l)(o[rt(w[s])]||=[]).push(s);for(let s of Object.values(o)){if(s.length<2)continue;let r=s.filter(m=>O(w[m],u[m])),d=s.filter(m=>!O(w[m],u[m]));if(!B&&!r.length&&O(w[s[0]],e.ball.at)){let m=C(\"A\",e.ball.at[0])?\"A\":\"B\",M=d.filter(S=>R(S)===m),A=M.length?M:d,j=A.filter(S=>g[S].t===\"tackle\"),b=Math.min(...j.length?j:A);for(let S of d)S!==b&&(w[S]=u[S],v=!0);a.some(S=>S.type===\"first\")||a.push({type:\"first\",id:b,at:[...e.ball.at],text:\"FIRST TO IT!\"});continue}if(r.length)for(let m of d)g[m].t===\"tackle\"&&r.some(M=>x(m,M))&&E.push([m,r.find(M=>x(m,M))]),w[m]=u[m],v=!0;else{let m=d.filter(A=>g[A].t===\"tackle\"),M=m.length===1?m[0]:null;for(let A of d)A!==M&&(M&&x(M,A)&&E.push([M,A]),w[A]=u[A],v=!0)}}for(let s of l)for(let r of l)s<r&&!O(w[s],u[s])&&!O(w[r],u[r])&&O(w[s],u[r])&&O(w[r],u[s])&&(g[s].t===\"tackle\"&&x(s,r)&&E.push([s,r]),g[r].t===\"tackle\"&&x(r,s)&&E.push([r,s]),w[s]=u[s],w[r]=u[r],v=!0)}for(let o of l)t.pos[o]=w[o];t.ball.carrier&&(t.ball.at=[...t.pos[t.ball.carrier]]);for(let o of l)O(w[o],u[o])||a.push({type:o===t.ball.carrier?\"dribble\":g[o].t===\"tackle\"?\"lunge\":\"move\",id:o,from:u[o],to:w[o]});if(t.ball.carrier){let o=t.ball.carrier,s=l.filter(r=>g[r].t===\"tackle\"&&x(r,o)).filter(r=>{let d=[u[r][0]+g[r].d[0],u[r][1]+g[r].d[1]];return O(d,t.pos[o])||O(d,u[o])&&O(u[o],t.pos[o])||E.some(([m,M])=>m===r&&M===o)});if(s.length&&o===h)a.push({type:\"shielded\",id:o,tackler:s[0],at:[...t.pos[o]],text:\"SAVE PROTECTED!\"});else if(s.length){let r=s[0],d=g[o];(d.t===\"pass\"||d.t===\"shoot\")&&C(R(o),t.pos[o][0])?a.push({type:\"beat\",id:o,by:r,at:[...t.pos[o]],text:d.t===\"pass\"?\"PASSED FIRST!\":\"SHOT FIRST!\"}):(t.ball.carrier=r,t.ball.at=[...t.pos[r]],a.push({type:\"tackle\",id:r,victim:o,at:[...t.pos[r]],text:\"TACKLE!\"}))}}let y=K(t),k=null;for(let o of l){let s=g[o];if(s.t!==\"pass\"&&s.t!==\"shoot\")continue;if(t.ball.carrier!==o){a.some(b=>b.type===\"tackle\"&&b.victim===o)||a.push({type:\"noball\",id:o,at:[...t.pos[o]],text:\"NO BALL!\"});continue}if(s.t===\"shoot\"&&C(R(o),t.pos[o][0])){a.push({type:\"ownhalf\",id:o,at:[...t.pos[o]],text:\"OWN HALF!\"});continue}let r=t.pos[o],d=z(r,s.to),m=null,M=null;for(let b=0;b<d.length;b++){let S=l.find(_=>O(t.pos[_],d[b]));if(S&&x(S,o)){let _=b===d.length-1;if(s.t===\"shoot\"&&f.unblockable&&!_)continue;m=S,M=d[b];break}}if(!m&&s.t===\"shoot\"&&f.dive&&T(r,s.to)>=W){let b=l.find(S=>x(S,o)&&T(t.pos[S],s.to)===1);if(b){t.ball.carrier=b,t.ball.at=[...t.pos[b]],t.ball.safe=b,a.push({type:\"dive\",kind:\"shoot\",target:[...s.to],id:o,by:b,from:[...r],to:[...s.to],at:[...t.pos[b]],text:\"DIVING SAVE!\"});continue}}if(m){t.ball.carrier=m,t.ball.at=[...M],s.t===\"shoot\"&&(t.ball.safe=m),a.push({type:s.t===\"shoot\"?\"save\":\"intercept\",kind:s.t,target:[...s.to],id:o,by:m,from:[...r],to:[...M],at:[...M],text:s.t===\"shoot\"?\"SAVED!\":\"INTERCEPTED!\"});continue}if(s.t===\"shoot\"){let b=R(o);if(s.to[0]===I(b)&&f.goalRows.includes(s.to[1])){k={team:b,scorer:o,step:c,at:[...s.to]},t.ball.carrier=null,t.ball.at=[s.to[0]+(b===\"A\"?.6:-.6),s.to[1]],a.push({type:\"goal\",kind:\"shoot\",target:[...s.to],id:o,from:[...r],to:[...s.to],at:[...s.to],text:\"GOAL!\"});break}t.ball.carrier=null,t.ball.at=[...s.to],a.push({type:\"wide\",kind:\"shoot\",target:[...s.to],id:o,from:[...r],to:[...s.to],at:[...s.to],text:\"WIDE!\"});continue}let A=l.find(b=>b!==o&&!x(b,o)&&O(t.pos[b],s.to)),j=!1;if(!A&&f.magnet){let b=l.filter(S=>S!==o&&!x(S,o)&&Math.abs(t.pos[S][0]-s.to[0])+Math.abs(t.pos[S][1]-s.to[1])===1);b.length&&(A=b[0],j=!0)}A?(t.ball.carrier=A,t.ball.at=[...t.pos[A]],a.push({type:\"connect\",kind:\"pass\",target:[...s.to],id:o,to:[...t.pos[A]],from:[...r],recv:A,magnet:j,at:[...t.pos[A]],text:j?\"CONNECTED! (magnet)\":\"CONNECTED!\"})):(t.ball.carrier=null,t.ball.at=[...s.to],a.push({type:\"nowhere\",kind:\"pass\",target:[...s.to],id:o,from:[...r],to:[...s.to],at:[...s.to],text:\"PASS TO NOWHERE!\"}))}if(!k&&!t.ball.carrier){let o=l.find(s=>O(t.pos[s],t.ball.at));o&&(t.ball.carrier=o,a.push({type:\"pickup\",id:o,at:[...t.ball.at],text:\"PICKED UP\"}))}return{mid:y,end:t,events:a,goal:k,actions:g,carrier0:B}}function U(e,n,c,i=5,p=2){let f=[],t=e,a=null;for(let l=0;l<i;l++){let h=lt(t,n,l,c,p);if(f.push(h),t=h.end,h.goal){a=h.goal;break}}return{frames:f,final:t,goal:a}}var J=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];function Y(e,n,c,i,p=2){let f=G(i,p),t=[];if(e===\"shoot\"&&C(c,n[0]))return t;if(e===\"move\"||e===\"tackle\")for(let a of J){let l=[n[0]+a[0],n[1]+a[1]];q(l)&&t.push(l)}if(e===\"pass\")for(let a=0;a<12;a++)for(let l=0;l<8;l++){let h=[a,l],g=T(n,h);g>=1&&g<=4&&t.push(h)}if(e===\"shoot\"){let a=I(c);for(let l of f.goalRows){let h=[a,l];T(n,h)<=f.shotRange&&t.push(h)}}return t}var Q={1:\"fwd\",2:\"fwd\",3:\"def\",4:\"gk\",5:\"fwd\",6:\"fwd\",7:\"def\",8:\"gk\"};var ct={A:[F-1,3],B:[F,4]};var it={A1:\"A2\",A2:\"A1\",B1:\"B2\",B2:\"B1\"};var ft=(e,n,c)=>Math.max(n,Math.min(c,e));function Z(e,n){let c=new Float64Array(96).fill(1);for(let i of e){let p=[];for(let t=-n;t<=n;t++)for(let a=-n;a<=n;a++){let l=i[0]+t,h=i[1]+a;l>=0&&l<12&&h>=0&&h<8&&p.push(l*8+h)}let f=1/p.length;for(let t of p)c[t]*=1-f}for(let i=0;i<c.length;i++)c[i]=1-c[i];return c}var pt=(e,n)=>e[n[0]*8+n[1]],ut=(e,n)=>n.reduce((c,i)=>c*(1-pt(e,i)),1);var ht=[.6,.3,.08],dt=[1,1,.45,.15];function mt(e,n,c,i,p){let f=z(e,n),t=f.slice(0,-1),a=i.unblockable?1:ut(c,t),l=1,h=1;for(let g of p){let u=T(g,n);l*=1-(ht[u]??0),h*=1-(dt[u]??0)}return a*l*(T(e,n)>=W?h:1)}var et=(e,n)=>e===\"A\"?[n[0],n[1]]:[11-n[0],7-n[1]];function gt(e,n){return .04+.6*Math.exp(-(11-e)/2.5)*(1-.12*Math.abs(n-7/2))}function tt(e,n,c){let[i,p]=et(n,c);return e.xT?e.xT[i][p]:gt(i,p)}function bt(e,n,c,i){let p=G(c,i),f=n===\"A\"?\"B\":\"A\",t=N.filter(y=>y.team===n).map(y=>y.id),a=N.filter(y=>y.team===f).map(y=>y.id),l=e.ball.carrier,h=l&&R(l)===n,g=l&&!h,u=Z(a.map(y=>e.pos[y]),1),B=Z(t.map(y=>e.pos[y]),1),w=(y,k,o)=>{let s=e.pos[y];if(C(o,s[0]))return 0;let r=(o===n?a:t).map(m=>e.pos[m]),d=0;for(let m of Y(\"shoot\",s,o,c,i))d=Math.max(d,mt(s,m,k,p,r));return d},E=(y,k,o)=>{let s=e.pos[y];return k.filter(d=>T(e.pos[d],s)<=1).length*(C(o,s[0])?.5:1)},x=(y,k)=>{let o=I(y===\"A\"?\"B\":\"A\"),s=p.goalRows;return s.filter(r=>k.some(d=>T(e.pos[d],[o,r])<=1)).length/s.length},v=(h?w(l,u,n):0)-(g?w(l,B,f):0),L=0;if(!l){let y=Math.min(...t.map(o=>T(e.pos[o],e.ball.at))),k=Math.min(...a.map(o=>T(e.pos[o],e.ball.at)));L=ft((k-y)/3,-1,1)}return{poss:h?1:g?-1:0,own:h,oppHas:g,ballFrame:et(n,e.ball.at),xG:v,pressure:(g?E(l,t,f):0)-(h?E(l,a,n):0),loose:L,cover:x(n,t)-x(f,a),boostXG:p.unblockable?v:0}}function wt(e,n,c,i,p){let f=bt(e,n,c,i),t=p.weights,a=(f.own?tt(p,n,e.ball.at):0)-(f.oppHas?tt(p,n===\"A\"?\"B\":\"A\",e.ball.at):0),l=t.poss*f.poss+t.xT*a+t.xG*f.xG+t.pressure*f.pressure+t.loose*f.loose+t.cover*f.cover+t.boostXG*f.boostXG;return Math.tanh(l/2)}var xt=new Set([\"intercept\",\"save\",\"dive\"]);function yt(e,n,c){if(e===\"balanced\"||!n.length)return 0;let i=X(c),p=I(c===\"A\"?\"B\":\"A\"),f=7/2,t=N.filter(k=>k.team===c&&Q[k.id]!==\"gk\").map(k=>k.id),a=0,l=0,h=0,g=0,u=0,B=0,w=0,E=0,x=0,v=0,L=0,y=0;for(let k of n){let o=k.end.ball.carrier,s=!!o&&R(o)===c;if(o&&!s){a++;let r=t.map(d=>Math.abs(k.end.pos[d][0]-p)/11);l+=r.reduce((d,m)=>d+m,0)/r.length,h+=1-(Math.max(...r)-Math.min(...r)),t.some(d=>T(k.end.pos[d],k.end.ball.at)<=1)&&g++}s&&(B++,w+=Math.abs(k.end.ball.at[1]-f)/f);for(let r of k.events){if(r.kind===\"pass\"&&r.id&&R(r.id)===c){let m=T(r.from,r.target),M=(r.target[0]-r.from[0])*i;M>0&&(E+=M/4),m>=3&&y++,r.type===\"connect\"?(x++,v++,v>L&&(L=v)):v=0}let d=r.type===\"tackle\"?r.id:xt.has(r.type)?r.by:null;d&&R(d)===c&&!C(c,r.at[0])&&u++}s||(v=0)}switch(e){case\"press\":return a?.35*(l/a)+.35*(g/a)+.3*Math.min(1,u):.3*Math.min(1,u);case\"block\":return a?.6*(1-l/a)+.4*(h/a):0;case\"long\":return Math.min(1,E/2);case\"tiki\":return .5*Math.min(1,x/3)+.5*Math.min(1,L/3)-.2*Math.min(1,y);case\"wing\":return B?w/B:0;default:return 0}}function ot({state:e,ctrl:n,stage:c,steps:i,goalBase:p,evalP:f,myKey:t,lS:a,matePlan:l}){let h=R(V(n)[0]),g=it[n],u=f.ball||{win:.15,loose:.03},B=!!e.ball.carrier&&R(e.ball.carrier)===h;return(w,E)=>{let x=U(e,{[n]:w,[g]:l,...E},c,i,p),v=x.goal?x.goal.team===h?1:-1:wt(x.final,h,c+1,p,f);if(!x.goal){let L=x.final.ball.carrier;!B&&L&&R(L)===h&&(v+=u.win)}for(let L of x.frames)L.end.ball.carrier||(v-=u.loose);return a?v+a*yt(t,x.frames,h):v}}var nt=null,st=null,H=[];self.onmessage=e=>{let n=e.data;if(n.type===\"ping\")self.postMessage({type:\"pong\",req:n.req});else if(n.type===\"init\")nt=n.pctx.cands,st=ot(n.pctx),self.postMessage({type:\"ok\",req:n.req});else if(n.type===\"samples\")H=n.samples,self.postMessage({type:\"ok\",req:n.req});else if(n.type===\"rows\"){let c={};for(let i of n.rows){let p=new Array(H.length);for(let f=0;f<H.length;f++)p[f]=st(nt[i],H[f]);c[i]=p}self.postMessage({type:\"rows\",req:n.req,values:c})}};})();\n";

/* ════════ UI ════════ */

/* ─────────────────────────── Look, names & timing ─────────────────────────── */
const BUILD_LABEL = "v9";
const TILE = 100, STEP_MS = 700, HALF = STEP_MS / 2, MAX_PINGS = 2, MIN_THINK_MS = 450;
const COL = { A: "#38BDF8", B: "#FB923C", rose: "#F43F5E", emerald: "#10B981", gold: "#FACC15" };
const TEAM = { A: "BLUE", B: "ORANGE" };
const NAME = { A1: "BLUE 1", A2: "BLUE 2", B1: "ORANGE 1", B2: "ORANGE 2" };
const ROLE_NAME = { fwd: "forward", def: "defender", gk: "keeper" };
const THINK = { 0.5: { N: 120, M: 50 }, 2: { N: 300, M: 150 }, 5: { N: 400, M: 200 } };   // planner size per think-time budget
const AUTO_MS = { reveal: 900, ready: 250, post: 700, goal: 2200 };                       // AI-vs-AI pauses between phases (÷ speed)
const cx = (c) => c * TILE + TILE / 2, cy = (r) => r * TILE + TILE / 2;
const ARROW = { "-1,-1": "↖", "0,-1": "↑", "1,-1": "↗", "-1,0": "←", "1,0": "→", "-1,1": "↙", "0,1": "↓", "1,1": "↘" };
const iconOf = (a) => !a ? "·" : a.t === "move" ? ARROW[a.d.join(",")] : a.t === "tackle" ? `✕${ARROW[a.d.join(",")]}` : a.t === "pass" ? "⚽" : a.t === "shoot" ? "◎" : "■";
const TOOLS = [
  { t: "move", key: "M", label: "Move", icon: "🏃", tip: "Step one tile in any of the 8 directions. If this footballer has the ball at that step, the ball goes with them (a dribble)." },
  { t: "pass", key: "P", label: "Pass", icon: "⚽", tip: "Kick the ball to any tile up to 4 away. A teammate standing on that tile catches it (from Stage 3 also one standing right next to it). Otherwise the ball is left loose there. An opponent in the ball's path intercepts it." },
  { t: "shoot", key: "S", label: "Shoot", icon: "◎", tip: "Shoot at a gold goal tile: up to 5 tiles away (6 from Stage 5), and only from the opponent's half. An opponent in the path or on the target saves it. From 4+ tiles out, an opponent next to the target can also dive and save it." },
  { t: "tackle", key: "T", label: "Tackle", icon: "✕", tip: "Lunge one tile at an opponent. You win the ball if the ball carrier ends the step on that tile, swaps tiles with you, or stood still there. Can't win the ball from a player who saved a shot on the step before." },
  { t: "hold", key: "H", label: "Hold", icon: "■", tip: "Stand still this step. Any step you leave blank is a hold." },
  { t: "camera", key: "V", label: "Camera", icon: "📷", tip: "Once per point, your team can see one opponent footballer's Step 1 — but only if that opponent's player has already planned this stage. Click the footballer after picking Camera. Your teammate sees it too." },
  { t: "ping", key: "G", label: "Ping", icon: "◉", tip: `Mark a tile for your teammate only, tagged with the step you have selected (e.g. "be here on step 3"). ${MAX_PINGS} per stage; click a ping again to remove it.` },
];
const emptyDraft = (ctrl, n) => Object.fromEntries(unitsOf(ctrl).map((id) => [id, Array(n).fill(null)]));
const normalize = (d) => Object.fromEntries(Object.entries(d).map(([id, arr]) => [id, arr.map((a) => a || HOLD)]));
const noPings = () => ({ A1: [], A2: [], B1: [], B2: [] });
const newSeed = () => Math.floor(Math.random() * 90000) + 10000;
const mateInfoOf = (plans, pings, c) => { const m = MATE[c]; return plans[m] ? { step1: Object.fromEntries(Object.entries(plans[m]).map(([id, arr]) => [id, arr[0]])), pings: pings[m] || [] } : null; };

/* ─────────── AI worker pool ───────────
   Sized from navigator.hardwareConcurrency (cores − 1, max 8). The workers compute exactly what the same-thread planner
   would, so the AI's plans don't depend on the machine — only how fast it gets there. No workers (blocked, or ≤ 2 cores):
   the same-thread planner runs instead. ?workers=0 in the URL forces that. */
function createAIPool() {
  const src = typeof WORKER_SRC === "string" ? WORKER_SRC : null;
  let forced = null; try { const q = new URLSearchParams(location.search).get("workers"); if (q !== null) forced = Math.max(0, Math.min(16, parseInt(q, 10) || 0)); } catch (e) { /* no URL */ }
  const n = forced ?? Math.min(8, Math.max(0, ((typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 1) - 1));
  if (!src || n < 2 || typeof Worker === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let ws = [], broken = false, req = 0;
    const pending = new Map(), load = [];
    const fail = () => { if (broken) return; broken = true; for (const p of pending.values()) p.rej(new Error("worker failed")); pending.clear(); ws.forEach((w) => w.terminate()); };
    try {
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      ws = Array.from({ length: n }, () => new Worker(url));
    } catch (e) { ws.forEach((w) => w.terminate()); resolve(null); return; }
    const send = (k, msg) => new Promise((res, rej) => {
      if (broken) { rej(new Error("worker failed")); return; }
      const id = ++req; pending.set(id, { res, rej, k }); load[k]++; ws[k].postMessage({ ...msg, req: id });
    });
    ws.forEach((w, k) => {
      load[k] = 0;
      w.onmessage = (e) => { const p = pending.get(e.data.req); if (p) { pending.delete(e.data.req); load[p.k]--; p.res(e.data); } };
      w.onerror = (e) => { e.preventDefault?.(); fail(); };
    });
    const pool = {
      size: n,
      get broken() { return broken; },
      terminate: fail,
      init: (pctx) => Promise.all(ws.map((_, k) => send(k, { type: "init", pctx }))),
      async rows(rowIds, samples, o) {
        await Promise.all(ws.map((_, k) => send(k, { type: "samples", samples })));
        const values = {}, chunk = Math.max(1, Math.ceil(rowIds.length / (n * 4))), queue = [];
        for (let c = 0; c < rowIds.length; c += chunk) queue.push(rowIds.slice(c, c + chunk));
        let complete = true;
        await new Promise((done, failRound) => {
          let inflight = 0;
          const pump = () => {
            if (broken) { failRound(new Error("worker failed")); return; }
            if (o.waitIfPaused?.()) { setTimeout(pump, 120); return; }
            while (inflight < n * 2 && queue.length) {
              if (!o.alive() || o.now() > o.deadline) { if (o.alive()) complete = false; queue.length = 0; break; }
              const rows = queue.shift(); let k = 0; for (let x = 1; x < n; x++) if (load[x] < load[k]) k = x;
              inflight++;
              send(k, { type: "rows", rows }).then((m) => { Object.assign(values, m.values); inflight--; o.onRows(rows.length); pump(); }, failRound);
            }
            if (!queue.length && inflight === 0) done();
          };
          pump();
        });
        return { values, complete };
      },
    };
    const timer = setTimeout(() => { fail(); resolve(null); }, 4000);
    Promise.all(ws.map((_, k) => send(k, { type: "ping" }))).then(() => { clearTimeout(timer); resolve(pool); }, () => { clearTimeout(timer); resolve(null); });
  });
}

export default function BlindPitchV8() {
  const P = useMemo(loadParams, []);
  const [slots, setSlots] = useState({ A1: "human", A2: "ai", B1: "ai", B2: "ai" });
  const [steps, setSteps] = useState(5);
  const [goalBase, setGoalBase] = useState(2);
  const [target, setTarget] = useState(1);                     // n goals to win
  const [placeOn, setPlaceOn] = useState(true);                // kickoff position choice
  const [thinkSec, setThinkSec] = useState(2);
  const [aiStyle, setAiStyle] = useState({ A1: "random", A2: "random", B1: "random", B2: "random" });
  const [sync, setSync] = useState(false);                     // AI teammates: independent styles (default) or one shared style
  const [seed, setSeed] = useState(newSeed);
  const [seedPinned, setSeedPinned] = useState(false);
  const [speed, setSpeed] = useState(1);                       // playback / auto-advance speed
  const [paused, setPaused] = useState(false);
  const [score, setScore] = useState({ A: 0, B: 0 });
  const [game, setGame] = useState(() => ({ state: kickoff("A"), stage: 1, kick: "A" }));
  const [phase, setPhase] = useState("home");  // home | setup | curtain | place | reveal | think | plan | ready | play | post | goal | over
  const [endAsk, setEndAsk] = useState(false);
  const [curtain, setCurtain] = useState(null);
  const [plans, setPlans] = useState({});
  const [queue, setQueue] = useState([]);
  const [active, setActive] = useState(null);
  const [draft, setDraft] = useState({});
  const [sel, setSel] = useState({ unit: null, step: 0 });
  const [tool, setTool] = useState(null);
  const [pings, setPings] = useState(noPings);
  const camRef = useRef({ used: { A: false, B: false }, revealed: { A: {}, B: {} }, log: [] });
  const [cam, setCam] = useState(camRef.current);
  const camUpdate = (fn) => { camRef.current = fn(camRef.current); setCam(camRef.current); };
  const reveal = (team, id, action) => camUpdate((c) => ({ used: { ...c.used, [team]: true }, revealed: { ...c.revealed, [team]: { ...c.revealed[team], [id]: action } }, log: [...c.log, { team, id }] }));
  const [place, setPlace] = useState(null);   // { kick, queue, done, draft, sel, result }
  const [think, setThink] = useState(null);   // { ctrl, style, progress, info }
  const [styleView, setStyleView] = useState({});
  const [pb, setPb] = useState(null);         // live stage: { ...entry, i, sub, done }
  const [history, setHistory] = useState([]); // every resolved stage this match (entries)
  const [view, setView] = useState(null);     // rewind viewer: { h, i, sub, playing }
  const [result, setResult] = useState(null);
  const timers = useRef([]);
  const stylesRef = useRef({});
  const thinkTok = useRef(0);
  const cfgRef = useRef(null);
  const pausedRef = useRef(false);
  const autoRef = useRef({});
  const poolRef = useRef(null);
  const [aiThreads, setAiThreads] = useState(1);
  useEffect(() => {
    let live = true;
    createAIPool().then((p) => { if (live) { poolRef.current = p; setAiThreads(p ? p.size : 1); } else p?.terminate(); });
    return () => { live = false; poolRef.current?.terminate(); poolRef.current = null; };
  }, []);
  const auto = CTRLS.every((c) => slots[c] === "ai");
  cfgRef.current = { slots, steps, goalBase, seed, thinkSec, aiStyle, placeOn, score, sync, speed };
  pausedRef.current = paused;

  /* ── AI playstyles: fixed for the whole match ("Random" = one uniform pick at kickoff) ── */
  const setMatchStyles = (cfg) => {
    const keys = pickMatchStyles(cfg.seed, { slots: cfg.slots, forced: cfg.aiStyle, sync: cfg.sync });
    stylesRef.current = matchStyles(P, cfg.seed, keys);
    setStyleView(keys);
  };
  /* ── match lifecycle: home → setup → match (setup locked) → setup ── */
  const startMatch = (cfg = cfgRef.current) => {
    const z = { A: 0, B: 0 };
    thinkTok.current++;
    setScore(z); setHistory([]); setView(null); setPaused(false); setEndAsk(false); setResult(null);
    setMatchStyles(cfg);
    startPoint("A", z, { ...cfg, score: z });
  };
  const leaveMatch = () => {
    thinkTok.current++; timers.current.forEach(clearTimeout); timers.current = [];
    setView(null); setPb(null); setThink(null); setCurtain(null); setActive(null); setPlace(null); setResult(null); setPaused(false); setEndAsk(false);
  };
  const openSetup = () => { leaveMatch(); if (!seedPinned) setSeed(newSeed()); setPhase("setup"); };
  const rematch = () => { const sd = seedPinned ? seed : newSeed(); setSeed(sd); startMatch({ ...cfgRef.current, seed: sd }); };

  /* ── kickoff: placement phase (blind) or fixed formation ── */
  const startPoint = (kick, sc, cfg = cfgRef.current) => {
    thinkTok.current++;
    setResult(null); setPb(null); setView(null); setPings(noPings()); setPlans({});
    camUpdate(() => ({ used: { A: false, B: false }, revealed: { A: {}, B: {} }, log: [] }));   // one camera per team per point
    if (!cfg.placeOn) { const s = kickoff(kick); setGame({ state: s, stage: 1, kick }); setPlace(null); startStage(s, 1, cfg, sc, kick); return; }
    const point = sc.A + sc.B, done = {};
    for (const c of CTRLS) if (cfg.slots[c] === "ai") done[c] = aiPlacement(c, kick, stylesRef.current[c].theta, rng(hashSeed(cfg.seed, point, c, "place")));
    const humans = planOrder(1).filter((c) => cfg.slots[c] === "human");
    setGame({ state: kickoff(kick), stage: 1, kick });
    if (!humans.length) return finishPlacement(done, kick);
    beginPlacer(humans[0], { kick, queue: humans, done }, humans.length);
  };
  const beginPlacer = (ctrl, pl, nHumans) => {
    const base = kickoff(pl.kick).pos, d = Object.fromEntries(unitsOf(ctrl).map((id) => [id, [...base[id]]]));
    setPlace({ ...pl, draft: d, sel: unitsOf(ctrl)[0], result: null });
    setActive(ctrl); setTool(null); setThink(null);
    if (nHumans >= 2) { setCurtain({ title: `KICKOFF · ${NAME[ctrl]} PLACES`, sub: "Placements are blind — everyone else look away, teammate included.", next: "place" }); setPhase("curtain"); }
    else { setCurtain(null); setPhase("place"); }
  };
  const lockPlacement = () => {
    const done = { ...place.done, [active]: place.draft }, rest = place.queue.slice(1);
    if (rest.length) beginPlacer(rest[0], { ...place, queue: rest, done }, 2);
    else finishPlacement(done, place.kick);
  };
  const finishPlacement = (done, kick) => {
    const r = resolvePlacements(done, kick, planOrder(1));
    setPlace({ kick, queue: [], done, draft: null, sel: null, result: r });
    setGame({ state: r.state, stage: 1, kick });
    setActive(null); setCurtain(null); setThink(null); setPhase("reveal");
  };
  const placeTile = (c, r) => {
    const t = [c, r], ids = unitsOf(active), team = active[0];
    const here = ids.find((id) => eq(place.draft[id], t));
    if (here) { setPlace((p) => ({ ...p, sel: here })); return; }
    if (!place.sel || !legalPlacement(team, place.kick, t)) return;
    const other = ids.find((id) => id !== place.sel);
    setPlace((p) => ({ ...p, draft: { ...p.draft, [p.sel]: t }, sel: other }));
  };

  /* ── stage lifecycle: everyone plans in planOrder; AI controllers think in their slot ── */
  const startStage = (state, stage, cfg = cfgRef.current, sc = cfg.score, kick = game.kick) => {
    thinkTok.current++;
    setPings(noPings()); setPlans({}); setPb(null); setView(null);
    camUpdate((c) => ({ ...c, revealed: { A: {}, B: {} }, log: [] }));                         // what a camera showed lasts one stage
    runQueue(planOrder(stage), {}, noPings(), state, stage, cfg, sc, kick);
  };
  const runQueue = (q, pl, pg, state, stage, cfg, sc, kick) => {
    if (!q.length) { readyPlayback(state, pl, stage, cfg, sc, kick); return; }
    const c = q[0];
    setQueue(q); setPlans(pl); setPings(pg);
    if (cfg.slots[c] === "ai") {
      const allAI = CTRLS.every((x) => cfg.slots[x] === "ai"), point = sc.A + sc.B, budget = cfg.thinkSec * 1000;
      const clk = { pausedMs: 0, pauseAt: null };                       // pause (AI vs AI) freezes the AI's clock too
      const now = () => performance.now() - clk.pausedMs - (clk.pauseAt !== null ? performance.now() - clk.pauseAt : 0);
      const waitIfPaused = () => {
        const p = allAI && pausedRef.current;
        if (p && clk.pauseAt === null) clk.pauseAt = performance.now();
        if (!p && clk.pauseAt !== null) { clk.pausedMs += performance.now() - clk.pauseAt; clk.pauseAt = null; }
        return p;
      };
      {
        const team = c[0], ot = team === "A" ? "B" : "A", planned = [`${ot}1`, `${ot}2`].filter((o) => pl[o]);
        if (!camRef.current.used[team] && planned.length) {
          const carrier = state.ball.carrier, ownGoal = team === "A" ? 0 : COLS - 1;
          if ((carrier && teamOf(carrier) === ot) || Math.abs(state.ball.at[0] - ownGoal) <= 4 || stage >= 3) {
            const ids = planned.flatMap((o) => unitsOf(o));
            const id = ids.includes(carrier) ? carrier : [...ids].sort((a, b) => cheb(state.pos[a], state.ball.at) - cheb(state.pos[b], state.ball.at) || a - b)[0];
            reveal(team, id, pl[UNITS[id - 1].ctrl][id][0]);
          }
        }
      }
      const t0 = now(), ctx = {
        params: P, styles: stylesRef.current, seed: hashSeed(cfg.seed, point, stage, c, "plan"), steps: cfg.steps, goalBase: cfg.goalBase,
        mate: mateInfoOf(pl, pg, c), mc: THINK[cfg.thinkSec], now, deadline: t0 + budget, revealed: camRef.current.revealed[c[0]],
      };
      setActive(null); setCurtain(null); setThink({ ctrl: c, style: stylesRef.current[c]?.key, progress: 0 }); setPhase("think");
      const token = ++thinkTok.current, alive = () => token === thinkTok.current;
      const finish = (value) => {
        if (!alive()) return;
        setThink((th) => th && ({ ...th, progress: 1, info: value.info }));
        setTimeout(() => {
          if (!alive()) return;
          const plan = value.plan;
          runQueue(q.slice(1), { ...pl, [c]: plan }, { ...pg, [c]: aiPings(plan, state, cfg.steps) }, state, stage, cfg, sc, kick);
        }, Math.max(0, MIN_THINK_MS / (allAI ? cfg.speed : 1) - (now() - t0)));
      };
      const sameThread = () => {
        const gen = mcPlan(state, c, stage, ctx);
        const tick = () => {
          if (!alive()) return;
          if (waitIfPaused()) { setTimeout(tick, 120); return; }
          const s0 = performance.now(); let r = gen.next();
          while (!r.done && performance.now() - s0 < 14) r = gen.next();
          if (!r.done) { setThink((th) => th && ({ ...th, progress: Math.max(r.value.progress, (now() - t0) / budget) })); setTimeout(tick, 0); return; }
          finish(r.value);
        };
        setTimeout(tick, 40);
      };
      const pool = poolRef.current;
      if (pool && !pool.broken) {
        mcPlanPool(state, c, stage, ctx, pool, { alive, waitIfPaused, progress: (p) => alive() && setThink((th) => th && ({ ...th, progress: Math.max(p, (now() - t0) / budget) })) })
          .then((value) => { if (value) finish(value); }, () => { poolRef.current = null; setAiThreads(1); if (alive()) sameThread(); });   // workers failed → finish this turn on the main thread
      } else sameThread();
      return;
    }
    const humans = CTRLS.filter((x) => cfg.slots[x] === "human").length;
    setActive(c); setDraft(emptyDraft(c, cfg.steps)); setSel({ unit: unitsOf(c)[0], step: 0 }); setTool(null); setThink(null);
    if (humans >= 2 || (stage === 1 && !cfg.placeOn)) { setCurtain({ title: `STAGE ${stage} · ${NAME[c]} TO PLAN`, sub: humans >= 2 ? "Everyone else look away." : null, next: "plan" }); setPhase("curtain"); }
    else { setCurtain(null); setPhase("plan"); }
  };
  /* All plans in → resolve now, but pause on a "gather round" screen so everyone watches together. */
  const readyPlayback = (state, allPlans, stage, cfg, sc, kick) => {
    const r = resolveStage(state, allPlans, stage, cfg.steps, cfg.goalBase);
    const entry = { start: state, frames: r.frames, goal: r.goal, final: r.final, stage, steps: cfg.steps, goalBase: cfg.goalBase, point: sc.A + sc.B, kick, cams: camRef.current.log };
    setHistory((h) => [...h, entry]);
    setPlans(allPlans);
    setPb({ ...entry, i: 0, sub: "pre", done: false });
    setPhase("ready"); setCurtain(null); setActive(null); setThink(null);
  };
  const lock = () => runQueue(queue.slice(1), { ...plans, [active]: normalize(draft) }, pings, game.state, game.stage, cfgRef.current, score, game.kick);

  useEffect(() => () => { thinkTok.current++; }, []);

  /* ── end of the live stage: commit the result ── */
  const finishLive = (live) => {
    setGame((g) => ({ ...g, state: live.final }));
    setPb((p) => p && ({ ...p, i: p.frames.length - 1, sub: "end", done: true }));
    if (live.goal) {
      const sc = { ...score, [live.goal.team]: score[live.goal.team] + 1 }, won = sc[live.goal.team] >= target;
      setScore(sc); setResult({ ...live.goal, score: sc, won });
      setPhase(won ? "over" : "goal");
    } else setPhase("post");
  };
  /* ── live playback ticker ── */
  useEffect(() => {
    if (phase !== "play" || !pb || pb.done || paused || view) return;
    timers.current.forEach(clearTimeout); timers.current = [];
    const t = (ms, fn) => timers.current.push(setTimeout(fn, ms / speed));
    if (pb.sub === "pre") t(80, () => setPb((p) => ({ ...p, sub: "mid" })));
    else if (pb.sub === "mid") t(HALF, () => setPb((p) => ({ ...p, sub: "end" })));
    else t(HALF + 80, () => { if (pb.i + 1 < pb.frames.length) setPb((p) => ({ ...p, i: p.i + 1, sub: "mid" })); else finishLive(pb); });
    return () => { timers.current.forEach(clearTimeout); timers.current = []; };
  }, [phase, pb, paused, view, speed, score, target]); // eslint-disable-line

  /* ── rewind viewer over the match history ── */
  const lastH = history.length - 1;
  const viewLen = history.length - (phase === "ready" ? 1 : 0);   // a resolved-but-unplayed stage stays hidden from the viewer
  const livePos = () => (phase === "play" && pb && !pb.done ? { h: lastH, i: pb.i, sub: pb.sub } : phase === "ready" ? { h: lastH, i: 0, sub: "pre" } : { h: lastH, i: history[lastH].frames.length - 1, sub: "end" });
  const back = ({ h, i, sub }) => {
    if (sub !== "pre") return i > 0 ? { h, i: i - 1, sub: "end" } : { h, i: 0, sub: "pre" };
    return h > 0 ? { h: h - 1, i: history[h - 1].frames.length - 1, sub: "end" } : { h, i, sub };
  };
  const fwd = ({ h, i, sub }) => {
    if (sub !== "end") return { h, i, sub: "end" };
    if (i + 1 < history[h].frames.length) return { h, i: i + 1, sub: "end" };
    return h + 1 < viewLen ? { h: h + 1, i: 0, sub: "pre" } : null;
  };
  const exitView = (passedEnd) => { setView(null); if (passedEnd && phase === "play" && pb && !pb.done) finishLive(pb); };
  const atStart = (p) => p.h === 0 && p.i === 0 && p.sub === "pre";
  const canRewind = history.length > 0 && !atStart(view || (history.length ? livePos() : { h: 0, i: 0, sub: "pre" }));
  const prevStage = () => {
    const p = view || livePos(), playing = view ? view.playing : !paused;
    const atStageStart = p.i === 0 && p.sub !== "end";           // already at (or just past) this stage's start → go one stage further back
    setView({ h: atStageStart ? Math.max(0, p.h - 1) : p.h, i: 0, sub: "pre", playing });
  };
  const stepBack = () => setView({ ...back(view || livePos()), playing: false });
  const stepFwd = () => { if (!view) return; const n = fwd(view); if (n) setView({ ...n, playing: false }); else exitView(true); };
  const toggleMain = () => {
    if (view) setView((v) => ({ ...v, playing: !v.playing }));
    else if (phase === "ready") play();
    else setPaused((x) => !x);
  };
  const replayLast = () => history.length && setView({ h: lastH, i: 0, sub: "pre", playing: true });
  useEffect(() => {
    if (!view || !view.playing) return;
    const e = history[view.h]; if (!e) { setView(null); return; }
    let t;
    if (view.sub === "pre") t = setTimeout(() => setView((v) => v && ({ ...v, sub: "mid" })), 80 / speed);
    else if (view.sub === "mid") t = setTimeout(() => setView((v) => v && ({ ...v, sub: "end" })), HALF / speed);
    else t = setTimeout(() => {
      if (view.i + 1 < e.frames.length) setView({ ...view, i: view.i + 1, sub: "mid" });
      else if (view.h + 1 < viewLen) setView({ ...view, h: view.h + 1, i: 0, sub: "pre" });
      else exitView(true);
    }, (HALF + 80) / speed);
    return () => clearTimeout(t);
  }, [view, history, speed, phase]); // eslint-disable-line

  const play = () => { setPaused(false); setPhase("play"); };
  const nextStage = () => { const st = game.stage + 1; setGame((g) => ({ ...g, stage: st })); startStage(game.state, st); };
  const nextKickoff = () => startPoint(result.team === "A" ? "B" : "A", score);   // the team that conceded kicks off

  /* ── AI vs AI: advance on its own (pause, rewind and speed in the control bar) ── */
  autoRef.current = { reveal: () => startStage(game.state, 1), ready: play, post: nextStage, goal: nextKickoff };
  useEffect(() => {
    if (!auto || paused || view || !AUTO_MS[phase]) return;
    const t = setTimeout(() => autoRef.current[phase]?.(), AUTO_MS[phase] / speed);
    return () => clearTimeout(t);
  }, [auto, paused, view, phase, speed]);

  const inMatch = phase !== "home" && phase !== "setup";
  const setupProps = { slots, setSlots, steps, setSteps, goalBase, setGoalBase, target, setTarget, placeOn, setPlaceOn, thinkSec, setThinkSec, aiStyle, setAiStyle, sync, setSync, seed, setSeed, seedPinned, setSeedPinned };

  /* ── planning helpers (step → action → tile) ── */
  const myUnits = active ? unitsOf(active) : [];
  const mate = active ? MATE[active] : null;
  const matePlan = mate && phase === "plan" ? plans[mate] : null;   // planned earlier (human or AI) → Step 1 is shared
  const projAt = (id, k) => projected(game.state.pos[id], draft[id], k);
  const from = phase === "plan" && sel.unit ? projAt(sel.unit, sel.step) : null;
  const legal = useMemo(() => {
    if (phase !== "plan" || !sel.unit || !tool || tool === "hold" || tool === "ping") return [];
    return legalTargets(tool, from, teamOf(sel.unit), game.stage, goalBase);
  }, [phase, sel, tool, draft, game, goalBase]); // eslint-disable-line
  const canShoot = from ? legalTargets("shoot", from, teamOf(sel.unit), game.stage, goalBase).length > 0 : false;
  const assign = (a) => {
    setDraft((d) => ({ ...d, [sel.unit]: d[sel.unit].map((x, k) => (k === sel.step ? a : x)) }));
    setSel((s) => ({ ...s, step: Math.min(steps - 1, s.step + 1) }));
  };
  const togglePing = (c, r) => setPings((pg) => {
    const mine = pg[active], hit = mine.find((x) => x.c === c && x.r === r);
    const next = hit ? mine.filter((x) => x !== hit) : [...mine, { c, r, step: sel.step + 1, stage: game.stage }].slice(-MAX_PINGS);
    return { ...pg, [active]: next };
  });
  const onTile = (c, r) => {
    if (phase === "place") return placeTile(c, r);
    if (phase !== "plan") return;
    if (tool === "ping") { togglePing(c, r); return; }
    if (tool === "camera") { const u = UNITS.find((x) => eq(game.state.pos[x.id], [c, r])); if (u) useCamera(u.id); return; }
    const hit = myUnits.find((id) => eq(projAt(id, sel.step), [c, r]));
    if (!tool || !legal.some((t) => eq(t, [c, r]))) { if (hit) selectUnit(hit); return; }
    if (tool === "move" || tool === "tackle") assign({ t: tool, d: [c - from[0], r - from[1]] });
    else assign({ t: tool, to: [c, r] });
  };
  const myTeam = active ? active[0] : null;
  const camTargets = phase === "plan" && myTeam && !cam.used[myTeam] ? UNITS.filter((u) => u.team !== myTeam && plans[u.ctrl]).map((u) => u.id) : [];
  const useCamera = (id) => { if (!camTargets.includes(id)) return; reveal(myTeam, id, plans[UNITS[id - 1].ctrl][id][0]); setTool(null); };
  const onToken = (u, p) => {
    if (phase === "place") return placeTile(p[0], p[1]);
    if (phase !== "plan") return;
    if (tool === "camera") { useCamera(u.id); return; }
    if (tool === "ping" || (tool && legal.some((t) => eq(t, p)))) return onTile(p[0], p[1]);
    if (myUnits.includes(u.id)) selectUnit(u.id);
  };
  const pickTool = (t) => { if (t === "hold") { assign(HOLD); setTool(null); } else setTool(tool === t ? null : t); };
  const pickCell = (id, k) => setSel({ unit: id, step: k });
  /* Switching footballer jumps to its first empty step (last step if all are filled); re-selecting keeps the step. */
  const firstEmpty = (id) => { const k = (draft[id] || []).findIndex((a) => !a); return k < 0 ? steps - 1 : k; };
  const selectUnit = (id) => setSel((s) => (s.unit === id ? s : { unit: id, step: firstEmpty(id) }));
  /* ── keyboard shortcuts (handler re-bound every render via a ref so it always sees current state) ── */
  const keyRef = useRef(null);
  keyRef.current = (e) => {
    const tag = e.target?.tagName;
    if (e.ctrlKey || e.metaKey || e.altKey || (tag === "INPUT" && e.target.type !== "checkbox") || tag === "SELECT" || tag === "TEXTAREA") return;
    const k = e.key, onButton = tag === "BUTTON";
    if (k === "Escape") { setTool(null); return; }
    if (phase === "plan" && active) {
      if (/^[1-9]$/.test(k) && +k <= steps) { setSel((s) => ({ ...s, step: +k - 1 })); e.preventDefault(); return; }
      if (k === "Tab") { const ids = unitsOf(active), next = ids[(ids.indexOf(sel.unit) + 1) % ids.length]; selectUnit(next); e.preventDefault(); return; }
      if (k === "Backspace" || k === "Delete") { clearStep(); e.preventDefault(); return; }
      if (k.toLowerCase() === "f") { autoFill(); return; }
      if (k === "Enter" && !onButton) { lock(); e.preventDefault(); return; }
      const t = TOOLS.find((x) => x.key && x.key.toLowerCase() === k.toLowerCase());
      if (t && (t.t !== "shoot" || canShoot) && (t.t !== "camera" || camTargets.length)) { pickTool(t.t); e.preventDefault(); }
      return;
    }
    if (onButton && (k === "Enter" || k === " ")) return;            // the focused button handles it natively
    if (k === " " && barOn) { toggleMain(); e.preventDefault(); return; }
    if (k === "ArrowLeft" && barOn && canRewind) { stepBack(); e.preventDefault(); return; }
    if (k === "ArrowRight" && view) { stepFwd(); e.preventDefault(); return; }
    if (k !== "Enter") return;
    e.preventDefault();
    if (view) { exitView(false); return; }
    if (phase === "curtain" && curtain) { const n = curtain.next; setCurtain(null); setPhase(n); }
    else if (phase === "place" && takerOk) lockPlacement();
    else if (phase === "reveal") startStage(game.state, 1);
    else if (phase === "ready") play();
    else if (phase === "post") nextStage();
    else if (phase === "goal" && result) nextKickoff();
    else if (phase === "over") rematch();
  };
  useEffect(() => { const h = (e) => keyRef.current?.(e); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);
  const clearStep = () => sel.unit && setDraft((d) => ({ ...d, [sel.unit]: d[sel.unit].map((x, k) => (k === sel.step ? null : x)) }));
  const autoFill = () => setDraft(genPlan(game.state, active, game.stage, P.styles.balanced, rng(hashSeed(seed, score.A + score.B, game.stage, active, "fill")), { goalBase, steps, fixed: draft, mate: mateInfoOf(plans, pings, active) }));

  /* ── board state shown: rewind view > live playback > game state ── */
  const src = view && history[view.h] ? { e: history[view.h], i: view.i, sub: view.sub } : phase === "play" && pb ? { e: pb, i: pb.i, sub: pb.sub } : null;
  const frame = src ? src.e.frames[src.i] : null;
  const disp = src ? (src.sub === "pre" ? (src.i === 0 ? src.e.start : src.e.frames[src.i - 1].end) : src.sub === "mid" ? frame.mid : frame.end) : (phase === "over" || phase === "goal") && pb ? pb.final : game.state;
  const shownEvents = frame && src.sub === "end" ? frame.events.filter((e) => e.text && e.type !== "pickup") : frame && src.sub === "mid" ? frame.events.filter((e) => ["tackle", "beat", "shielded", "first"].includes(e.type)) : [];
  const flights = frame && src.sub === "end" ? frame.events.filter((e) => e.from && e.to && ["connect", "nowhere", "intercept", "goal", "save", "wide", "dive"].includes(e.type)) : [];
  const stageNow = src ? src.e.stage : phase === "ready" && pb ? pb.stage : game.stage, R = rules(stageNow, src ? src.e.goalBase : goalBase);
  const visiblePings = phase === "plan" && active ? [...pings[mate].map((p) => ({ ...p, from: mate })), ...pings[active].map((p) => ({ ...p, from: active }))] : [];
  const placing = phase === "place" && place?.draft;
  const shownUnits = placing ? UNITS.filter((u) => u.ctrl === active) : phase === "curtain" && curtain?.next === "place" ? [] : UNITS;
  const posOf = (id) => (placing ? place.draft[id] : disp.pos[id]);
  const ball = placing || (phase === "curtain" && curtain?.next === "place") ? { carrier: null, at: CENTRE_SPOT[game.kick] } : disp.ball;
  const placeLegal = useMemo(() => {
    if (!placing) return [];
    const out = []; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (legalPlacement(active[0], place.kick, [c, r])) out.push([c, r]);
    return out;
  }, [placing, active, place?.kick]); // eslint-disable-line
  const isTaker = placing && active === TAKER_CTRL[place.kick];
  const takerOk = !isTaker || unitsOf(active).some((id) => eq(place.draft[id], CENTRE_SPOT[place.kick]));
  const barOn = !!view || ["play", "post", "goal", "over", "ready"].includes(phase) || (auto && ["think", "reveal"].includes(phase));
  const mainPlaying = view ? view.playing : phase === "ready" ? false : !paused;
  const tr = (ms) => `${Math.round(ms / speed)}ms`;

  return (
    <div className="h-screen w-full overflow-hidden bg-[#0B1215] text-slate-200 font-mono flex flex-col select-none">
      {/* Header */}
      <header className="relative z-50 flex items-center gap-2 px-4 py-2 border-b border-slate-800 shrink-0 whitespace-nowrap h-[53px]">
        <h1 className="text-base font-bold tracking-[0.2em] text-white mr-1">BLIND<span className="text-[#FACC15]">·</span>PITCH <span className="text-[10px] text-slate-500 tracking-normal">{BUILD_LABEL}</span></h1>
        {inMatch && <>
          <div className="flex items-center h-9 px-3 rounded border border-slate-600 bg-white/[.04] gap-2">
            <span className="text-[11px] font-bold" style={{ color: COL.A }}>BLUE</span>
            <span className="text-xl font-black tabular-nums text-white">{score.A}<span className="text-slate-500 mx-1">–</span>{score.B}</span>
            <span className="text-[11px] font-bold" style={{ color: COL.B }}>ORANGE</span>
            <span className="text-[10px] text-slate-500 ml-1">first to {target}</span>
          </div>
          <Pill label="Stage"><span className="text-lg font-bold text-white tabular-nums">{!src && (phase === "place" || phase === "reveal") ? "KO" : stageNow}</span></Pill>
          <Pill label="Goal">
            <span className="text-sm font-bold text-[#FACC15]">{R.width} tiles</span>
            {R.magnet && <span className="ml-1.5 text-[10px] font-bold text-emerald-400">MAGNET</span>}
            {R.unblockable && <span className="ml-1 text-[10px] font-bold text-emerald-400">BOOST</span>}
            <Tip w={320} text={<RulesText goalBase={goalBase} target={target} />} />
          </Pill>
          {auto && <span className="px-2 h-6 flex items-center rounded border border-emerald-500/50 text-[10px] font-bold text-emerald-400">AI vs AI · AUTO</span>}
          <div className="ml-auto flex items-center gap-1.5">
            <Tip w={300} text={<MatchInfo {...{ slots, steps, goalBase, target, placeOn, thinkSec, sync, seed, styleView, aiThreads }} />}><span className="px-2.5 h-8 flex items-center rounded border border-slate-700 text-[11px] text-slate-400 hover:text-white">ⓘ Match</span></Tip>
            {endAsk ? (
              <span className="flex items-center gap-1 text-[11px] text-slate-300">End this match?
                <button onClick={openSetup} className="px-2 h-8 rounded border border-rose-500/70 text-rose-300 hover:text-white">End</button>
                <button onClick={() => setEndAsk(false)} className="px-2 h-8 rounded border border-slate-600 text-slate-300 hover:text-white">Keep playing</button>
              </span>
            ) : <button onClick={() => setEndAsk(true)} className="px-2.5 h-8 rounded border border-slate-600 text-[11px] text-slate-300 hover:text-white">■ End match</button>}
          </div>
        </>}
      </header>

      <div className="relative flex-1 min-h-0 flex">
      <main className="flex-1 min-h-0 flex gap-3 p-3">
        {/* Pitch */}
        <section className="relative flex-1 min-w-0 min-h-0 rounded-lg border border-slate-800 flex items-center justify-center overflow-hidden">
          <svg viewBox="-60 -20 1320 840" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
            <Turf goalRows={R.goalRows} />
            {placing && <>
              {placeLegal.map(([c, r]) => <rect key={`pl${c}-${r}`} x={c * TILE + 6} y={r * TILE + 6} width={TILE - 12} height={TILE - 12} rx="12" fill="rgba(255,255,255,.05)" stroke="rgba(255,255,255,.22)" strokeWidth="1.5" strokeDasharray="3 6" />)}
              {active[0] !== place.kick && <rect x={(CENTRE_SPOT[place.kick][0] - 1) * TILE + 4} y={(CENTRE_SPOT[place.kick][1] - 1) * TILE + 4} width={3 * TILE - 8} height={3 * TILE - 8} rx="14" fill="rgba(244,63,94,.08)" stroke={COL.rose} strokeWidth="2" strokeDasharray="8 6" />}
              {isTaker && <rect x={CENTRE_SPOT[place.kick][0] * TILE + 4} y={CENTRE_SPOT[place.kick][1] * TILE + 4} width={TILE - 8} height={TILE - 8} rx="12" fill="rgba(250,204,21,.16)" stroke={COL.gold} strokeWidth="3" className={takerOk ? "" : "bp-pulse"} />}
            </>}
            {legal.map(([c, r]) => (
              <rect key={`lg${c}-${r}`} x={c * TILE + 6} y={r * TILE + 6} width={TILE - 12} height={TILE - 12} rx="12"
                fill={tool === "shoot" ? "rgba(250,204,21,.2)" : tool === "tackle" ? "rgba(244,63,94,.16)" : "rgba(255,255,255,.1)"}
                stroke={tool === "shoot" ? COL.gold : tool === "tackle" ? COL.rose : "rgba(255,255,255,.5)"} strokeWidth="2" strokeDasharray="6 5" />
            ))}
            {Array.from({ length: COLS * ROWS }, (_, i) => { const c = i % COLS, r = Math.floor(i / COLS); return <rect key={`h${i}`} x={c * TILE} y={r * TILE} width={TILE} height={TILE} fill="transparent" onClick={() => onTile(c, r)} style={{ cursor: phase === "plan" || placing ? "pointer" : "default" }} />; })}

            {visiblePings.map((p, i) => <Ping key={`p${p.from}${i}`} p={p} mine={p.from === active} />)}
            {phase === "plan" && matePlan && unitsOf(mate).map((id) => <MateStep1 key={id} id={id} start={game.state.pos[id]} a={matePlan[id]?.[0]} />)}
            {phase === "plan" && myTeam && Object.entries(cam.revealed[myTeam]).map(([id, a]) => (
              <g key={`cam${id}`}>
                <MateStep1 id={Number(id)} start={game.state.pos[id]} a={a} />
                <text x={cx(game.state.pos[id][0]) - 30} y={cy(game.state.pos[id][1]) - 30} fontSize="20">📷</text>
                {(!a || a.t === "hold") && <text x={cx(game.state.pos[id][0])} y={cy(game.state.pos[id][1]) + 58} textAnchor="middle" fontSize="13" fontWeight="800" fill="#CBD5E1">step 1: hold</text>}
              </g>
            ))}
            {tool === "camera" && camTargets.map((id) => <circle key={`ct${id}`} cx={cx(game.state.pos[id][0])} cy={cy(game.state.pos[id][1])} r="46" fill="none" stroke="#fff" strokeWidth="2.5" strokeDasharray="4 6" className="bp-pulse" style={{ pointerEvents: "none" }} />)}
            {phase === "plan" && myUnits.map((id) => <GhostPlan key={id} id={id} start={game.state.pos[id]} steps={draft[id]} selected={sel.unit === id} selStep={sel.step} />)}
            {phase === "reveal" && !src && place?.result?.bumps.map((b, i) => (
              <g key={`b${i}`} style={{ pointerEvents: "none" }}>
                <line x1={cx(b.from[0])} y1={cy(b.from[1])} x2={cx(b.to[0])} y2={cy(b.to[1])} stroke="#CBD5E1" strokeWidth="3" strokeDasharray="4 6" />
                <circle cx={cx(b.from[0])} cy={cy(b.from[1])} r="18" fill="none" stroke="#CBD5E1" strokeWidth="2" strokeDasharray="3 4" />
              </g>
            ))}

            {flights.map((e, i) => (
              <line key={`f${src.e.stage}-${src.i}-${i}`} x1={cx(e.from[0])} y1={cy(e.from[1])} x2={cx(e.to[0])} y2={cy(e.to[1])}
                stroke={e.type === "goal" ? COL.gold : e.type === "connect" ? "#fff" : COL.rose} strokeWidth="3" strokeDasharray="10 8" className="bp-fade" />
            ))}

            {shownUnits.map((u) => {
              const p = posOf(u.id), mine = (phase === "plan" || placing) && !!active && unitsOf(active).includes(u.id), act = frame?.actions[u.id];
              const selected = placing ? place.sel === u.id : sel.unit === u.id;
              const glyph = frame && act && ["pass", "shoot", "tackle"].includes(act.t) ? { pass: "⚽", shoot: "◎", tackle: "✕" }[act.t] : null;
              const pl = Number(u.ctrl[1]);
              return (
                <g key={u.id} style={{ transform: `translate(${cx(p[0])}px, ${cy(p[1])}px)`, transition: `transform ${tr(320)} cubic-bezier(.2,.8,.2,1)`, cursor: phase === "plan" || placing ? "pointer" : "default" }}
                  onClick={() => onToken(u, p)}>
                  <title>{`#${u.id} · ${ROLE_NAME[ROLE[u.id]]} · ${NAME[u.ctrl]} (${slots[u.ctrl] === "ai" ? `AI · ${STYLE_NAMES[styleView[u.ctrl]] || "—"}` : "human"})`}</title>
                  {ball.carrier === u.id && <circle r="44" fill="none" stroke={COL.gold} strokeWidth="3" className="bp-pulse" />}
                  {disp.ball?.safe === u.id && !placing && <g transform="translate(-28,-28)"><title>Just saved a shot: can't be tackled on the next step</title><text fontSize="20">🛡</text></g>}
                  {mine && <circle r="41" fill="none" stroke="#fff" strokeWidth={selected ? 3 : 1.5} strokeDasharray={selected ? "0" : "5 5"} />}
                  <circle r="32" fill="#0B1215" stroke={COL[u.team]} strokeWidth="4" style={{ filter: `drop-shadow(0 0 7px ${COL[u.team]})` }} />
                  <circle r="25" fill={COL[u.team]} opacity={slots[u.ctrl] === "ai" ? 0.55 : 1} />
                  <text y="7" textAnchor="middle" fontSize="26" fontWeight="800" fill="#0B1215">{u.id}</text>
                  {Array.from({ length: pl }, (_, k) => <circle key={k} cx={(k - (pl - 1) / 2) * 9} cy="17" r="2.6" fill="#0B1215" />)}
                  {glyph && <g transform="translate(26,-26)"><circle r="13" fill="#0B1215" stroke="#fff" strokeWidth="2" /><text y="6" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">{glyph}</text></g>}
                </g>
              );
            })}
            {(() => {
              const b = ball, carried = !!b.carrier, x = cx(b.at[0]) + (carried ? 24 : 0), y = cy(b.at[1]) + (carried ? 24 : 0);
              return (
                <g style={{ pointerEvents: "none", transform: `translate(${x}px, ${y}px)`, transition: `transform ${tr(310)} cubic-bezier(.3,.7,.3,1)` }}>
                  <circle r="16" fill="rgba(250,204,21,.25)" className="bp-pulse" />
                  <circle r="12" fill="#fff" stroke={COL.gold} strokeWidth="3" />
                  <path d="M-5 -3 L0 -7 L5 -3 L3 4 L-3 4 Z" fill="#0B1215" opacity=".8" />
                </g>
              );
            })()}
            {shownEvents.map((e, i) => {
              const w = e.text.length * 9.4 + 22, x = Math.max(w / 2 + 6, Math.min(COLS * TILE - w / 2 - 6, cx(Math.min(COLS - 1, Math.max(0, e.at[0]))))), y = Math.max(26, cy(e.at[1]) - 56 - (i % 2) * 30);
              return (
                <g key={`e${src.e.stage}-${src.i}-${src.sub}-${i}`} transform={`translate(${x},${y})`} style={{ pointerEvents: "none" }}>
                  <g className="bp-tag">
                    <rect x={-w / 2} y="-19" width={w} height="28" rx="7" fill="#0B1215" stroke={tagColor(e.type)} strokeWidth="2" />
                    <text y="1" textAnchor="middle" fontSize="16" fontWeight="800" fill={tagColor(e.type)}>{e.text}</text>
                  </g>
                </g>
              );
            })}
          </svg>

          <div className="absolute left-3 top-3"><Tip w={300} text={<><b className="text-white">Pitch key</b><br />Blue attacks right ▶, Orange attacks ◀ left; gold tiles are the live goal.<br />Dots under a number: player 1 or 2 of that team. Faded token: AI-controlled (hover for its style).<br />Gold ring: ball carrier. White ring: your footballer.<br />Numbered path: your plan. Dotted path: your teammate's Step 1.<br />Highlighted tiles: where the chosen action can go.<br />🏃 / arrows: a move · ⚽: a pass · ◎: a shot · ✕: a tackle.<br />🛡: just saved a shot, can't be tackled next step.<br />Pulsing ◉: a ping (number = step it refers to). Pings clear when the stage ends.<br /><br /><b className="text-white">Keys</b> — Enter: continue (lock, play, next stage, kick off) · Space: pause/play · ← →: step back/forward through the replay · Esc: cancel action. Planning keys are in the planning panel's ⓘ.</>}><span className="px-2 py-1 rounded border border-slate-700 bg-[#0B1215]/90 text-[11px] text-slate-400 hover:text-white">ⓘ key</span></Tip></div>
          {barOn && (
            <ControlBar {...{ view, src, phase, speed, setSpeed, mainPlaying, canRewind, onPrevStage: prevStage, onStepBack: stepBack, onToggle: toggleMain, onStepFwd: stepFwd, onLive: () => exitView(false) }} />
          )}
          {phase === "think" && think && !view && <ThinkBanner think={think} thinkSec={thinkSec} paused={auto && paused} />}
          {phase === "ready" && pb && !auto && !view && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B1215]/55">
              <div className="bp-rise w-[380px] rounded-xl border border-slate-500 bg-[#0F181C]/95 p-6 text-center shadow-2xl">
                <div className="text-[11px] tracking-[0.25em] text-slate-500">ALL PLANS LOCKED</div>
                <div className="text-2xl font-black text-white mt-1">Gather round</div>
                <div className="text-[12px] text-slate-400 mt-1">Everyone can look now — stage {pb.stage} plays out step by step.</div>
                <button autoFocus onClick={play} className="mt-5 w-full py-3 rounded bg-white text-[#0B1215] font-black tracking-wider hover:bg-slate-200">▶ PLAY STAGE {pb.stage}</button>
              </div>
            </div>
          )}
          {(phase === "over" || phase === "goal") && result && !view && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B1215]/70 backdrop-blur-[2px]">
              <div className="bp-rise w-[400px] rounded-xl border-2 bg-[#0F181C] p-6 text-center shadow-2xl" style={{ borderColor: COL[result.team] }}>
                <div className="text-5xl font-black tracking-[0.15em] text-[#FACC15]">GOAL!</div>
                <div className="text-4xl font-black tabular-nums mt-2"><span style={{ color: COL.A }}>{result.score.A}</span><span className="text-slate-500 mx-2">–</span><span style={{ color: COL.B }}>{result.score.B}</span></div>
                <div className="text-lg font-bold mt-1" style={{ color: COL[result.team] }}>{result.won ? `${TEAM[result.team]} WINS THE MATCH` : `${TEAM[result.team]} SCORES · first to ${target}`}</div>
                <div className="text-[12px] text-slate-400 mt-2">#{result.scorer} · {NAME[UNITS[result.scorer - 1].ctrl]} · stage {pb.stage}, step {result.step + 1}</div>
                <div className="grid grid-cols-2 gap-2 mt-5">
                  <button onClick={replayLast} className="py-2.5 rounded border border-slate-500 text-slate-200 hover:text-white">Replay stage</button>
                  {result.won
                    ? <button autoFocus onClick={rematch} className="py-2.5 rounded bg-white text-[#0B1215] font-bold hover:bg-slate-200">Rematch</button>
                    : <button autoFocus onClick={nextKickoff} className="py-2.5 rounded bg-white text-[#0B1215] font-bold hover:bg-slate-200">Kick off · {TEAM[result.team === "A" ? "B" : "A"]}</button>}
                </div>
                {result.won && <button onClick={openSetup} className="mt-2 w-full py-2 rounded border border-slate-600 text-[12px] text-slate-300 hover:text-white">Change setup</button>}
                {auto && !result.won && <div className="mt-3 text-[11px] text-slate-500">{paused ? "Paused — press ▶ to continue" : "Next kickoff starts automatically"}</div>}
              </div>
            </div>
          )}
        </section>

        {/* Side panel */}
        <aside className="w-[360px] shrink-0 min-h-0 flex flex-col gap-2.5">
          {auto && <AutoCard styleView={styleView} sync={sync} paused={paused} />}
          {view && src ? (
            <Card className="flex-1 min-h-0 overflow-y-auto">
              <div className="text-[11px] text-slate-500">Replay · point {src.e.point + 1} · stage {src.e.stage}</div>
              <div className="text-lg font-black text-white">{src.e.goal ? `GOAL · ${TEAM[src.e.goal.team]}` : "No goal"}</div>
              <EventLog frames={src.e.frames.slice(0, src.sub === "end" ? src.i + 1 : src.i)} />
            </Card>
          ) : phase === "plan" && active ? (
            <PlanPanel {...{ active, mate, matePlan, slots, game, steps, draft, sel, tool, pickTool, pickCell, selectUnit, clearStep, autoFill, lock, queue, canShoot, styleView }}
              canCam={camTargets.length > 0} camUsed={cam.used[active[0]]} camAny={UNITS.some((u) => u.team !== active[0] && plans[u.ctrl])}
              pingCount={pings[active].length} matePings={pings[mate]?.length || 0} clearPings={() => setPings((pg) => ({ ...pg, [active]: [] }))} />
          ) : placing ? (
            <PlacePanel active={active} place={place} isTaker={isTaker} takerOk={takerOk} onLock={lockPlacement} onSel={(id) => setPlace((p) => ({ ...p, sel: id }))} queueLeft={place.queue.length - 1} />
          ) : phase === "reveal" && place?.result ? (
            <RevealPanel place={place} onStart={() => startStage(game.state, 1)} auto={auto} />
          ) : phase === "think" && think ? (
            <Card className="flex-1 min-h-0"><div className="text-[11px] text-slate-500">Stage {game.stage} · planning</div><QueueList order={planOrder(game.stage)} queue={queue} slots={slots} thinking={think.ctrl} /></Card>
          ) : phase === "post" && pb ? (
            <PostPanel pb={pb} stage={game.stage} goalBase={goalBase} onReplay={replayLast} onNext={nextStage} nextLabel={`Stage ${game.stage + 1} →`} />
          ) : phase === "play" && pb ? (
            <Card className="flex-1 min-h-0 overflow-y-auto"><div className="text-[11px] text-slate-500">Stage {pb.stage} · live</div><EventLog frames={pb.frames.slice(0, pb.i + (pb.sub === "end" ? 1 : 0))} /></Card>
          ) : (phase === "over" || phase === "goal") && pb ? (
            <PostPanel pb={pb} stage={pb.stage} goalBase={goalBase} onReplay={replayLast} onNext={result?.won ? rematch : nextKickoff} nextLabel={result?.won ? "Rematch" : "Kick off →"} over />
          ) : phase === "ready" && pb ? (
            <Card className="flex-1 min-h-0"><div className="text-[11px] text-slate-500">Stage {pb.stage}</div><div className="text-sm text-slate-300 mt-1">All {CTRLS.length} plans are locked.{auto ? "" : " Press play when everyone is watching."}</div></Card>
          ) : <div className="flex-1" />}
        </aside>
      </main>

      {phase === "home" && <HomeScreen onStart={() => { if (!seedPinned) setSeed(newSeed()); setPhase("setup"); }} />}
      {phase === "setup" && <SetupScreen {...setupProps} onBack={() => setPhase("home")} onKickOff={() => startMatch()} />}
      {phase === "curtain" && curtain && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0B1215]">
          <div className="absolute inset-0 opacity-[.05]" style={{ backgroundImage: "repeating-linear-gradient(45deg,#fff 0 2px,transparent 2px 22px)" }} />
          <div className="bp-rise relative text-center px-8">
            <div className="text-3xl font-black tracking-wide text-white">{curtain.title}</div>
            {curtain.sub && <div className="mt-2 text-sm text-slate-400">{curtain.sub}</div>}
            <button autoFocus onClick={() => { const n = curtain.next; setCurtain(null); setPhase(n); }}
              className="mt-8 px-8 py-3 rounded-lg font-bold text-[#0B1215] hover:brightness-110" style={{ background: COL[active?.[0] || "A"] }}>
              Reveal pitch · {active && NAME[active]}
            </button>
            <div className="mt-4 text-[11px] text-slate-600">Settings above stay available — they reveal nothing.</div>
          </div>
        </div>
      )}
      </div>
      <style>{`
        @keyframes bp-pulse{0%,100%{opacity:.95;transform:scale(1)}50%{opacity:.35;transform:scale(1.12)}}
        .bp-pulse{animation:bp-pulse 1.1s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
        @keyframes bp-tag{0%{opacity:0;transform:translateY(8px)}20%{opacity:1;transform:none}}
        .bp-tag{animation:bp-tag 380ms ease-out both}
        @keyframes bp-fade{from{opacity:0}to{opacity:.75}}
        .bp-fade{animation:bp-fade 250ms ease-out both}
        @keyframes bp-rise{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
        .bp-rise{animation:bp-rise .3s ease-out both}
        @keyframes bp-spin{to{transform:rotate(360deg)}}
        .bp-spin{animation:bp-spin .8s linear infinite}
        @media (prefers-reduced-motion:reduce){.bp-pulse,.bp-tag,.bp-fade,.bp-rise,.bp-spin{animation:none}}
      `}</style>
    </div>
  );
}

const tagColor = (t) => (t === "goal" ? COL.gold : t === "connect" || t === "beat" || t === "shielded" || t === "first" ? COL.emerald : t === "ownhalf" ? "#CBD5E1" : t === "tackle" || t === "intercept" || t === "save" || t === "dive" ? COL.rose : t === "noball" ? "#CBD5E1" : "#C084FC");

/* ─────────────────────────── Small UI pieces ─────────────────────────── */
function Tip({ text, children, w = 240, block }) {
  const ref = useRef(null); const [pos, setPos] = useState(null);
  const show = () => { if (!ref.current) return; const r = ref.current.getBoundingClientRect(); const x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)); const below = r.bottom + 160 < window.innerHeight; setPos({ x, y: below ? r.bottom + 6 : r.top - 6, below }); };
  return (
    <span ref={ref} tabIndex={children ? undefined : 0} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={(e) => e.target === e.currentTarget && show()} onBlur={() => setPos(null)} className={`${block ? "flex w-full" : "inline-flex items-center"} outline-none`}>
      {children || <span className="ml-1.5 w-4 h-4 rounded-full border border-slate-500 text-[10px] leading-none flex items-center justify-center text-slate-400 hover:text-white hover:border-white cursor-help">i</span>}
      {pos && (
        <span style={{ position: "fixed", left: pos.x, top: pos.y, width: w, transform: pos.below ? "none" : "translateY(-100%)", zIndex: 60 }}
          className="pointer-events-none whitespace-normal rounded-md border border-slate-600 bg-[#111b20] px-3 py-2 text-[11px] leading-relaxed text-slate-300 font-sans shadow-xl">{text}</span>
      )}
    </span>
  );
}
function RulesText({ goalBase, target }) {
  return (
    <>
      <b className="text-white">Match.</b> First to {target} goal{target > 1 ? "s" : ""}. After each goal the team that conceded kicks off and the stage count restarts.<br /><br />
      <b className="text-white">Kickoff.</b> Each player blindly places their two footballers in their own half (teammate included). The kicking team's player 1 puts its taker on the centre spot; defenders can't start next to it.<br /><br />
      <b className="text-white">Sudden Opening.</b> The goal stays {goalBase} tiles wide all match. Stage 3+: Pass Magnet (passes next to a teammate snap to them). Stage 5+: Long-Shot Boost (6-tile shots; only a defender on the target tile saves).<br /><br />
      <b className="text-white">Keeper dive.</b> A shot from 4+ tiles out is also saved by a defender standing next to the target tile (DIVING SAVE!).<br /><br /><b className="text-white">Half line.</b> You can only shoot from the opponent's half.<br /><br />
      <b className="text-white">Touchline camera.</b> Once per point each team may look at one opponent footballer's Step 1 — only if that opponent's player has already planned this stage. Teams alternate who plans first every stage.<br /><br /><b className="text-white">Save protection.</b> A player who saves a shot can't be tackled on the next step (🛡).<br /><br /><b className="text-white">Loose ball.</b> If footballers from both teams step onto a loose ball together, the team whose half it is in gets it (FIRST TO IT!).<br /><br /><b className="text-white">Tackle vs pass/shot on the same step.</b> Whoever's half the ball carrier's tile is in wins: in the carrier's own half the ball gets away first (PASSED FIRST!); in the tackler's half the tackle wins.
    </>
  );
}
function Seg({ options, value, onPick, disabled, isOff, fmt }) {
  return (
    <div className="flex rounded overflow-hidden border border-slate-700">
      {options.map((o) => (
        <button key={String(o)} onClick={() => onPick(o)} disabled={disabled || isOff?.(o)}
          className={`min-w-[28px] h-7 px-1.5 text-[12px] font-bold disabled:opacity-30 ${o === value ? "bg-white text-[#0B1215]" : "text-slate-400 hover:text-white"}`}>{fmt ? fmt(o) : o}</button>
      ))}
    </div>
  );
}
function Row({ label, tip, children }) {
  return (
    <div className="flex items-center justify-between py-2 border-t border-slate-800 first:border-t-0">
      <span className="flex items-center text-[12px] text-slate-300">{label}{tip && <Tip text={tip} />}</span>{children}
    </div>
  );
}
function HomeScreen({ onStart }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0B1215]">
      <div className="absolute inset-0 opacity-[.05]" style={{ backgroundImage: "repeating-linear-gradient(45deg,#fff 0 2px,transparent 2px 22px)" }} />
      <div className="bp-rise relative text-center px-8">
        <div className="text-6xl font-black tracking-[0.25em] text-white">BLIND<span className="text-[#FACC15]">·</span>PITCH</div>
        <div className="mt-3 text-sm text-slate-400">2v2 football where every plan is sealed until kickoff.</div>
        <button autoFocus onClick={onStart} className="mt-10 px-14 py-4 rounded-lg bg-white text-[#0B1215] text-lg font-black tracking-[0.2em] hover:bg-slate-200">START</button>
      </div>
    </div>
  );
}
function SetupScreen({ slots, setSlots, steps, setSteps, goalBase, setGoalBase, target, setTarget, placeOn, setPlaceOn, thinkSec, setThinkSec, aiStyle, setAiStyle, sync, setSync, seed, setSeed, seedPinned, setSeedPinned, onBack, onKickOff }) {
  const anyAI = CTRLS.some((c) => slots[c] === "ai"), allAI = CTRLS.every((c) => slots[c] === "ai");
  return (
    <div className="absolute inset-0 z-40 flex bg-[#0B1215] overflow-y-auto p-6">
      <div className="bp-rise m-auto w-[900px] rounded-xl border border-slate-600 bg-[#0F181C] p-5 shadow-2xl whitespace-normal">
        <div className="flex items-baseline">
          <span className="text-xl font-black tracking-[0.15em] text-white">MATCH SETUP</span>
          <span className="ml-3 text-[11px] text-slate-500">locked once the match starts</span>
        </div>
        <div className="text-[10px] text-slate-500 mt-4 mb-1.5">PLAYERS</div>
        <div className="grid grid-cols-4 gap-1.5">{CTRLS.map((c) => <SlotToggle key={c} c={c} v={slots[c]} onSet={(v) => setSlots((x) => ({ ...x, [c]: v }))} />)}</div>
        <div className="text-[10px] text-slate-500 mt-1.5">Player 1 runs the two forwards; player 2 runs the defender and the keeper.{allAI ? " All four AI: the match plays itself — pause, rewind and speed are on the pitch." : ""}</div>
        <div className="grid grid-cols-2 gap-8 mt-4">
        <div>
        <div className="text-[10px] text-slate-500">RULES</div>
        <Row label="Steps per stage" tip="How many steps each player plans per stage."><Seg options={[1, 2, 3, 4, 5]} value={steps} onPick={setSteps} /></Row>
        <Row label="Goal size" tip="Goal width in tiles for the whole match."><Seg options={[2, 4]} value={goalBase} onPick={setGoalBase} /></Row>
        <Row label="Goals to win" tip="First team to this many goals wins the match."><Seg options={[1, 2, 3, 4, 5]} value={target} onPick={setTarget} /></Row>
        <Row label="Kickoff placement" tip="On: every kickoff starts with each player blindly placing their footballers in their own half. Off: fixed formation."><Seg options={[true, false]} value={placeOn} onPick={setPlaceOn} fmt={(v) => (v ? "ON" : "OFF")} /></Row>
        </div>
        <div>
        {anyAI ? <>
          <div className="text-[10px] text-slate-500">AI</div>
          <Row label="Think time" tip="Time budget per AI turn. The AI samples hundreds of its own plans against hundreds of guesses at the opponents' plans, keeps the best by successive halving, then picks from the game-theoretic mix. 0.5s makes AI-vs-AI matches fast to watch."><Seg options={[0.5, 2, 5]} value={thinkSec} onPick={setThinkSec} fmt={(v) => `${v}s`} /></Row>
          <Row label="AI teammates" tip="Applies when both players on a team are AI. Independent: each has its own style — an attacking style plus a defending style. Synced: player 2 copies player 1's style (its selector is greyed out).">
            <Seg options={[false, true]} value={sync} onPick={setSync} fmt={(v) => (v ? "SYNCED" : "INDEPENDENT")} />
          </Row>
          {CTRLS.filter((c) => slots[c] === "ai").map((c) => {
            const lead = `${c[0]}1`, follows = sync && c[1] === "2" && slots[lead] === "ai";
            return (
              <Row key={c} label={<span className="whitespace-nowrap" style={{ color: COL[c[0]], opacity: follows ? 0.5 : 1 }}>{NAME[c]} style <span className="text-slate-500">· {c[1] === "1" ? "attack" : "defence"}</span></span>}
                tip={follows ? `Synced: copies ${NAME[lead]}. Switch AI teammates to Independent to set it separately.` : <>The style this AI keeps for the whole match. Random: picked once at kickoff, every style equally likely.<br /><br /><b className="text-white">Balanced</b> — no preference. <b className="text-white">Tiki-taka</b> — passes constantly, in long chains. <b className="text-white">Long ball</b> — goes forward fast with long passes. <b className="text-white">High press</b> — high line, hunts the ball in your half. <b className="text-white">Low block + counter</b> — sits deep and compact. <b className="text-white">Wing play</b> — attacks down the flanks.</>}>
                {follows ? (
                  <select disabled value="follow" className="h-7 w-[170px] rounded border border-slate-800 bg-[#0B1215] text-[11px] text-slate-500 px-1 opacity-60 cursor-not-allowed">
                    <option value="follow">= {NAME[lead]}</option>
                  </select>
                ) : (
                  <select value={aiStyle[c]} onChange={(e) => setAiStyle((x) => ({ ...x, [c]: e.target.value }))} className="h-7 w-[170px] rounded border border-slate-700 bg-[#0B1215] text-[11px] text-slate-200 px-1">
                    <option value="random">Random</option>
                    {STYLE_KEYS.map((k) => <option key={k} value={k}>{STYLE_NAMES[k]}</option>)}
                  </select>
                )}
              </Row>
            );
          })}
          <Row label="Match seed" tip="All AI randomness (Random styles included) comes from this seed, so the same seed, setup and human moves reproduce a match exactly — as long as no AI turn hits its think-time limit, which depends on machine speed. Type a seed to keep it for rematches; ↻ draws a fresh one.">
            <span className="flex items-center gap-1">
              <input value={seed} onChange={(e) => { setSeed(parseInt(e.target.value.replace(/\D/g, "") || "0", 10)); setSeedPinned(true); }} className="w-[80px] h-7 rounded border border-slate-700 bg-[#0B1215] text-[12px] text-slate-200 px-1.5 tabular-nums" />
              <button onClick={() => { setSeed(newSeed()); setSeedPinned(false); }} className="w-7 h-7 rounded border border-slate-700 text-slate-300 hover:text-white">↻</button>
              {seedPinned && <span title="Pinned: rematches reuse this seed" className="text-[10px] text-[#FACC15]">PIN</span>}
            </span>
          </Row>
        </> : <div className="text-[11px] text-slate-500 mt-6">No AI players in this match.</div>}
        </div>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-5">
          <button onClick={onBack} className="py-3 rounded border border-slate-600 text-slate-300 hover:text-white">← Back</button>
          <button autoFocus onClick={onKickOff} className="col-span-2 py-3 rounded bg-white text-[#0B1215] font-black tracking-[0.2em] hover:bg-slate-200">KICK OFF</button>
        </div>
      </div>
    </div>
  );
}
function MatchInfo({ slots, steps, goalBase, target, placeOn, thinkSec, sync, seed, styleView, aiThreads }) {
  const anyAI = CTRLS.some((c) => slots[c] === "ai");
  return (
    <>
      <b className="text-white">This match</b> (set before kickoff, locked until it ends)<br />
      {CTRLS.map((c) => <span key={c}><span style={{ color: COL[c[0]] }}>{NAME[c]}</span> · {slots[c] === "ai" ? `AI · ${STYLE_NAMES[styleView[c]] || "—"}` : "human"}<br /></span>)}
      {steps} steps per stage · goal {goalBase} · first to {target} · kickoff placement {placeOn ? "on" : "off"}
      {anyAI && <><br />AI think time {thinkSec}s · AI teammates {sync ? "synced" : "independent"} · seed {seed}<br />AI threads on this device: {aiThreads}{aiThreads > 1 ? " (same plans as 1 thread, just faster)" : ""}</>}
    </>
  );
}
const Pill = ({ label, children }) => (
  <div className="flex items-center h-9 px-2.5 rounded border border-slate-700 bg-white/[.03]"><span className="text-[10px] text-slate-500 mr-2 uppercase">{label}</span>{children}</div>
);
const Card = ({ children, className = "" }) => <div className={`rounded-lg border border-slate-700 bg-[#0F181C] px-3 py-2.5 ${className}`}>{children}</div>;
function SlotToggle({ c, v, onSet, disabled }) {
  const col = COL[c[0]];
  return (
    <div className="flex items-center h-7 rounded border overflow-hidden text-[10px] font-bold" style={{ borderColor: `${col}70` }}>
      <span className="px-1.5 flex-1" style={{ color: col }}>{NAME[c]}</span>
      {["human", "ai"].map((opt) => (
        <button key={opt} disabled={disabled} onClick={() => onSet(opt)} className="px-1.5 h-full disabled:opacity-50"
          style={v === opt ? { background: col, color: "#0B1215" } : { color: "#64748B" }}>{opt === "human" ? "HUMAN" : "AI"}</button>
      ))}
    </div>
  );
}

/* ─────────────────────────── Pitch art ─────────────────────────── */
function Turf({ goalRows }) {
  const tiles = [];
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) tiles.push(<rect key={`${c}-${r}`} x={c * TILE} y={r * TILE} width={TILE} height={TILE} fill={(c + r) % 2 ? "#1B4330" : "#163828"} />);
  const W = COLS * TILE, H = ROWS * TILE, line = "rgba(255,255,255,.45)";
  const goal = (side) => {
    const x = side === "L" ? 0 : (COLS - 1) * TILE, shooter = side === "L" ? "B" : "A", nx = side === "L" ? -44 : W;
    const y0 = goalRows[0] * TILE, h = goalRows.length * TILE;
    return (
      <g key={side}>
        <rect x={nx} y={y0} width="44" height={h} fill="rgba(255,255,255,.05)" stroke="#fff" strokeWidth="3" />
        {Array.from({ length: 7 }, (_, i) => <line key={i} x1={nx} x2={nx + 44} y1={y0 + (h / 7) * (i + 1)} y2={y0 + (h / 7) * (i + 1)} stroke="rgba(255,255,255,.15)" />)}
        <rect x={x + 4} y={y0 + 4} width={TILE - 8} height={h - 8} rx="6" fill="rgba(250,204,21,.09)" stroke={COL.gold} strokeWidth="3" strokeDasharray="10 6" />
        <text x={nx + 22} y={y0 + h / 2 + 8} textAnchor="middle" fontSize="22" fill={COL[shooter]} opacity=".85">{side === "L" ? "◀" : "▶"}</text>
      </g>
    );
  };
  return (
    <g>
      {tiles}
      <rect x="0" y="0" width={W} height={H} fill="none" stroke={line} strokeWidth="3" />
      <line x1={W / 2} y1="0" x2={W / 2} y2={H} stroke={line} strokeWidth="2.5" />
      <circle cx={W / 2} cy={H / 2} r="110" fill="none" stroke={line} strokeWidth="2.5" />
      <rect x="0" y="150" width="300" height="500" fill="none" stroke={line} strokeWidth="2.5" />
      <rect x={W - 300} y="150" width="300" height="500" fill="none" stroke={line} strokeWidth="2.5" />
      {goal("L")}{goal("R")}
    </g>
  );
}

function GhostPlan({ id, start, steps, selected, selStep }) {
  const n = steps.length, pts = [start]; for (let k = 1; k <= n; k++) pts.push(projected(start, steps, k));
  const col = COL[teamOf(id)], els = [];
  for (let k = 0; k < n; k++) {
    const a = steps[k], p = pts[k], q = pts[k + 1];
    if (a && (a.t === "move" || a.t === "tackle") && !eq(p, q)) {
      const mx = (cx(p[0]) + cx(q[0])) / 2, my = (cy(p[1]) + cy(q[1])) / 2, tk = a.t === "tackle", c2 = tk ? COL.rose : col;
      els.push(<g key={`m${k}`} opacity={selected ? 1 : 0.55}>
        <line x1={cx(p[0])} y1={cy(p[1])} x2={cx(q[0])} y2={cy(q[1])} stroke={c2} strokeWidth="4" strokeDasharray={tk ? "7 5" : "0"} />
        <circle cx={cx(q[0])} cy={cy(q[1])} r="20" fill="none" stroke={col} strokeWidth="2" strokeDasharray="4 4" opacity=".7" />
        <circle cx={mx} cy={my} r="12" fill="#0B1215" stroke={c2} strokeWidth="2" />
        <text x={mx} y={my + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill={c2}>{k + 1}</text>
      </g>);
    }
    if (a && (a.t === "pass" || a.t === "shoot")) {
      const tc = a.t === "shoot" ? COL.gold : "#fff", ex = cx(a.to[0]), ey = cy(a.to[1]);
      els.push(<g key={`p${k}`} opacity={selected ? 1 : 0.55}>
        <line x1={cx(p[0])} y1={cy(p[1])} x2={ex} y2={ey} stroke={tc} strokeWidth="3" strokeDasharray="10 7" />
        <circle cx={ex} cy={ey} r="15" fill="#0B1215" stroke={tc} strokeWidth="3" />
        <text x={ex} y={ey + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill={tc}>{k + 1}</text>
      </g>);
    }
  }
  const cur = pts[selStep];
  return <g style={{ pointerEvents: "none" }}>{els}{selected && <circle cx={cx(cur[0])} cy={cy(cur[1])} r="46" fill="none" stroke="#fff" strokeWidth="2.5" strokeDasharray="3 6" className="bp-pulse" />}</g>;
}

/* Teammate's locked Step 1 — the one step teammates are allowed to see. */
function MateStep1({ id, start, a }) {
  if (!a || a.t === "hold") return null;
  const col = COL[teamOf(id)], p = [cx(start[0]), cy(start[1])];
  let q, c2 = col;
  if (a.t === "move" || a.t === "tackle") { q = [cx(start[0] + a.d[0]), cy(start[1] + a.d[1])]; if (a.t === "tackle") c2 = COL.rose; }
  else { q = [cx(a.to[0]), cy(a.to[1])]; c2 = a.t === "shoot" ? COL.gold : "#fff"; }
  return (
    <g style={{ pointerEvents: "none" }} opacity=".85">
      <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={c2} strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" />
      <circle cx={q[0]} cy={q[1]} r="16" fill="none" stroke={c2} strokeWidth="2.5" strokeDasharray="2 5" />
      <text x={q[0]} y={q[1] + 5} textAnchor="middle" fontSize="13" fontWeight="800" fill={c2}>1</text>
    </g>
  );
}

function Ping({ p, mine }) {
  const col = COL[p.from[0]], x = cx(p.c), y = cy(p.r);
  return (
    <g style={{ pointerEvents: "none" }}>
      <circle cx={x} cy={y} r="38" fill="none" stroke={col} strokeWidth="3" opacity={mine ? 0.5 : 0.95} className="bp-pulse" />
      <circle cx={x} cy={y} r="8" fill={col} opacity={mine ? 0.6 : 1} />
      <g transform={`translate(${x + 30},${y - 30})`}>
        <circle r="13" fill="#0B1215" stroke={col} strokeWidth="2" />
        <text y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill={col}>{p.step}</text>
      </g>
    </g>
  );
}

/* ─────────────────────────── Overlays & side panels ─────────────────────────── */
function ThinkBanner({ think, thinkSec, paused }) {
  const col = COL[think.ctrl[0]], pct = Math.round(Math.min(1, think.progress) * 100);
  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-2 rounded-lg border border-slate-600 bg-[#0B1215]/95 shadow-xl" style={{ pointerEvents: "none" }}>
      <span className="bp-spin inline-block w-4 h-4 rounded-full border-2 border-slate-700" style={{ borderTopColor: col }} />
      <span className="text-[13px] font-black" style={{ color: col }}>{NAME[think.ctrl]}</span>
      <span className="text-[12px] text-slate-300">{paused ? "paused" : "thinking"}</span>
      <span className="text-[11px] text-slate-500">{STYLE_NAMES[think.style] || ""} · {thinkSec}s</span>
      <span className="w-[120px] h-1.5 rounded-full bg-slate-800 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${pct}%`, background: col, transition: "width 120ms linear" }} /></span>
      <span className="text-[11px] text-slate-500 tabular-nums w-8 text-right">{pct}%</span>
    </div>
  );
}
function BarBtn({ onClick, disabled, title, children, wide }) {
  return <Tip w={200} text={title}><button onClick={onClick} disabled={disabled} aria-label={title} className={`${wide ? "px-2" : "w-7"} h-7 rounded bg-white/10 hover:bg-white/20 disabled:opacity-25 disabled:pointer-events-none text-[12px] font-bold tracking-normal`}>{children}</button></Tip>;
}
const PHASE_LABEL = { think: "AI PLANNING", ready: "READY", post: "STAGE DONE", goal: "GOAL", over: "FULL TIME", reveal: "KICKOFF", play: "LIVE" };
function ControlBar({ view, src, phase, speed, setSpeed, mainPlaying, canRewind, onPrevStage, onStepBack, onToggle, onStepFwd, onLive }) {
  const label = src ? `${view ? "REPLAY · " : ""}STAGE ${src.e.stage} · ${src.sub === "pre" ? "START" : `STEP ${src.i + 1}/${src.e.steps}`}` : PHASE_LABEL[phase] || "";
  return (
    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 pl-1 pr-1 py-1 rounded border bg-[#0B1215]/95 text-white shadow-xl" style={{ borderColor: view ? COL.gold : "rgba(255,255,255,.25)" }}>
      <BarBtn onClick={onPrevStage} disabled={!canRewind} title="Go back to the start of this stage. Press again to go back one more stage.">⏮</BarBtn>
      <BarBtn onClick={onStepBack} disabled={!canRewind} title="Go back one step (← key).">◀</BarBtn>
      <BarBtn onClick={onToggle} title={mainPlaying ? "Pause the replay and the AI's thinking (Space)." : "Carry on playing (Space)."}>{mainPlaying ? "❚❚" : "▶"}</BarBtn>
      <BarBtn onClick={onStepFwd} disabled={!view} title="Go forward one step (→ key).">▶|</BarBtn>
      <BarBtn onClick={onLive} disabled={!view} title="Stop rewinding and jump back to the current moment." wide>LIVE</BarBtn>
      <span className={`mx-2 text-[12px] font-bold tracking-[0.15em] whitespace-nowrap ${view ? "text-[#FACC15]" : ""}`}>{label}</span>
      <div className="flex rounded overflow-hidden border border-slate-700">
        {[1, 2, 4].map((v) => <Tip key={v} w={180} text={`Play steps at ${v}× speed.`}><button onClick={() => setSpeed(v)} className={`w-8 h-7 text-[11px] font-bold ${v === speed ? "bg-white text-[#0B1215]" : "text-slate-400 hover:text-white"}`}>{v}×</button></Tip>)}
      </div>
    </div>
  );
}
function AutoCard({ styleView, sync, paused }) {
  return (
    <Card className="!py-2">
      <div className="flex items-center">
        <span className="text-[12px] font-black text-emerald-400 tracking-wider">AI vs AI</span>
        <span className="ml-2 text-[10px] text-slate-500">{paused ? "paused" : "auto-advancing"} · {sync ? "synced teams" : "independent styles"}</span>
        <Tip w={280} text={<>All four players are AI, so the match plays itself — no clicks needed.<br /><br />Bar on the pitch: ❚❚ pauses everything (including the AI's thinking). ⏮ and ◀ rewind, as far back as the first stage. ▶| steps forward. LIVE returns to the current moment. 1×/2×/4× sets the playback speed.<br /><br />Each AI keeps its style for the whole match. For quicker matches, choose 0.5s think time in Match setup.</>} />
      </div>
      <div className="mt-1.5 space-y-0.5 text-[11px]">
        {CTRLS.map((c) => (
          <div key={c} className="flex items-center whitespace-nowrap"><span className="w-[72px] font-bold" style={{ color: COL[c[0]] }}>{NAME[c]}</span><span className="w-[64px] text-slate-500">{c[1] === "1" ? "attack" : "defence"}</span><span className="text-slate-200">{STYLE_NAMES[styleView[c]] || "—"}</span></div>
        ))}
      </div>
    </Card>
  );
}
function QueueList({ order, queue, slots, thinking }) {
  return (
    <div className="mt-2 space-y-1.5">
      {order.map((c) => {
        const done = !queue.includes(c), now = c === thinking;
        return (
          <div key={c} className="flex items-center gap-2 text-[12px]">
            <span className="w-4 text-center">{done ? "✓" : now ? <span className="bp-spin inline-block w-3 h-3 rounded-full border-2 border-slate-600" style={{ borderTopColor: COL[c[0]] }} /> : "·"}</span>
            <span className="font-bold" style={{ color: COL[c[0]] }}>{NAME[c]}</span>
            <span className="text-slate-500">{slots[c] === "ai" ? "AI" : "human"}{done ? " · locked" : now ? " · thinking" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}
function PlacePanel({ active, place, isTaker, takerOk, onLock, onSel, queueLeft }) {
  const col = COL[active[0]], ids = unitsOf(active), kicking = active[0] === place.kick;
  return (
    <>
      <Card className="!py-2">
        <div className="flex items-center">
          <span className="text-base font-black" style={{ color: col }}>{NAME[active]}</span>
          <span className="ml-2 text-[11px] text-slate-500">kickoff placement</span>
          <Tip w={290} text={<>Choose where your two footballers start. Click one of them, then any dotted tile in your half.<br /><br />Nobody sees anyone else's choice — not even your teammate. If you both pick the same tile, the player who placed later is moved to the nearest free tile.<br /><br />{kicking ? "Your team kicks off: one of your footballers must start on the gold centre spot." : "The other team kicks off, so you can't start inside the red box around the centre spot."}</>} />
          <span className="ml-auto text-[10px] text-slate-500">{queueLeft > 0 ? `${queueLeft} to place after you` : "last to place"}</span>
        </div>
      </Card>
      <Card>
        <div className="text-[10px] text-slate-500 mb-1.5">{TEAM[place.kick]} KICKS OFF</div>
        {ids.map((id) => (
          <button key={id} onClick={() => onSel(id)} className={`w-full flex items-center justify-between px-2 py-2 mb-1 rounded border text-[12px] ${place.sel === id ? "bg-white/10" : ""}`} style={{ borderColor: place.sel === id ? "#fff" : "#334155" }}>
            <span className="font-bold" style={{ color: col }}>#{id} <span className="text-slate-400 font-normal">{ROLE_NAME[ROLE[id]]}</span></span>
            <span className="text-slate-400 tabular-nums">{eq(place.draft[id], CENTRE_SPOT[place.kick]) && kicking ? "taker · centre spot" : `col ${place.draft[id][0] + 1}, row ${place.draft[id][1] + 1}`}</span>
          </button>
        ))}
        {isTaker && <div className={`mt-1 text-[11px] ${takerOk ? "text-emerald-400" : "text-[#FACC15]"}`}>{takerOk ? "✓ Taker on the centre spot." : "Put one footballer on the gold centre spot — that one takes the kickoff."}</div>}
      </Card>
      <div className="mt-auto">
        <Tip block w={240} text={takerOk ? "Confirm where your footballers start. Nobody sees it until everyone has placed. [key Enter]" : "Put your kick-off taker on the gold centre spot first."}><button onClick={onLock} disabled={!takerOk} className="w-full py-3 rounded font-black tracking-wider text-[#0B1215] hover:brightness-110 disabled:opacity-40 disabled:pointer-events-none" style={{ background: col }}>LOCK PLACEMENT</button></Tip>
      </div>
    </>
  );
}
function RevealPanel({ place, onStart, auto }) {
  const { bumps, taker } = place.result;
  return (
    <>
      <Card className="flex-1 min-h-0">
        <div className="text-[11px] text-slate-500">Kickoff · positions revealed</div>
        <div className="text-lg font-black text-white">{TEAM[place.kick]} kicks off <span className="text-[13px] text-slate-400 font-normal">· #{taker} takes it</span></div>
        <div className="mt-2 text-[12px] text-slate-300">
          {bumps.length ? bumps.map((b, i) => <div key={i} className="mt-1"><span className="font-bold" style={{ color: COL[teamOf(b.id)] }}>#{b.id}</span> bumped from col {b.from[0] + 1}, row {b.from[1] + 1} to col {b.to[0] + 1}, row {b.to[1] + 1} <span className="text-slate-500">(tile taken or not allowed)</span></div>) : <span className="text-slate-500">No clashes — everyone starts where they chose.</span>}
        </div>
      </Card>
      <Tip block w={220} text="Begin planning Stage 1 from these positions. [key Enter]"><button autoFocus onClick={onStart} className="w-full py-3 rounded bg-white text-[#0B1215] font-black tracking-wider hover:bg-slate-200">{auto ? "START NOW · STAGE 1" : "START · STAGE 1"}</button></Tip>
    </>
  );
}
function PlanPanel({ canCam, camUsed, camAny, active, mate, matePlan, slots, game, steps, draft, sel, tool, pickTool, pickCell, selectUnit, clearStep, autoFill, lock, queue, canShoot, styleView, pingCount, matePings, clearPings }) {
  const team = active[0], col = COL[team], ids = unitsOf(active), mateIds = unitsOf(mate);
  const carrier = game.state.ball.carrier;
  const grid = { gridTemplateColumns: `52px repeat(${steps}, minmax(0,1fr))` };
  const can = (t) => (t !== "shoot" || canShoot) && (t !== "camera" || canCam);
  const mateDesc = `${NAME[mate]}${slots[mate] === "ai" ? ` (AI${styleView[mate] ? ` · ${STYLE_NAMES[styleView[mate]]}` : ""})` : ""}`;
  return (
    <>
      <Card className="!py-2">
        <div className="flex items-center">
          <span className="text-base font-black" style={{ color: col }}>{NAME[active]}</span>
          <span className="ml-2 text-[11px] text-slate-500">planning</span>
          <Tip w={300} text={<><b className="text-white">How to plan</b><br />1. Click a box in the timeline to choose a footballer and a step.<br />2. Pick an action below.<br />3. Click one of the highlighted tiles on the pitch.<br />The next step is selected automatically and the action stays picked, so a run of moves is quick.<br /><br />Steps you leave blank mean "stand still".<br /><br />You can plan a pass or shot for a step before you have the ball. If you don't have it at that step, nothing happens (<b className="text-white">NO BALL!</b>).<br /><br />Your teammate only sees your Step 1 and your pings — never the rest of your plan.<br /><br /><b className="text-white">Keys</b> — 1–5 choose step · Tab other footballer · M move · P pass · S shoot · T tackle · H hold · G ping · V camera · Del clear step · F auto-fill · Enter lock · Esc cancel action.</>} />
          <span className="ml-auto text-[10px] text-slate-500">{queue.length > 1 ? `${queue.length - 1} to plan after you` : "last to plan"}</span>
        </div>
      </Card>

      <Card>
        <div className="grid gap-1 text-center" style={grid}>
          <span />
          {Array.from({ length: steps }, (_, k) => <span key={k} className={`text-[10px] ${sel.step === k ? "text-white" : "text-slate-500"}`}>{k + 1}</span>)}
          {ids.map((id) => (
            <React.Fragment key={id}>
              <button onClick={() => selectUnit(id)} className="text-left text-[13px] font-bold self-center" style={{ color: sel.unit === id ? "#fff" : col }}>
                #{id}{carrier === id && <span className="text-[#FACC15]"> ●</span>}
              </button>
              {draft[id]?.map((a, k) => {
                const on = sel.unit === id && sel.step === k;
                return (
                  <button key={k} onClick={() => pickCell(id, k)}
                    className={`h-9 rounded border text-[15px] font-bold ${on ? "bg-white/15" : "bg-[#0B1215]"} ${a ? "text-white" : "text-slate-600"}`}
                    style={{ borderColor: on ? "#fff" : a?.t === "shoot" ? COL.gold : a?.t === "tackle" ? COL.rose : "#334155" }}>{iconOf(a)}</button>
                );
              })}
            </React.Fragment>
          ))}
        </div>
        <div className="flex items-center mt-2 pt-2 border-t border-slate-800 text-[11px] text-slate-400">
          <span className="text-slate-500 mr-1.5">Teammate</span>
          <span style={{ color: col }}>{mateDesc}</span>
          <span className="ml-auto pl-2 whitespace-nowrap">
            {matePlan ? <>step 1: {mateIds.map((id) => <span key={id} className="ml-1.5">#{id} <span className="text-white">{iconOf(matePlan[id]?.[0])}</span></span>)}</> : <span className="text-slate-500">plans after you</span>}
            {matePings > 0 && <span className="ml-2">· {matePings} ping{matePings > 1 ? "s" : ""}</span>}
          </span>
          <Tip w={260} text="Teammates can't see each other's plans — only Step 1 (shown here and as a dotted line on the pitch) and pings. Who plans first swaps every stage, so you see your teammate's opening move every other stage. An AI teammate pings the tile it plans to pass to or shoot from." />
        </div>
      </Card>

      <Card>
        <div className="grid grid-cols-7 gap-1">
          {TOOLS.map((t) => (
            <Tip key={t.t} w={240} text={<><b className="text-white">{t.label}</b> <span className="text-[#FACC15]">[key {t.key}]</span><br />{t.tip}{!can(t.t) && <><br /><span className="text-rose-300">{t.t === "shoot" ? "Not available here: no goal tile is in range from this footballer's tile at this step." : camUsed ? "Not available: your team has used its camera this point." : "Not available: no opponent has planned yet this stage."}</span></>}</>}>
              <button disabled={!can(t.t)} onClick={() => pickTool(t.t)}
                className={`w-[44px] rounded border py-1.5 text-center disabled:opacity-25 disabled:pointer-events-none ${tool === t.t ? "text-[#0B1215]" : "text-slate-200 bg-[#0B1215]"}`}
                style={tool === t.t ? { background: t.t === "shoot" ? COL.gold : t.t === "tackle" ? COL.rose : t.t === "ping" ? col : "#fff", borderColor: "transparent" } : { borderColor: "#334155" }}>
                <div className="text-lg leading-none">{t.icon}</div><div className="text-[9px] mt-1">{t.label}</div>
              </button>
            </Tip>
          ))}
        </div>
        <div className="flex items-center justify-between mt-2 text-[10px] text-slate-500">
          <span>{tool === "camera" ? "📷 click an opponent footballer" : <>#{sel.unit} · step {sel.step + 1}{tool ? ` · ${tool === "ping" ? "click any tile" : "pick a tile"}` : " · pick an action"}</>}</span>
          <span>pings {pingCount}/{MAX_PINGS}{pingCount > 0 && <button onClick={clearPings} className="ml-1.5 text-slate-400 hover:text-white underline">clear</button>}</span>
        </div>
      </Card>

      <div className="flex items-center text-[11px] text-slate-400 px-1">📷 Camera: {camUsed ? "used this point" : canCam ? <span className="ml-1 text-emerald-400">ready — press V, then click an opponent</span> : camAny ? "ready" : "ready, but the opponents plan after you this stage"}
        <Tip w={260} text="Your team gets one camera look per point (between goals). It shows one opponent footballer's Step 1, and only works on opponents whose player has already planned this stage. Your teammate sees what you saw." />
      </div>
      <div className="mt-auto grid grid-cols-2 gap-2">
        <Tip block w={220} text="Empty the selected box (that footballer stands still on that step). [key Del]"><button onClick={clearStep} className="w-full py-2 rounded border border-slate-600 text-[12px] text-slate-300 hover:text-white">Clear step</button></Tip>
        <Tip block w={240} text="Let the computer fill every empty box with a sensible Balanced-style plan. Boxes you already set are kept. [key F]"><button onClick={autoFill} className="w-full py-2 rounded border border-slate-600 text-[12px] text-slate-300 hover:text-white">Auto-fill rest</button></Tip>
        <div className="col-span-2"><Tip block w={240} text="Submit your plan. You can't change it afterwards. Blank boxes stay as 'stand still'. [key Enter]"><button onClick={lock} className="w-full py-3 rounded font-black tracking-wider text-[#0B1215] hover:brightness-110" style={{ background: col }}>
          LOCK {steps} STEP{steps > 1 ? "S" : ""}
        </button></Tip></div>
      </div>
    </>
  );
}

function PostPanel({ pb, stage, goalBase, onReplay, onNext, nextLabel, over }) {
  const nr = rules(stage + 1, goalBase), cr = rules(stage, goalBase), escal = !over && nr.tier > cr.tier;
  return (
    <>
      <Card className="flex-1 min-h-0 overflow-hidden">
        <div className="text-[11px] text-slate-500">Stage {pb.stage} result</div>
        <div className="text-lg font-black text-white">{pb.goal ? `GOAL · ${TEAM[pb.goal.team]}` : "No goal"}</div>
        {pb.cams?.length > 0 && <div className="mt-1 text-[11px] text-slate-400">{pb.cams.map((x, i) => <span key={i} className="mr-2">📷 <span style={{ color: COL[x.team] }}>{TEAM[x.team]}</span> watched #{x.id}</span>)}</div>}
        <EventLog frames={pb.frames} />
      </Card>
      {escal && (
        <div className="rounded-lg border px-3 py-2 flex items-center" style={{ borderColor: `${COL.gold}88`, background: `${COL.gold}10` }}>
          <span className="text-[12px] font-bold text-[#FACC15]">Next stage: {nr.magnet && !cr.magnet ? "Pass Magnet on" : "Long-Shot Boost on"}</span>
          <Tip text="The longer a point goes on, the easier passing and shooting get (Stage 3: Pass Magnet, Stage 5: Long-Shot Boost), so every point eventually ends in a goal. The goal itself never changes size." />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Tip block w={220} text="Watch this stage again from its first step."><button onClick={onReplay} className="w-full py-2.5 rounded border border-slate-500 text-slate-200 hover:text-white">Replay stage</button></Tip>
        <Tip block w={220} text={over ? "Back to match setup." : "Go on to planning the next stage. [key Enter]"}><button onClick={onNext} className="w-full py-2.5 rounded bg-white text-[#0B1215] font-bold hover:bg-slate-200">{nextLabel}</button></Tip>
      </div>
    </>
  );
}

function EventLog({ frames }) {
  return (
    <div className="mt-2 space-y-1.5 text-[12px]">
      {frames.map((f, k) => {
        const ev = f.events.filter((e) => e.text);
        return (
          <div key={k} className="flex gap-2">
            <span className="text-slate-500 w-5 shrink-0 tabular-nums">{k + 1}</span>
            <span className="flex flex-wrap gap-1">
              {ev.length ? ev.map((e, i) => (
                <span key={i} className="px-1.5 rounded border text-[11px] font-bold" style={{ color: tagColor(e.type), borderColor: `${tagColor(e.type)}55` }}>
                  {e.text}{e.id ? ` #${e.id}` : ""}{e.recv ? `→#${e.recv}` : ""}{e.by ? ` by #${e.by}` : ""}
                </span>
              )) : <span className="text-slate-600">—</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
