/* Training data for the evaluation function V.
   states.csv — one row per stage-end state (no goal that stage), features from Blue's view, label y = 1 if Blue scores
                the NEXT goal of that point (points that time out are dropped). Columns:
                match,point,stage,goal,poss,ownA,ownR,oppA,oppR,xG,pressure,loose,cover,boostXG,tier,y
                (ownA,ownR / oppA,oppR: ball cell in the carrier team's attacking frame, −1 if that team doesn't have it)
   trans.csv  — one row per step that starts with a carrier: a0,r0,kind,a1,r1,goal   (kind 0 = kept possession, 1 = shot, 2 = lost)
   Policy: the style generator with random styles (fast); --planner mc for on-policy data (much slower).

   node scripts/gen_eval_data.mjs [--params params.json] [--matches 20000] [--target 3] [--goals 2,4] [--steps 5]
        [--planner gen|mc] [--N 80] [--M 40] [--threads <cores-1>] [--seed 3] [--out data] */
import fs from "node:fs";
import { parseArgs, loadParams, progress, runPool } from "./common.mjs";

const A = parseArgs({ params: "params.json", matches: 20000, target: 3, goals: "2,4", steps: "5", planner: "gen", N: 80, M: 40, threads: 0, seed: 3, out: "data" });
const P = loadParams(A.params);
const goals = String(A.goals).split(",").map(Number), stepsList = String(A.steps).split(",").map(Number);
fs.mkdirSync(A.out, { recursive: true });
const S = fs.createWriteStream(`${A.out}/states.csv`), T = fs.createWriteStream(`${A.out}/trans.csv`);
S.write("match,point,stage,goal,poss,ownA,ownR,oppA,oppR,xG,pressure,loose,cover,boostXG,tier,y\n");
T.write("a0,r0,kind,a1,r1,goal\n");
const jobs = Array.from({ length: A.matches }, (_, i) => ({
  kind: "evaldata", seed: A.seed * 1e7 + i, styles: { A1: "random", A2: "random", B1: "random", B2: "random" },
  planner: A.planner, mc: A.planner === "mc" ? { N: A.N, M: A.M } : undefined,
  goalBase: goals[i % goals.length], steps: stepsList[Math.floor(i / goals.length) % stepsList.length], target: A.target,
}));
let nS = 0, nT = 0;
const fmt = (v) => (Number.isInteger(v) ? v : v.toFixed(5));
await runPool(jobs, P, {
  threads: A.threads || undefined, onProgress: progress("matches"),
  onChunk: (out) => { for (const r of out) { for (const row of r.states) S.write(row.map(fmt).join(",") + "\n"); for (const row of r.trans) T.write(row.join(",") + "\n"); nS += r.states.length; nT += r.trans.length; } },
});
await Promise.all([new Promise((r) => S.end(r)), new Promise((r) => T.end(r))]);
console.log(`→ ${A.out}/states.csv (${nS} rows), ${A.out}/trans.csv (${nT} rows)`);
