"""Fit the Blind Pitch v4 evaluation function  V(s) = 2σ(w·φ(s)) − 1 = tanh(w·φ/2).

Step 1 — expected threat by value iteration on possession transitions (attacking frame, 12×8 cells):
    X_i = s_i·g_i + Σ_j P_ij X_j
    s_i = P(shot | ball at i), g_i = P(goal | shot from i), P_ij = P(keep possession and ball moves to j | i).
    Sparse cells are shrunk toward their column means (pseudo-counts --alpha). Rows are symmetrised (r ↔ 7−r).
Step 2 — logistic regression, no intercept (features are antisymmetric under swapping teams, so P(A next)+P(B next)=1):
    φ = [poss, xT_own − xT_opp, xG, pressure, loose, cover, boostXG],  y = 1 if Blue scores the next goal.
    IRLS (Newton) with a small ridge; train/test split BY MATCH (no leakage across a match's correlated states).
    Reports: coefficients ± SE, log loss / Brier / AUC on test vs the current default weights, decile calibration, ECE.
Output: out/eval.json  → {"eval": {"weights": {...}, "xT": [[...]]}, "report": {...}}

    python3 fit_eval.py [--data data] [--alpha 20] [--ridge 1e-3] [--test 0.2] [--seed 0] [--params params.json]
Needs numpy only.
"""
import argparse, json, os
import numpy as np

COLS, ROWS = 12, 8
NAMES = ["poss", "xT", "xG", "pressure", "loose", "cover", "boostXG"]
DEFAULT_W = {"poss": 0.6, "xT": 2.0, "xG": 2.5, "pressure": 0.35, "loose": 0.4, "cover": 0.5, "boostXG": 1.0}

ap = argparse.ArgumentParser()
ap.add_argument("--data", default="data"); ap.add_argument("--alpha", type=float, default=20.0)
ap.add_argument("--ridge", type=float, default=1e-3); ap.add_argument("--test", type=float, default=0.2)
ap.add_argument("--seed", type=int, default=0); ap.add_argument("--params", default="params.json")
a = ap.parse_args()

def default_xt():
    g = np.zeros((COLS, ROWS))
    for c in range(COLS):
        for r in range(ROWS):
            g[c, r] = 0.04 + 0.6 * np.exp(-(COLS - 1 - c) / 2.5) * (1 - 0.12 * abs(r - (ROWS - 1) / 2))
    return g

# ── Step 1: xT ──────────────────────────────────────────────────────────────
T = np.loadtxt(os.path.join(a.data, "trans.csv"), delimiter=",", skiprows=1, dtype=np.int64)
a0, r0, kind, a1, r1, goal = T.T
i0 = a0 * ROWS + r0
n_cell = COLS * ROWS
N = np.bincount(i0, minlength=n_cell).astype(float)
S = np.bincount(i0[kind == 1], minlength=n_cell).astype(float)
G = np.bincount(i0[(kind == 1) & (goal == 1)], minlength=n_cell).astype(float)
mv = kind == 0
M = np.zeros((n_cell, n_cell)); np.add.at(M, (i0[mv], a1[mv] * ROWS + r1[mv]), 1.0)

col_of = np.repeat(np.arange(COLS), ROWS)
colN = np.bincount(col_of, weights=N, minlength=COLS); colS = np.bincount(col_of, weights=S, minlength=COLS); colG = np.bincount(col_of, weights=G, minlength=COLS)
s_prior = (colS / np.maximum(colN, 1))[col_of]
g_prior = (colG / np.maximum(colS, 1))[col_of]
s = (S + a.alpha * s_prior) / (N + a.alpha)
g = (G + a.alpha * g_prior) / (S + a.alpha)
P = M / (N + a.alpha)[:, None]             # shrinks unseen cells toward "possession ends", keeps rows sub-stochastic
X = np.zeros(n_cell)
for it in range(10000):
    Xn = s * g + P @ X
    if np.max(np.abs(Xn - X)) < 1e-12: X = Xn; break
    X = Xn
xt = X.reshape(COLS, ROWS)
xt = 0.5 * (xt + xt[:, ::-1])               # row symmetry
print(f"xT: {len(T)} transitions, value iteration converged in {it} sweeps, max xT {xt.max():.3f} at col {xt.max(axis=1).argmax() + 1}")
print("   xT by column (row-avg):", " ".join(f"{v:.3f}" for v in xt.mean(axis=1)))

