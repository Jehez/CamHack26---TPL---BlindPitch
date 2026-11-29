# Blind Pitch league — 900 matches, 60 per pairing (mirrored), goal 2, 5 steps, first to 1

## Ratings (Bradley–Terry, Elo scale, anchor planner-balanced = 0)

| # | agent | Elo | 95% CI | vs Nash mix | Nash weight |
|---|---|---|---|---|---|
| 1 | planner-balanced | 0 | [0, 0] | 0.0 pp | 25.8% |
| 2 | planner-long | -18 | [-70, 31] | 0.0 pp | 66.4% |
| 3 | planner-press | -20 | [-78, 32] | -0.0 pp | 2.8% |
| 4 | planner-wing | -23 | [-80, 30] | -0.0 pp | 5.0% |
| 5 | planner-block | -27 | [-76, 23] | -4.4 pp | 0.0% |
| 6 | planner-tiki | -79 | [-135, -21] | -7.7 pp | 0.0% |

## Win table (row beats column), ± ≈ 12.7 pp

| | planner-balanced | planner-long | planner-press | planner-wing | planner-block | planner-tiki |
|---|---|---|---|---|---|---|
| **planner-balanced** | — | 49.2% | 55.0% | 58.3% | 58.3% | 53.3% |
| **planner-long** | 50.8% | — | 48.3% | 46.7% | 53.3% | 59.2% |
| **planner-press** | 45.0% | 51.7% | — | 53.3% | 51.7% | 55.0% |
| **planner-wing** | 41.7% | 53.3% | 46.7% | — | 50.0% | 62.5% |
| **planner-block** | 41.7% | 46.7% | 48.3% | 50.0% | — | 64.2% |
| **planner-tiki** | 46.7% | 40.8% | 45.0% | 37.5% | 35.8% | — |

## Behaviour (pooled over each agent's matches)

| agent | possession | passes /10 poss. steps | pass run | pass compl. | pass len | turnovers /10 steps | shots /10 steps | conversion | dive-saved | won in opp. half | def. line | width |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| planner-balanced | 45.4% | 0.74 | 1.22 | 90.8% | 2.80 | 0.33 | 0.40 | 35.1% | 1.1% | 11.5% | 6.10 | 0.49 |
| planner-long | 39.7% | 1.08 | 1.38 | 77.7% | 3.36 | 0.39 | 0.34 | 31.2% | 2.2% | 16.3% | 6.18 | 0.45 |
| planner-press | 45.5% | 0.81 | 1.25 | 83.8% | 3.12 | 0.35 | 0.39 | 39.0% | 0.8% | 9.3% | 7.36 | 0.45 |
| planner-wing | 45.2% | 0.67 | 1.13 | 89.6% | 3.23 | 0.31 | 0.38 | 33.8% | 0.4% | 7.7% | 6.29 | 0.66 |
| planner-block | 36.4% | 0.49 | 1.25 | 86.7% | 2.78 | 0.30 | 0.33 | 29.8% | 1.8% | 14.4% | 4.96 | 0.48 |
| planner-tiki | 64.8% | 1.86 | 4.07 | 93.9% | 2.24 | 0.30 | 0.22 | 26.0% | 2.8% | 7.1% | 6.06 | 0.41 |

## Health (all points)

- points: 900; stages per point: mean 9.7, median 6, p90 22, max 60; over 20 stages: 11.4%
- matches with no goal within 60 stages: 10
- kickoff team wins the point: 56.9% (50% = no kickoff advantage)
- Blue wins the match: 56.9% (Blue always takes the first kickoff; with first-to-1 this equals the kickoff advantage)
