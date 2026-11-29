/* DIAGNOSTIC ONLY (v6): the game no longer uses a pair mix — styles are fixed per match, Random is uniform.
   Use this to see which attack × defence pairings beat which. Its pairPrior output is not applied to the game.
   Pair meta-game: teams with independent styles.
   A team type is (attack style, defence style): player 1 runs the forwards, player 2 the defender + keeper → 6 × 6 = 36 types.
   W[a][b] = P(type a beats type b), from mirrored seed pairs (same seed, sides swapped); draws (no goal in maxStages) count ½.
   Zero-sum payoff A = W − ½. Nash mix over the 36 types by regret matching (RM+, linear averaging); ε = max_a (A x̄)_a.
   pairPrior = λ·x̄ + (1−λ)/36. The game uses it to draw both AI teammates' styles jointly in Independent mode, and its
   row/column marginals for an AI whose teammate is human.   Output: out/meta_pairs.json

   node scripts/meta_pairs.mjs [--params params.json] [--n 400] [--lambda 0.3] [--iters 20000]
        [--planner gen|mc] [--N 80] [--M 40] [--goal 2] [--steps 5] [--threads <cores-1>] [--seed 4] */
import { parseArgs, loadParams, writeJSON, progress, runPool } from "./common.mjs";
import { STYLE_KEYS, STYLE_NAMES } from "../src/ai.js";

const A = parseArgs({ params: "params.json", n: 400, lambda: 0.3, iters: 20000, planner: "gen", N: 80, M: 40, goal: 2, steps: 5, threads: 0, seed: 4 });
const P = loadParams(A.params);
const K = STYLE_KEYS, T = K.flatMap((a) => K.map((d) => [a, d])), nT = T.length, name = ([a, d]) => `${a}|${d}`;
const mc = A.planner === "mc" ? { N: A.N, M: A.M } : undefined;
const styles = (blue, orange) => ({ A1: blue[0], A2: blue[1], B1: orange[0], B2: orange[1] });
const jobs = [], idx = [], half = Math.ceil(A.n / 2);
for (let i = 0; i < nT; i++) for (let j = i + 1; j < nT; j++) for (let t = 0; t < half; t++) {
  const base = { kind: "match", seed: A.seed * 1e8 + (i * 64 + j) * 1e4 + t, planner: A.planner, mc, goalBase: A.goal, steps: A.steps, target: 1 };
  jobs.push({ ...base, styles: styles(T[i], T[j]) }); idx.push([i, j, "A"]);   // type i on Blue
  jobs.push({ ...base, styles: styles(T[j], T[i]) }); idx.push([i, j, "B"]);   // type i on Orange
}
console.log(`${nT} team types · ${(nT * (nT - 1)) / 2} matchups × ${2 * half} matches = ${jobs.length} matches (${A.planner})`);
const res = await runPool(jobs, P, { threads: A.threads || undefined, onProgress: progress("pairs") });

const W = T.map(() => T.map(() => 0.5)), sum = T.map(() => T.map(() => 0)), cnt = T.map(() => T.map(() => 0));
res.forEach((r, k) => { const [i, j, s] = idx[k]; sum[i][j] += r.winner === s ? 1 : r.winner ? 0 : 0.5; cnt[i][j]++; });
for (let i = 0; i < nT; i++) for (let j = i + 1; j < nT; j++) { W[i][j] = sum[i][j] / cnt[i][j]; W[j][i] = 1 - W[i][j]; }

