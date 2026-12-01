# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Dewanjabrig/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Dewanjabrig/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token protocol radar: every protocol with at least $50M of TVL and no
token on record, ranked by an implied value, plus the 138 pre-token protocols
below that floor. Built for the make.fun token-radar-01 competition.

## Data

The sealed snapshot is DefiLlama's protocol index as of 2026-11-14: 758
protocols at or above $50M TVL. 40 of them are pre-token and form the
watchlist; 138 more pre-token protocols below the floor make the early radar;
24 live-token protocols are set aside with their market caps shown.

## Model (radar-2)

Each pre-token protocol is scored by one function of the snapshot figures:

```
implied = round( tvl x size multiple x (1 + clamp(change_7d, -80, +200) / 100 x 0.8)
                 x (0.55 + min(age_days, 1460) / 1460 x 0.6) )
```

The size multiple is tiered by TVL (0.45 under $100M, 0.38 under $500M, 0.32
under $1B, 0.26 under $5B, 0.20 above), with a small premium of +0.02 per extra
chain (at most +0.06). Age is the time since the protocol was first listed; an
unlisted age uses 365 days. Wrapped, staked and bridged products of other
protocols are left out of the early radar. No protocol name is special-cased.

Top of the board: Steakhouse Financial ($576.5M implied), Gauntlet ($351.4M),
Veda ($325.8M).

## Run it

Requires Node 22.18 or later. From this directory:

```
node main.ts --input <snapshot.json>
```

It writes `out/board.json`, `out/data.js`, the dashboard under `out/dashboard`,
and `out/dossier.json`. The dashboard is offline: open
`out/dashboard/index.html` in a browser. It has category, chain, minimum-TVL
and watchlist-only filters, plus a model sandbox that re-ranks the board live.

## Screenshots

`screenshots/` holds the three required views: the board, a protocol detail
view, and a filtered view, all 1280x900.

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
