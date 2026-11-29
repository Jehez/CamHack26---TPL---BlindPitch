/* Worker: runs headless matches. Job kinds:
   "match"    → { winner, sig: {A, B}, [stats, log] }      (signatures per team; full stats + point log if job.full)
   "evaldata" → { states: [...rows], trans: [...rows] }     (training rows for fit_eval.py)
   Per-team overrides: job.teams = { A: { paramSet, planner, mc, sync }, B: {...} } where paramSet names an entry
   of the pool's paramSets (league agents / checkpoints). */
import { parentPort, workerData } from "node:worker_threads";
import { simulateMatch, signatures, mergeParams, features, frameOf, DEFAULT_AI_PARAMS } from "../src/ai.js";
import { teamOf, rules } from "../src/core.js";

const BASE = mergeParams(DEFAULT_AI_PARAMS, workerData.params || {});
const SETS = Object.fromEntries(Object.entries(workerData.paramSets || {}).map(([k, v]) => [k, mergeParams(DEFAULT_AI_PARAMS, v)]));
parentPort.on("message", ({ i0, jobs }) => parentPort.postMessage({ i0, out: jobs.map(run) }));

function run(job) {
  const params = job.patch ? mergeParams(BASE, job.patch) : BASE;
  let teams;
  if (job.teams) {
    teams = {};
    for (const [t, o] of Object.entries(job.teams)) {
      if (o.paramSet && !SETS[o.paramSet]) throw new Error(`unknown paramSet ${o.paramSet}`);
      teams[t] = { ...o, params: o.paramSet ? SETS[o.paramSet] : params };
    }
  }
  const opts = {
    seed: job.seed, params, styles: job.styles, planner: job.planner || "gen", mc: job.mc, sync: job.sync, teams,
    goalBase: job.goalBase ?? 2, steps: job.steps ?? 5, target: job.target ?? 1, maxStages: job.maxStages ?? 60,
  };
  if (job.kind === "evaldata") return evalData(job, opts);
  const r = simulateMatch(opts);
  const out = { winner: r.winner, sig: { A: signatures(r.stats.A), B: signatures(r.stats.B) } };
  if (job.full) { out.stats = r.stats; out.log = r.log; out.styles = r.styles; }
  return out;
}

function evalData(job, opts) {
  const states = [], trans = [], pending = [];
  const gb = opts.goalBase;
  opts.hook = {
    stage(start, r, stage, point) {
      // possession transitions in the attacking frame of the team holding the ball at the start of each step
      let prev = start;
      for (const f of r.frames) {
        const c0 = prev.ball.carrier;
        if (c0) {
          const tm = teamOf(c0), [a0, r0] = frameOf(tm, prev.ball.at);
          const shot = f.events.find((e) => e.kind === "shoot" && e.id && teamOf(e.id) === tm);
          const c1 = f.end.ball.carrier;
          if (shot) trans.push([a0, r0, 1, -1, -1, shot.type === "goal" ? 1 : 0]);
          else if (c1 && teamOf(c1) === tm) { const [a1, r1] = frameOf(tm, f.end.ball.at); trans.push([a0, r0, 0, a1, r1, 0]); }
          else trans.push([a0, r0, 2, -1, -1, 0]);
        }
        prev = f.end;
      }
      if (r.goal) return;
      // stage-end state, features from Blue's (A's) point of view under the next stage's rules
      const s = r.final, nxt = stage + 1, ph = features(s, "A", nxt, gb), c = s.ball.carrier;
      const own = c && teamOf(c) === "A" ? frameOf("A", s.ball.at) : [-1, -1];
      const opp = c && teamOf(c) === "B" ? frameOf("B", s.ball.at) : [-1, -1];
      pending.push([job.seed, point, nxt, gb, ph.poss, own[0], own[1], opp[0], opp[1], ph.xG, ph.pressure, ph.loose, ph.cover, ph.boostXG, rules(nxt, gb).tier]);
    },
    point(point, winner) {
      if (winner) for (const row of pending) states.push([...row, winner === "A" ? 1 : 0]);
      pending.length = 0;
    },
  };
  simulateMatch(opts);
  return { states, trans };
}
