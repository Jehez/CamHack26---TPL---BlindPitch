/* League runner: measure AI strength and behaviour.
   Round-robin among the agents in league.json on mirrored seed pairs (same seed, sides swapped).
   Ratings: Bradley–Terry, P(i beats j) = γ_i / (γ_i + γ_j), fitted by MM (Hunter 2004) with a ½–½ pseudo-game per pairing;
            shown on the Elo scale 400·log10(γ_i/γ_anchor); 95% CIs by bootstrap over matches within each pairing.
   Nash averaging: RM+ on the agent win table (W − ½); each agent's payoff vs the Nash mix (0 = in the support, < 0 = dominated).
   Behaviour per agent (pooled over its matches) and health over all points: stages per point, timeouts, kickoff advantage.
   Output: out/league.json, out/league.md

   node scripts/league.mjs [--config league.json] [--params params.json] [--n <from config>] [--boot 200] [--threads <cores-1>] [--seed 5]
   league.json agent fields: name, planner ("gen" | "mc"), mc {N, M}, sync (bool), styles ("random" | style key | {attack, defence}),
                             params (path to a params.json — e.g. a checkpoint; default --params) */
import fs from "node:fs";
import { parseArgs, loadParams, writeJSON, progress, runPool } from "./common.mjs";
import { behaviour, newStats, addStats } from "../src/ai.js";

const A = parseArgs({ config: "league.json", params: "params.json", n: 0, boot: 200, threads: 0, seed: 5 });
const C = JSON.parse(fs.readFileSync(A.config, "utf8"));
const agents = C.agents, nA = agents.length, n = A.n || C.n || 400, half = Math.ceil(n / 2);
if (new Set(agents.map((a) => a.name)).size !== nA) throw new Error("agent names must be unique");
const anchor = Math.max(0, agents.findIndex((a) => a.name === C.anchor));
const paramSets = Object.fromEntries(agents.map((a) => [a.name, loadParams(a.params || A.params)]));
const stylesFor = (a, t) => { const s = a.styles ?? "random"; return typeof s === "string" ? { [`${t}1`]: s, [`${t}2`]: s } : { [`${t}1`]: s.attack ?? "random", [`${t}2`]: s.defence ?? "random" }; };
const teamOf = (a) => ({ paramSet: a.name, planner: a.planner || "gen", mc: a.mc, sync: !!a.sync });
const settings = { goalBase: C.goal ?? 2, steps: C.steps ?? 5, target: C.target ?? 1, maxStages: C.maxStages ?? 60 };

const jobs = [], idx = [];
for (let i = 0; i < nA; i++) for (let j = i + 1; j < nA; j++) for (let t = 0; t < half; t++) {
  const seed = A.seed * 1e8 + (i * 32 + j) * 1e4 + t;
  for (const [b, o, side] of [[i, j, "A"], [j, i, "B"]]) {   // side = where agent i sits
    jobs.push({ kind: "match", full: true, seed, ...settings, styles: { ...stylesFor(agents[b], "A"), ...stylesFor(agents[o], "B") }, teams: { A: teamOf(agents[b]), B: teamOf(agents[o]) } });
    idx.push([i, j, side]);
  }
}
console.log(`${nA} agents · ${(nA * (nA - 1)) / 2} pairings × ${2 * half} matches = ${jobs.length} matches`);
const res = await runPool(jobs, null, { threads: A.threads || undefined, paramSets, onProgress: progress("league") });

// outcomes per pairing (from i's view), behaviour per agent, health over all points
const out = {}, beh = agents.map(() => newStats()), points = [];
let timeouts = 0, blueWins = 0, decided = 0;
res.forEach((r, k) => {
  const [i, j, side] = idx[k], key = `${i},${j}`;
  (out[key] ||= []).push(r.winner === side ? 1 : r.winner ? 0 : 0.5);
  const oppSide = side === "A" ? "B" : "A";
  beh[i] = addStats(beh[i], r.stats[side]); beh[j] = addStats(beh[j], r.stats[oppSide]);
  if (!r.winner) timeouts++; else { decided++; if (r.winner === "A") blueWins++; }
  for (const p of r.log) points.push(p);
});

function fitBT(outs) {
  const w = Array.from({ length: nA }, () => new Array(nA).fill(0)), g = Array.from({ length: nA }, () => new Array(nA).fill(0));
  for (const [key, o] of Object.entries(outs)) {
    const [i, j] = key.split(",").map(Number), s = o.reduce((a, b) => a + b, 0) + 0.5, m = o.length + 1;
    w[i][j] += s; w[j][i] += m - s; g[i][j] += m; g[j][i] += m;
  }
  let gam = new Array(nA).fill(1);
  for (let it = 0; it < 2000; it++) {
    const next = gam.map((gi, i) => { const W = w[i].reduce((a, b) => a + b, 0); let d = 0; for (let j = 0; j < nA; j++) if (j !== i && g[i][j]) d += g[i][j] / (gi + gam[j]); return d > 0 ? W / d : gi; });
    const z = next[anchor]; gam = next.map((v) => v / z);
  }
  return gam.map((v) => 400 * Math.log10(v));
}
const elo = fitBT(out);
let seed = A.seed >>> 0; const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const boots = agents.map(() => []);
for (let b = 0; b < A.boot; b++) {
  const o = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.map(() => v[Math.floor(rand() * v.length)])]));
  fitBT(o).forEach((e, i) => boots[i].push(e));
}
const ci = boots.map((xs) => { const s = [...xs].sort((a, b) => a - b); return [s[Math.floor(0.025 * s.length)], s[Math.min(s.length - 1, Math.floor(0.975 * s.length))]]; });