// RM+ self-play on the antisymmetric game
const Am = W.map((row) => row.map((w) => w - 0.5));
const Rx = new Array(nT).fill(0), Ry = new Array(nT).fill(0), xbar = new Array(nT).fill(0);
const norm = (R) => { const p = R.map((v) => Math.max(0, v)), s = p.reduce((a, b) => a + b, 0); return s > 0 ? p.map((v) => v / s) : p.map(() => 1 / nT); };
for (let t = 0; t < A.iters; t++) {
  const x = norm(Rx), y = norm(Ry);
  const ux = Am.map((row) => row.reduce((s, a, j) => s + a * y[j], 0)), vx = ux.reduce((s, u, i) => s + u * x[i], 0);
  const uy = T.map((_, j) => -Am.reduce((s, row, i) => s + row[j] * x[i], 0)), vy = uy.reduce((s, u, j) => s + u * y[j], 0);
  for (let i = 0; i < nT; i++) { Rx[i] = Math.max(0, Rx[i] + ux[i] - vx); Ry[i] = Math.max(0, Ry[i] + uy[i] - vy); xbar[i] += x[i] * (t + 1); }
}
const zs = xbar.reduce((a, b) => a + b, 0), nash = xbar.map((v) => v / zs);
const eps = Math.max(...Am.map((row) => row.reduce((s, a, j) => s + a * nash[j], 0)));
const prior = Object.fromEntries(T.map((t, i) => [name(t), Number((A.lambda * nash[i] + (1 - A.lambda) / nT).toFixed(5))]));

// Readable summaries: mean win rate vs the whole field (attack rows × defence columns), Nash support, marginals
const field = T.map((_, i) => W[i].reduce((s, w, j) => s + (j === i ? 0 : w), 0) / (nT - 1));
const se = Math.sqrt(0.25 / (A.n * (nT - 1)));
const short = (k) => ({ balanced: "Balanced", tiki: "Tiki", long: "Long", press: "Press", block: "Block", wing: "Wing" })[k];
console.log(`\nMean win rate vs the field (%) — rows: attack style (player 1), columns: defence style (player 2); ± ≈ ${(196 * se).toFixed(1)} pp`);
console.log("attack \\ defence ".padEnd(18) + K.map((k) => short(k).padStart(9)).join(""));
K.forEach((a, ai) => console.log(short(a).padEnd(18) + K.map((_, di) => (100 * field[ai * K.length + di]).toFixed(1).padStart(9)).join("")));
const support = T.map((t, i) => [t, nash[i]]).filter(([, v]) => v > 0.005).sort((a, b) => b[1] - a[1]);
console.log(`\nNash mix (support): ${support.map(([t, v]) => `${STYLE_NAMES[t[0]]} + ${STYLE_NAMES[t[1]]} ${(100 * v).toFixed(1)}%`).join(", ")}`);
console.log(`exploitability ε = ${(100 * eps).toFixed(2)} pp   (per-matchup ± ≈ ${(196 * Math.sqrt(0.25 / A.n)).toFixed(1)} pp — read a pure or near-pure mix with that in mind)`);
const top = T.map((t, i) => [t, field[i]]).sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log(`best vs the field: ${top.map(([t, f]) => `${STYLE_NAMES[t[0]]} + ${STYLE_NAMES[t[1]]} ${(100 * f).toFixed(1)}%`).join(", ")}`);
const same = K.map((k) => field[K.indexOf(k) * K.length + K.indexOf(k)]), mixedBest = Math.max(...T.map((t, i) => (t[0] !== t[1] ? field[i] : 0)));
console.log(`best same-style team ${(100 * Math.max(...same)).toFixed(1)}% vs best mixed team ${(100 * mixedBest).toFixed(1)}%`);

writeJSON("out/meta_pairs.json", {
  types: T.map(name), W: Object.fromEntries(T.map((a, i) => [name(a), Object.fromEntries(T.map((b, j) => [name(b), Number(W[i][j].toFixed(4))]))])),
  vsField: Object.fromEntries(T.map((t, i) => [name(t), Number(field[i].toFixed(4))])),
  nash: Object.fromEntries(T.map((t, i) => [name(t), Number(nash[i].toFixed(5))])), exploitability: eps, pairPrior: prior, settings: A,
});
console.log("→ out/meta_pairs.json");
