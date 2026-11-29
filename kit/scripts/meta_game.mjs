/* DIAGNOSTIC ONLY (v6): the game no longer uses a style mix — styles are fixed per match, Random is uniform.
   Use this to see which same-style teams beat which. Its stylePrior output is not applied to the game.
   Style meta-game.
   W[k][l] = P(style k beats style l), team-level (both controllers share the style), estimated from mirrored seed pairs
   (same seed, sides swapped) so kickoff/side effects cancel. Draws (no goal in maxStages) count ½.
   Zero-sum payoff A = W − ½ (antisymmetric). Nash mix by regret matching (RM+), averaged strategy x̄; ε = max_k (A x̄)_k.
   stylePrior = λ·x̄ + (1−λ)·uniform (keeps every style in rotation).  Output: out/meta.json

   node scripts/meta_game.mjs [--params params.json] [--n 1070] [--lambda 0.7] [--iters 20000]
        [--planner gen|mc] [--N 80] [--M 40] [--goal 2] [--steps 5] [--threads <cores-1>] [--seed 2] */
import { parseArgs, loadParams, writeJSON, mean, progress, runPool } from "./common.mjs";
import { STYLE_KEYS } from "../src/ai.js";

const A = parseArgs({ params: "params.json", n: 1070, lambda: 0.7, iters: 20000, planner: "gen", N: 80, M: 40, goal: 2, steps: 5, threads: 0, seed: 2 });
const P = loadParams(A.params);
const K = STYLE_KEYS, mc = A.planner === "mc" ? { N: A.N, M: A.M } : undefined;
const side = (a, b) => ({ A1: a, A2: a, B1: b, B2: b });
const jobs = [], idx = [];
for (let i = 0; i < K.length; i++) for (let j = i + 1; j < K.length; j++) for (let t = 0; t < Math.ceil(A.n / 2); t++) {
  const seed = A.seed * 1e7 + (i * 8 + j) * 1e4 + t, base = { kind: "match", seed, planner: A.planner, mc, goalBase: A.goal, steps: A.steps, target: 1 };
  jobs.push({ ...base, styles: side(K[i], K[j]) }); idx.push([i, j, "A"]);   // k on Blue
  jobs.push({ ...base, styles: side(K[j], K[i]) }); idx.push([i, j, "B"]);   // k on Orange
}
console.log(`${jobs.length} matches (${A.planner})`);
const res = await runPool(jobs, P, { threads: A.threads || undefined, onProgress: progress("meta") });

const W = K.map(() => K.map(() => 0.5)), cnt = K.map(() => K.map(() => 0)), sum = K.map(() => K.map(() => 0));
res.forEach((r, t) => { const [i, j, s] = idx[t]; sum[i][j] += r.winner === s ? 1 : r.winner ? 0 : 0.5; cnt[i][j]++; });
for (let i = 0; i < K.length; i++) for (let j = i + 1; j < K.length; j++) { W[i][j] = sum[i][j] / cnt[i][j]; W[j][i] = 1 - W[i][j]; }

// RM+ self-play on the antisymmetric game
const n = K.length, Am = W.map((row) => row.map((w) => w - 0.5));
const Rx = new Array(n).fill(0), Ry = new Array(n).fill(0), xbar = new Array(n).fill(0);
const norm = (R) => { const p = R.map((v) => Math.max(0, v)), s = p.reduce((a, b) => a + b, 0); return s > 0 ? p.map((v) => v / s) : p.map(() => 1 / n); };
for (let t = 0; t < A.iters; t++) {
  const x = norm(Rx), y = norm(Ry);
  const ux = Am.map((row) => row.reduce((s, a, j) => s + a * y[j], 0)), vx = ux.reduce((s, u, i) => s + u * x[i], 0);
  const uy = K.map((_, j) => -Am.reduce((s, row, i) => s + row[j] * x[i], 0)), vy = uy.reduce((s, u, j) => s + u * y[j], 0);
  for (let i = 0; i < n; i++) { Rx[i] = Math.max(0, Rx[i] + ux[i] - vx); Ry[i] = Math.max(0, Ry[i] + uy[i] - vy); xbar[i] += x[i] * (t + 1); } // linear averaging
}
const zs = xbar.reduce((a, b) => a + b, 0), nash = xbar.map((v) => v / zs);
const eps = Math.max(...Am.map((row) => row.reduce((s, a, j) => s + a * nash[j], 0)));
const prior = Object.fromEntries(K.map((k, i) => [k, Number((A.lambda * nash[i] + (1 - A.lambda) / n).toFixed(4))]));

const pct = (v) => (100 * v).toFixed(0).padStart(4);
console.log(`\nW[row beats col] (%), ± ≈ ${(196 * Math.sqrt(0.25 / A.n)).toFixed(1)} pp (95%)`);
console.log("            " + K.map((k) => k.slice(0, 7).padStart(8)).join(""));
K.forEach((k, i) => console.log(k.padEnd(12) + W[i].map((w, j) => (i === j ? "     —  " : `${pct(w)}%   `)).join("")));
console.log(`\nNash mix: ${K.map((k, i) => `${k} ${(100 * nash[i]).toFixed(1)}%`).join(", ")}   exploitability ε = ${(100 * eps).toFixed(2)} pp`);
console.log(`stylePrior (λ=${A.lambda}): ${JSON.stringify(prior)}`);
writeJSON("out/meta.json", { W: Object.fromEntries(K.map((k, i) => [k, Object.fromEntries(K.map((l, j) => [l, Number(W[i][j].toFixed(4))]))])), nash: Object.fromEntries(K.map((k, i) => [k, Number(nash[i].toFixed(4))])), exploitability: eps, stylePrior: prior, settings: A });
console.log("→ out/meta.json");