// win table + Nash averaging
const W = agents.map(() => agents.map(() => 0.5));
for (const [key, o] of Object.entries(out)) { const [i, j] = key.split(",").map(Number), p = o.reduce((a, b) => a + b, 0) / o.length; W[i][j] = p; W[j][i] = 1 - p; }
const Am = W.map((row) => row.map((x) => x - 0.5)), Rx = new Array(nA).fill(0), Ry = new Array(nA).fill(0), xbar = new Array(nA).fill(0);
const norm = (R) => { const p = R.map((v) => Math.max(0, v)), s = p.reduce((a, b) => a + b, 0); return s > 0 ? p.map((v) => v / s) : p.map(() => 1 / nA); };
for (let t = 0; t < 20000; t++) {
  const x = norm(Rx), y = norm(Ry);
  const ux = Am.map((row) => row.reduce((s, a, j) => s + a * y[j], 0)), vx = ux.reduce((s, u, i) => s + u * x[i], 0);
  const uy = agents.map((_, j) => -Am.reduce((s, row, i) => s + row[j] * x[i], 0)), vy = uy.reduce((s, u, j) => s + u * y[j], 0);
  for (let i = 0; i < nA; i++) { Rx[i] = Math.max(0, Rx[i] + ux[i] - vx); Ry[i] = Math.max(0, Ry[i] + uy[i] - vy); xbar[i] += x[i] * (t + 1); }
}
const zs = xbar.reduce((a, b) => a + b, 0), nash = xbar.map((v) => v / zs), vsNash = Am.map((row) => row.reduce((s, a, j) => s + a * nash[j], 0));

// health
const st = points.map((p) => p.stages).sort((a, b) => a - b), q = (f) => st[Math.min(st.length - 1, Math.floor(f * st.length))];
const scored = points.filter((p) => p.winner), health = {
  points: points.length, stagesMean: st.reduce((a, b) => a + b, 0) / st.length, stagesP50: q(0.5), stagesP90: q(0.9), stagesMax: st[st.length - 1],
  shareOver20: st.filter((x) => x > 20).length / st.length, timeoutMatches: timeouts,
  kickoffTeamWinsPoint: scored.filter((p) => p.winner === p.kick).length / scored.length, blueWinsMatch: blueWins / Math.max(1, decided),
};

// report
const order = agents.map((_, i) => i).sort((a, b) => elo[b] - elo[a]), pct = (x) => `${(100 * x).toFixed(1)}%`, f1 = (x) => x.toFixed(1);
const B = agents.map((_, i) => behaviour(beh[i]));
const md = [];
md.push(`# Blind Pitch league — ${jobs.length} matches, ${n} per pairing (mirrored), goal ${settings.goalBase}, ${settings.steps} steps, first to ${settings.target}\n`);
md.push(`## Ratings (Bradley–Terry, Elo scale, anchor ${agents[anchor].name} = 0)\n`);
md.push("| # | agent | Elo | 95% CI | vs Nash mix | Nash weight |"); md.push("|---|---|---|---|---|---|");
order.forEach((i, r) => md.push(`| ${r + 1} | ${agents[i].name} | ${elo[i].toFixed(0)} | [${ci[i][0].toFixed(0)}, ${ci[i][1].toFixed(0)}] | ${(100 * vsNash[i]).toFixed(1)} pp | ${pct(nash[i])} |`));
md.push(`\n## Win table (row beats column), ± ≈ ${(196 * Math.sqrt(0.25 / n)).toFixed(1)} pp\n`);
md.push("| | " + order.map((i) => agents[i].name).join(" | ") + " |"); md.push("|---|" + order.map(() => "---").join("|") + "|");
order.forEach((i) => md.push(`| **${agents[i].name}** | ` + order.map((j) => (i === j ? "—" : pct(W[i][j]))).join(" | ") + " |"));
md.push("\n## Behaviour (pooled over each agent's matches)\n");
md.push("| agent | possession | passes /10 poss. steps | pass run | pass compl. | pass len | turnovers /10 steps | shots /10 steps | conversion | dive-saved | won in opp. half | def. line | width |");
md.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
order.forEach((i) => { const b = B[i]; md.push(`| ${agents[i].name} | ${pct(b.possession)} | ${b.passRate.toFixed(2)} | ${b.passRun.toFixed(2)} | ${pct(b.passCompletion)} | ${b.passLen.toFixed(2)} | ${b.turnoversPer10Steps.toFixed(2)} | ${b.shotsPer10Steps.toFixed(2)} | ${pct(b.conversion)} | ${pct(b.diveSavedShare)} | ${pct(b.wonOppHalf)} | ${b.defLine.toFixed(2)} | ${b.width.toFixed(2)} |`); });
md.push("\n## Health (all points)\n");
md.push(`- points: ${health.points}; stages per point: mean ${f1(health.stagesMean)}, median ${health.stagesP50}, p90 ${health.stagesP90}, max ${health.stagesMax}; over 20 stages: ${pct(health.shareOver20)}`);
md.push(`- matches with no goal within ${settings.maxStages} stages: ${health.timeoutMatches}`);
md.push(`- kickoff team wins the point: ${pct(health.kickoffTeamWinsPoint)} (50% = no kickoff advantage)`);
md.push(`- Blue wins the match: ${pct(health.blueWinsMatch)} (Blue always takes the first kickoff; with first-to-1 this equals the kickoff advantage)`);
fs.mkdirSync("out", { recursive: true });
fs.writeFileSync("out/league.md", md.join("\n") + "\n");
writeJSON("out/league.json", { agents: agents.map((a, i) => ({ ...a, elo: elo[i], ci: ci[i], nash: nash[i], vsNash: vsNash[i], behaviour: B[i] })), W, health, settings: { ...settings, n, boot: A.boot, seed: A.seed } });
console.log("\n" + md.join("\n"));
console.log("\n→ out/league.md, out/league.json");
