# NEST v4 — Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/endarfernandes/makefun-token-radar-01-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/endarfernandes/makefun-token-radar-01-v4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01)
bounty ($1,325). It reads a sealed DefiLlama snapshot of 758 protocols, finds the ones that still record
no token, and ranks them by **expected value: launch odds × value if it launches**. The cover leads with
the evidence: a KPI integrity strip, the best-farm lane by net per hour, an odds-vs-value scatter, and
the category breakdown — then the board.

## The model

- **Value if it launches** — a Huber fit of ln(market cap) on the snapshot's own 92 traded comps.
  Kept terms: size curve (ln TVL) + shrunk category effect + size×age interaction. Held-out miss
  **×3.16 leave-one-out / ×2.05 walk-forward** (flat median multiple: ×4.65 / ×4.46); nested 10-fold
  re-selection, which re-runs the term choice inside every fold, misses by **×3.31**. Every candidate
  term — chain count, growth, age, size squared, growth split by sign, a coin-flip control — joins
  only when it lowers **both** held-out misses. Ranges come from the held-out misses: P25–P75 covers
  49% of real caps leave-one-out and 54% walk-forward (honest is about one half).
- **Launch odds** — a logistic fit over the 442 peers the house rule keeps (outcome: records a token),
  turned into the chance of a token within 2 years given none so far. Kept terms: years listed,
  category token share (shrunk), size, 7-day growth, chain count, age squared, negative growth, and
  whether a listing date is recorded. Brier **0.182 (10-fold) / 0.202 (walk-forward)**, AUC
  **0.796 / 0.707**, against a base-rate Brier of 0.313.
- **The board** — 198 rows: the 40-protocol watchlist, 138 early protocols below the $50M floor, and
  20 off-list protocols (a parent protocol is recorded for them) at a stated ×0.5 haircut. Total
  implied value $1.01B. Top of the board: Steakhouse Financial ($28.5M), Gauntlet ($22.7M),
  Veda ($18.2M).
- **Farm plans** — every row carries a costed, timed plan under a stated scenario: 10% of the implied
  value goes to users, an active farmer's qualifying actions earn 10× a passive deposit's share, the
  ticket scales with size ($500–$5,000) held for 26 weeks (a points season), capital charged 2% a
  year, and FARM needs $20 of net per hour of work. Verdicts: **95 FARM, 80 MARGINAL, 23 SKIP**.
  The top of the board is not the best farm — the cover's best-farm lane (BounceBit Prime, +$64/h)
  is where a farmer acts.
- **Proof, not promises** — the dashboard re-runs the same model file in the browser and checks every
  row against board.json; the parity badge says whether it matches. The methodology section prints
  the term-evidence tables, the nested picks, the range honesty, and the full 758-protocol ledger.

A protocol is described as recording no token, never as having none: the snapshot is DefiLlama's
record, not proof. USDD and Bittensor dTAO record no token in this snapshot although tokens under
those names trade; the board follows the snapshot's record.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22+, standard library only. Deterministic: the same input gives the same bytes out.
Screenshots are taken with headless Chromium over the DevTools protocol (see the run notes).
