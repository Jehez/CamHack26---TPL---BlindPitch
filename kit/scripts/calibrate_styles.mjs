/* Style calibration.
   Phase 1 — identity (Robbins–Monro): each signature statistic s_j has one lever parameter θ_j (monotone in expectation).
     θ_j ← clip( θ_j − a_n · range_j · (ŝ_j − s*_j) / scale_j ),   a_n = a0 / (n + 1 + n0)^0.602
     ŝ_j = mean over a batch of matches of style k (both controllers) vs Balanced, sides alternated.
   Phase 2 — strength floor: win rate vs Balanced over ~1070 matches (535 mirrored seed pairs, SE ≈ 1.5 pp).
     If p̂ ∉ [0.40, 0.60], step the softmax sharpness β toward the band (RM, b_r = b0/(r+1)) and re-measure.
   Output: out/styles.json  (+ out/styles_log.csv, one row per iteration)

   node scripts/calibrate_styles.mjs [--params params.json] [--styles tiki,long,press,block,wing]
        [--iters 30] [--batch 200] [--a0 0.4] [--n0 4] [--strength 1070] [--rounds 6] [--b0 6]
        [--planner gen|mc] [--N 80] [--M 40] [--goal 2] [--steps 5] [--threads <cores-1>] [--seed 1] */
import fs from "node:fs";
import { parseArgs, loadParams, writeJSON, mean, progress, runPool } from "./common.mjs";
import { PARAM_RANGES } from "../src/ai.js";

const A = parseArgs({ params: "params.json", styles: "tiki,long,press,block,wing", iters: 30, batch: 200, a0: 0.4, n0: 4, strength: 1070, rounds: 6, b0: 6, planner: "gen", N: 80, M: 40, goal: 2, steps: 5, threads: 0, seed: 1 });
const P = loadParams(A.params);
const targets = JSON.parse(fs.readFileSync("targets.json", "utf8"));
const LEVER = { passLen: ["L", 1.0], possession: ["r", 0.2], wonOppHalf: ["zp", 0.2], defLine: ["h", 1.5], width: ["w", 0.2], shotDist: ["dShot", 1.5], passRate: ["pf", 0.5], passRun: ["lRisk", 0.5] };
const pool = (jobs, label) => runPool(jobs, P, { threads: A.threads || undefined, onProgress: progress(label) });
const clip = (k, v) => Math.max(PARAM_RANGES[k][0], Math.min(PARAM_RANGES[k][1], v));
const mc = A.planner === "mc" ? { N: A.N, M: A.M } : undefined;
const team = (styleKey, side) => (side === "A" ? { A1: styleKey, A2: styleKey, B1: "balanced", B2: "balanced" } : { A1: "balanced", A2: "balanced", B1: styleKey, B2: styleKey });
const job = (k, theta, seed, side) => ({ kind: "match", seed, styles: team(k, side), patch: { styles: { [k]: theta } }, planner: A.planner, mc, goalBase: A.goal, steps: A.steps, target: 1 });

const out = { styles: {}, report: {}, settings: A };
const log = ["style,phase,iter,param,value,signature,measured,target"];
for (const k of A.styles.split(",")) {
  if (!P.styles[k]) { console.log(`skip unknown style ${k}`); continue; }
  const theta = { ...P.styles[k] }, tg = targets[k] || {};
  console.log(`\n■ ${k}  targets ${JSON.stringify(tg)}`);
  // ── Phase 1: identity ──
  let last = {};
  for (let n = 0; n < A.iters; n++) {
    const jobs = Array.from({ length: A.batch }, (_, i) => job(k, theta, A.seed * 1e7 + n * 1e4 + i, i % 2 ? "B" : "A"));
    const res = await pool(jobs, `identity ${String(n + 1).padStart(2)}/${A.iters}`);
    const sig = (r, i) => r.sig[i % 2 ? "B" : "A"];
    last = Object.fromEntries(Object.keys(res[0].sig.A).map((f) => [f, mean(res.map((r, i) => sig(r, i)[f]))]));
    const an = A.a0 / Math.pow(n + 1 + A.n0, 0.602);
    const line = [];
    for (const [s, star] of Object.entries(tg)) {
      const [p, scale] = LEVER[s], [lo, hi] = PARAM_RANGES[p];
      theta[p] = clip(p, theta[p] - an * (hi - lo) * (last[s] - star) / scale);
      log.push([k, "identity", n, p, theta[p].toFixed(4), s, last[s].toFixed(4), star].join(","));
      line.push(`${s} ${last[s].toFixed(3)}→${star} (${p}=${theta[p].toFixed(2)})`);
    }
    console.log(`    ${line.join("  ")}`);
  }
  theta.np = Math.round(theta.np);
  // ── Phase 2: strength floor ──
  let p = 0.5, rounds = 0;
  for (let r = 0; r < A.rounds; r++) {
    const pairs = Math.ceil(A.strength / 2), jobs = [];
    for (let i = 0; i < pairs; i++) { const sd = A.seed * 1e7 + 9e6 + r * 1e4 + i; jobs.push(job(k, theta, sd, "A"), job(k, theta, sd, "B")); }
    const res = await pool(jobs, `strength round ${r + 1}`);
    const score = res.map((x, i) => { const side = i % 2 ? "B" : "A"; return x.winner === side ? 1 : x.winner ? 0 : 0.5; });
    p = mean(score); rounds = r + 1;
    const se = Math.sqrt(p * (1 - p) / score.length);
    console.log(`    win rate vs Balanced ${(100 * p).toFixed(1)}% ± ${(196 * se).toFixed(1)} (95%)  β=${theta.beta.toFixed(2)}`);
    log.push([k, "strength", r, "beta", theta.beta.toFixed(4), "winRate", p.toFixed(4), "0.40-0.60"].join(","));
    if (p >= 0.4 && p <= 0.6) break;
    const goal = p < 0.4 ? 0.42 : 0.58, nb = clip("beta", theta.beta + (A.b0 / (r + 1)) * (goal - p));
    if (nb === theta.beta) { console.log(`    ⚠ β at its bound (${nb}); strength floor not met — consider loosening targets for ${k}`); break; }
    theta.beta = nb;
  }
  out.styles[k] = Object.fromEntries(Object.entries(theta).map(([a, b]) => [a, Number(b.toFixed(4))]));
  out.report[k] = { signature: Object.fromEntries(Object.entries(last).map(([a, b]) => [a, Number(b.toFixed(4))])), targets: tg, winRateVsBalanced: Number(p.toFixed(4)), strengthRounds: rounds };
}
writeJSON("out/styles.json", out);
fs.writeFileSync("out/styles_log.csv", log.join("\n"));
console.log("\n→ out/styles.json, out/styles_log.csv");
