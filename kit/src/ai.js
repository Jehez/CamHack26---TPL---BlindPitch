/* ═══════════════════════ Blind Pitch v4 — AI: styles, evaluation, Monte Carlo planner ═══════════════════════
   Everything here is deterministic given a seed. The game and the training kit use this same file. */
import {
  COLS, ROWS, STEPS, CTRLS, UNITS, unitsOf, teamOf, attackCol, dirOf, rules, inOwnHalf, HALF_COL, DIVE_RANGE,
  cheb, eq, inB, line, DIRS, legalTargets, resolveStage, HOLD, ROLE, clampC, CENTRE_SPOT, TAKER_CTRL, legalPlacement, placementTiles, resolvePlacements, kickoff,
} from "./core.js";

/* ─────────── Parameters (the training kit rewrites this block; see kit/README.md) ─────────── */
/*AI_PARAMS_BEGIN*/
export const DEFAULT_AI_PARAMS = {
 "version": 25,
 "styles": {
  "balanced": {
   "L": 2.5,
   "bFwd": 0.8,
   "lRisk": 1,
   "r": 0.15,
   "dShot": 5,
   "w": 0.5,
   "h": 3,
   "np": 1,
   "zp": 11,
   "pt": 0.55,
   "f": 0.5,
   "alpha": 0.45,
   "g": 0,
   "beta": 1.5,
   "lS": 0,
   "pf": 0
  },
  "tiki": {
   "L": 1.6751,
   "bFwd": 0.3,
   "lRisk": 2,
   "r": 0.6,
   "dShot": 4.239,
   "w": 0.5,
   "h": 4,
   "np": 1,
   "zp": 6,
   "pt": 0.5,
   "f": 0.3,
   "alpha": 0.2,
   "g": 0,
   "beta": 3,
   "lS": 0.5,
   "pf": 0.8
  },
  "long": {
   "L": 2.5608,
   "bFwd": 1.2,
   "lRisk": 0.6,
   "r": 0.1,
   "dShot": 6,
   "w": 0.6,
   "h": 3,
   "np": 1,
   "zp": 8,
   "pt": 0.6,
   "f": 0.9,
   "alpha": 0.5,
   "g": 0,
   "beta": 1.5,
   "lS": 0.5,
   "pf": -0.2
  },
  "press": {
   "L": 2.5,
   "bFwd": 0.9,
   "lRisk": 1,
   "r": 0.2,
   "dShot": 4,
   "w": 0.5,
   "h": 5,
   "np": 3,
   "zp": 11,
   "pt": 0.9,
   "f": 0.8,
   "alpha": 0.4,
   "g": 1.5,
   "beta": 1.1865,
   "lS": 0.7,
   "pf": 0
  },
  "block": {
   "L": 3,
   "bFwd": 1,
   "lRisk": 1.2,
   "r": 0.1,
   "dShot": 4,
   "w": 0.3,
   "h": 1,
   "np": 1,
   "zp": 3,
   "pt": 0.6,
   "f": 0.4,
   "alpha": 0.3,
   "g": 0,
   "beta": 2,
   "lS": 0.5,
   "pf": 0
  },
  "wing": {
   "L": 2.5,
   "bFwd": 0.8,
   "lRisk": 1,
   "r": 0.3,
   "dShot": 4.6685,
   "w": 1,
   "h": 4,
   "np": 1,
   "zp": 8,
   "pt": 0.55,
   "f": 0.5,
   "alpha": 0.5,
   "g": 0,
   "beta": 1.5,
   "lS": 0.5,
   "pf": 0
  }
 },
 "styleSigmaFrac": 0.12,
 "eval": {
  "weights": {
   "poss": -0.0821,
   "xT": 1.703,
   "xG": 0.3455,
   "pressure": 0.1469,
   "loose": -0.0898,
   "cover": 0.0553,
   "boostXG": 0.1331
  },
  "xT": [
   [
    0.08198,
    0.08219,
    0.08288,
    0.08649,
    0.08649,
    0.08288,
    0.08219,
    0.08198
   ],
   [
    0.08565,
    0.08567,
    0.08326,
    0.08412,
    0.08412,
    0.08326,
    0.08567,
    0.08565
   ],
   [
    0.09686,
    0.09599,
    0.09397,
    0.09283,
    0.09283,
    0.09397,
    0.09599,
    0.09686
   ],
   [
    0.11987,
    0.11971,
    0.11861,
    0.1143,
    0.1143,
    0.11861,
    0.11971,
    0.11987
   ],
   [
    0.16014,
    0.16009,
    0.15697,
    0.15275,
    0.15275,
    0.15697,
    0.16009,
    0.16014
   ],
   [
    0.21301,
    0.21269,
    0.20699,
    0.20268,
    0.20268,
    0.20699,
    0.21269,
    0.21301
   ],
   [
    0.26791,
    0.26806,
    0.25653,
    0.24008,
    0.24008,
    0.25653,
    0.26806,
    0.26791
   ],
   [
    0.33435,
    0.34684,
    0.31817,
    0.28853,
    0.28853,
    0.31817,
    0.34684,
    0.33435
   ],
   [
    0.533,
    0.55502,
    0.47539,
    0.42283,
    0.42283,
    0.47539,
    0.55502,
    0.533
   ],
   [
    0.48176,
    0.53828,
    0.46367,
    0.38836,
    0.38836,
    0.46367,
    0.53828,
    0.48176
   ],
   [
    0.42708,
    0.45187,
    0.37546,
    0.29175,
    0.29175,
    0.37546,
    0.45187,
    0.42708
   ],
   [
    0.37195,
    0.41812,
    0.3943,
    0.38914,
    0.38914,
    0.3943,
    0.41812,
    0.37195
   ]
  ],
  "ball": {
   "win": 0.15,
   "loose": 0.03
  }
 },
 "mc": {
  "budgetMs": 5000,
  "N": 400,
  "M": 200,
  "M0": 8,
  "minSurvivors": 8,
  "rmIters": 2000,
  "diversity": 0
 }
};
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
