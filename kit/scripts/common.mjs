/* Shared helpers: CLI args, params loading, worker pool, progress bar. */
import fs from "node:fs";
import os from "node:os";
import { Worker } from "node:worker_threads";
import { DEFAULT_AI_PARAMS, mergeParams } from "../src/ai.js";

export function parseArgs(defaults) {
  const out = { ...defaults }, a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const k = a[i].slice(2), v = a[i + 1] && !a[i + 1].startsWith("--") ? a[++i] : "true";
    out[k] = typeof defaults[k] === "number" ? Number(v) : v;
  }
  return out;
}
export function loadParams(path) {
  if (path && fs.existsSync(path)) return mergeParams(DEFAULT_AI_PARAMS, JSON.parse(fs.readFileSync(path, "utf8")));
  return JSON.parse(JSON.stringify(DEFAULT_AI_PARAMS));
}
export const writeJSON = (path, obj) => { fs.mkdirSync(path.split("/").slice(0, -1).join("/") || ".", { recursive: true }); fs.writeFileSync(path, JSON.stringify(obj, null, 2)); };
export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function progress(label) {
  const t0 = Date.now();
  return (done, total) => {
    const f = done / total, s = (Date.now() - t0) / 1000, eta = f > 0 ? s / f - s : 0;
    process.stdout.write(`\r  ${label} ${"█".repeat(Math.round(f * 24)).padEnd(24, "·")} ${done}/${total}  ${s.toFixed(0)}s  eta ${eta.toFixed(0)}s   `);
    if (done === total) process.stdout.write("\n");
  };
}

/* Run jobs across worker threads. Each job is a plain object understood by worker.mjs; results come back in order.
   paramSets: { name: params } for jobs whose teams use their own params (league / checkpoint tests). */
export async function runPool(jobs, params, { threads = Math.max(1, os.availableParallelism?.() ?? os.cpus().length), chunk = 16, onProgress, onChunk, paramSets } = {}) {
  const results = new Array(jobs.length);
  let next = 0, done = 0;
  const url = new URL("./worker.mjs", import.meta.url);
  const nW = Math.max(1, Math.min(threads, Math.ceil(jobs.length / chunk)));
  await Promise.all(Array.from({ length: nW }, () => new Promise((resolve, reject) => {
    const w = new Worker(url, { workerData: { params, paramSets } });
    const feed = () => {
      if (next >= jobs.length) { w.terminate().then(resolve); return; }
      const i0 = next; next = Math.min(jobs.length, next + chunk);
      w.postMessage({ i0, jobs: jobs.slice(i0, next) });
    };
    w.on("message", ({ i0, out }) => {
      if (onChunk) onChunk(out); else out.forEach((o, k) => { results[i0 + k] = o; });
      done += out.length; onProgress?.(done, jobs.length); feed();
    });
    w.on("error", reject);
    feed();
  })));
  return results;
}
