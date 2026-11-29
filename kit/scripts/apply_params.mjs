/* Merge calibration outputs into params.json and (optionally) patch the game files.
   (Style mixes are not applied any more: in-game styles are fixed per match and "Random" is uniform.)
     out/styles.json → params.styles       (calibrate_styles.mjs)
     out/eval.json   → params.eval         (fit_eval.py)
   Patching:
     --jsx  path/to/BlindPitch_v4.jsx   rewrites the block between /*AI_PARAMS_BEGIN*\/ and /*AI_PARAMS_END*\/
     --html path/to/index.html          rewrites <script id="ai-params" type="application/json">…</script>
   node scripts/apply_params.mjs [--params params.json] [--only styles,eval] [--jsx …] [--html …] */
import fs from "node:fs";
import { parseArgs, loadParams } from "./common.mjs";

const A = parseArgs({ params: "params.json", only: "styles,eval", jsx: "", html: "" });
const P = loadParams(A.params), used = [];
const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
const only = new Set(A.only.split(","));
const st = only.has("styles") && read("out/styles.json"), ev = only.has("eval") && read("out/eval.json");
if (st) { for (const [k, th] of Object.entries(st.styles)) P.styles[k] = { ...P.styles[k], ...th }; used.push(`styles (${Object.keys(st.styles).join(", ")})`); }
if (ev) { P.eval = { ...P.eval, ...ev.eval, weights: { ...P.eval.weights, ...ev.eval.weights } }; used.push("eval (weights + xT)"); }
P.version = (P.version || 1) + 1;
fs.writeFileSync(A.params, JSON.stringify(P, null, 2));
console.log(`params.json v${P.version} ← ${used.join(", ") || "nothing new (no out/*.json found)"}`);

if (A.jsx) {
  const src = fs.readFileSync(A.jsx, "utf8"), re = /\/\*AI_PARAMS_BEGIN\*\/[\s\S]*?\/\*AI_PARAMS_END\*\//;
  if (!re.test(src)) throw new Error(`no AI_PARAMS markers in ${A.jsx}`);
  fs.writeFileSync(A.jsx, src.replace(re, `/*AI_PARAMS_BEGIN*/\nexport const DEFAULT_AI_PARAMS = ${JSON.stringify(P)};\n/*AI_PARAMS_END*/`));
  console.log(`patched ${A.jsx}`);
}
if (A.html) {
  const src = fs.readFileSync(A.html, "utf8"), re = /(<script id="ai-params" type="application\/json">)[\s\S]*?(<\/script>)/;
  if (!re.test(src)) throw new Error(`no ai-params script tag in ${A.html}`);
  fs.writeFileSync(A.html, src.replace(re, (_, a, b) => a + JSON.stringify(P).replace(/</g, "\\u003c") + b));
  console.log(`patched ${A.html}`);
}