# ── Step 2: logistic regression ─────────────────────────────────────────────
D = np.genfromtxt(os.path.join(a.data, "states.csv"), delimiter=",", names=True)
def xt_feat(grid):
    own = np.where(D["ownA"] >= 0, grid[D["ownA"].clip(0).astype(int), D["ownR"].clip(0).astype(int)], 0.0)
    opp = np.where(D["oppA"] >= 0, grid[D["oppA"].clip(0).astype(int), D["oppR"].clip(0).astype(int)], 0.0)
    return own - opp
def design(grid):
    return np.column_stack([D["poss"], xt_feat(grid), D["xG"], D["pressure"], D["loose"], D["cover"], D["boostXG"]])
Phi, y = design(xt), D["y"].astype(float)
rng = np.random.default_rng(a.seed)
matches = np.unique(D["match"]); test_m = set(rng.choice(matches, size=int(len(matches) * a.test), replace=False).tolist())
te = np.array([m in test_m for m in D["match"]]); tr = ~te
print(f"states: {len(y)} rows from {len(matches)} matches · train {tr.sum()} / test {te.sum()} (split by match) · base rate {y.mean():.3f}")

sig = lambda z: 1 / (1 + np.exp(-z))
w = np.zeros(Phi.shape[1]); Xtr, ytr = Phi[tr], y[tr]
lam = a.ridge * len(ytr)
for it in range(100):
    p = sig(Xtr @ w); Wd = p * (1 - p)
    H = Xtr.T @ (Xtr * Wd[:, None]) + lam * np.eye(len(w))
    step = np.linalg.solve(H, Xtr.T @ (ytr - p) - lam * w)
    w += step
    if np.max(np.abs(step)) < 1e-10: break
se = np.sqrt(np.diag(np.linalg.inv(H)))

def metrics(z, yy):
    p = np.clip(sig(z), 1e-9, 1 - 1e-9)
    ll = -np.mean(yy * np.log(p) + (1 - yy) * np.log(1 - p)); br = np.mean((p - yy) ** 2)
    order = np.argsort(p); ranks = np.empty(len(p)); ranks[order] = np.arange(1, len(p) + 1)
    npos = yy.sum(); auc = (ranks[yy == 1].sum() - npos * (npos + 1) / 2) / max(1, npos * (len(yy) - npos))
    return ll, br, auc, p
ll, br, auc, p_te = metrics(Phi[te] @ w, y[te])
w0 = np.array([DEFAULT_W[n] for n in NAMES])
if os.path.exists(a.params):
    try:
        cur = json.load(open(a.params)).get("eval", {}).get("weights", {}); w0 = np.array([cur.get(n, DEFAULT_W[n]) for n in NAMES])
    except Exception: pass
ll0, br0, auc0, _ = metrics(design(default_xt())[te] @ w0, y[te])
ll_base = -np.mean(y[te] * np.log(y[tr].mean()) + (1 - y[te]) * np.log(1 - y[tr].mean()))

print("\ncoefficients (logit scale; V = tanh(w·φ/2)):")
for n, v, e in zip(NAMES, w, se): print(f"   {n:9s} {v:+.3f} ± {1.96 * e:.3f}")
print(f"\ntest   log loss {ll:.4f}   Brier {br:.4f}   AUC {auc:.3f}")
print(f"before log loss {ll0:.4f}   Brier {br0:.4f}   AUC {auc0:.3f}   (current weights + analytic xT)")
print(f"constant base rate log loss {ll_base:.4f}")
bins = np.quantile(p_te, np.linspace(0, 1, 11)); idx = np.clip(np.searchsorted(bins, p_te, side="right") - 1, 0, 9)
print("\ncalibration (test deciles): predicted → observed  (n)")
cal, ece = [], 0.0
for b in range(10):
    m = idx == b
    if m.sum() == 0: continue
    pm, om = p_te[m].mean(), y[te][m].mean(); ece += m.mean() * abs(pm - om); cal.append([float(pm), float(om), int(m.sum())])
    print(f"   {pm:.3f} → {om:.3f}  ({m.sum()})")
print(f"ECE {ece:.4f}")

os.makedirs("out", exist_ok=True)
out = {
    "eval": {"weights": {n: round(float(v), 4) for n, v in zip(NAMES, w)}, "xT": [[round(float(v), 5) for v in xt[c]] for c in range(COLS)]},
    "report": {"n_states": int(len(y)), "n_transitions": int(len(T)), "test": {"logloss": ll, "brier": br, "auc": auc, "ece": ece},
               "before": {"logloss": ll0, "brier": br0, "auc": auc0}, "se95": {n: round(float(1.96 * e), 4) for n, e in zip(NAMES, se)}, "calibration": cal},
}
json.dump(out, open("out/eval.json", "w"), indent=2)
print("\n→ out/eval.json")
