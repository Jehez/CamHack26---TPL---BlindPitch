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
