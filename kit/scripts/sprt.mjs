/* Checkpoint test (SPRT): is the candidate params.json stronger than the baseline?
   H0: p = p0 (0.50)   vs   H1: p = p1 (0.55),   p = P(candidate wins a match). Mirrored seed pairs; draws are skipped.
   After each decisive match, LLR += ln(p1/p0) on a win, ln((1−p1)/(1−p0)) on a loss.
   Stop when LLR ≥ ln((1−β)/α) → accept H1 (stronger) or LLR ≤ ln(β/(1−α)) → accept H0 (not stronger), or at --max matches.

   node scripts/sprt.mjs --candidate cand.json [--baseline params.json] [--p0 0.5] [--p1 0.55] [--alpha 0.05] [--beta 0.05]
        [--planner gen|mc] [--N 60] [--M 30] [--styles random] [--batch 128] [--max 20000] [--goal 2] [--steps 5] [--threads <cores-1>] [--seed 6] */
import fs from "node:fs";
import { parseArgs, loadParams, progress, runPool } from "./common.mjs";

const A = parseArgs({ candidate: "", baseline: "params.json", p0: 0.5, p1: 0.55, alpha: 0.05, beta: 0.05, planner: "gen", N: 60, M: 30, styles: "random", batch: 128, max: 20000, goal: 2, steps: 5, threads: 0, seed: 6 });
if (!A.candidate || !fs.existsSync(A.candidate)) { console.error("usage: node scripts/sprt.mjs --candidate path\\to\\candidate_params.json [--baseline params.json]"); process.exit(1); }
const paramSets = { cand: loadParams(A.candidate), base: loadParams(A.baseline) };
const team = (set) => ({ paramSet: set, planner: A.planner, mc: A.planner === "mc" ? { N: A.N, M: A.M } : undefined });
const st = { A1: A.styles, A2: A.styles, B1: A.styles, B2: A.styles };
const lo = Math.log(A.beta / (1 - A.alpha)), hi = Math.log((1 - A.beta) / A.alpha), lw = Math.log(A.p1 / A.p0), ll = Math.log((1 - A.p1) / (1 - A.p0));
let llr = 0, w = 0, l = 0, d = 0, pair = 0, decision = null;
console.log(`SPRT  H0 p=${A.p0}  H1 p=${A.p1}  α=${A.alpha} β=${A.beta}  bounds [${lo.toFixed(2)}, ${hi.toFixed(2)}]  (${A.planner})`);
while (!decision && w + l + d < A.max) {
  const jobs = [], sides = [];
  for (let k = 0; k < A.batch / 2; k++, pair++) {
    const base = { kind: "match", seed: A.seed * 1e8 + pair, styles: st, goalBase: A.goal, steps: A.steps, target: 1 };
    jobs.push({ ...base, teams: { A: team("cand"), B: team("base") } }); sides.push("A");
    jobs.push({ ...base, teams: { A: team("base"), B: team("cand") } }); sides.push("B");
  }
  const res = await runPool(jobs, null, { threads: A.threads || undefined, paramSets });
  for (let k = 0; k < res.length && !decision; k++) {
    const r = res[k];
    if (!r.winner) { d++; continue; }
    if (r.winner === sides[k]) { w++; llr += lw; } else { l++; llr += ll; }
    if (llr >= hi) decision = "H1"; else if (llr <= lo) decision = "H0";
  }
  const n = w + l;
  console.log(`  ${String(w + l + d).padStart(6)} matches  W ${w}  L ${l}  D ${d}  p̂ ${(n ? w / n : 0).toFixed(3)}  LLR ${llr.toFixed(2)}`);
}
console.log(decision === "H1" ? `\n✓ ACCEPT H1 — candidate is stronger (p ≥ ~${A.p1})` : decision === "H0" ? `\n✗ ACCEPT H0 — no evidence the candidate is stronger (p ≤ ~${A.p0})` : `\n… inconclusive after ${A.max} matches (LLR ${llr.toFixed(2)})`);
