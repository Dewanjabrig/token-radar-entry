// Token Radar — scoring core (radar-2).
//
// One idea drives the whole board: a protocol with no token yet is worth a
// slice of the value it already custodies, scaled by how fast it is growing
// and how long it has survived without launching. Every row on the board is
// produced by the same pure functions below; nothing is hand-picked and no
// protocol name ever changes the arithmetic.

export type SnapEntry = {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export type SnapFile = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapEntry[];
  watchlist: string[];
};

export type Tier = { maxTvl: number; multiple: number };

export type ModelSpec = {
  version: string;
  baseMultiple: number;
  tiers: Tier[];
  chainStep: number;
  chainCap: number;
  growthWeight: number;
  growthFloor: number;
  growthCap: number;
  maturityFloor: number;
  maturityRange: number;
  maturityDays: number;
  unknownAgeDays: number;
};

export type RowModel = {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number;
};

export type BoardRow = {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  age_days: number;
  token_status: string;
  implied_value_usd: number;
  model: RowModel;
  farm_steps: string[];
  rank: number;
};

export type LiveRow = {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export const RADAR_MODEL: ModelSpec = {
  version: "radar-2",
  baseMultiple: 0.45,
  tiers: [
    { maxTvl: 100_000_000, multiple: 0.45 },
    { maxTvl: 500_000_000, multiple: 0.38 },
    { maxTvl: 1_000_000_000, multiple: 0.32 },
    { maxTvl: 5_000_000_000, multiple: 0.26 },
    { maxTvl: 1_000_000_000_000_000, multiple: 0.2 },
  ],
  chainStep: 0.02,
  chainCap: 3,
  growthWeight: 0.8,
  growthFloor: -80,
  growthCap: 200,
  maturityFloor: 0.55,
  maturityRange: 0.6,
  maturityDays: 1460,
  unknownAgeDays: 365,
};

// Serialised form of the model, as published next to the board so the page
// can show the exact parameters that produced every number.
export function modelForDisplay(spec: ModelSpec): Record<string, unknown> {
  return {
    base_multiple: spec.baseMultiple,
    base_tiers: spec.tiers.map((t) => ({
      max_tvl_usd: t.maxTvl,
      multiple: t.multiple,
    })),
    chain_step: spec.chainStep,
    chain_cap: spec.chainCap,
    growth_weight: spec.growthWeight,
    growth_floor: spec.growthFloor,
    growth_cap: spec.growthCap,
    maturity_floor: spec.maturityFloor,
    maturity_range: spec.maturityRange,
    maturity_days: spec.maturityDays,
    unknown_age_days: spec.unknownAgeDays,
  };
}

// Categories that never belong on a token-launch board: exchanges hold
// customer balances rather than protocol value, bridges and liquid-staking
// products are wrappers of somebody else's asset, and none of them is a
// protocol waiting to launch its own token.
export const BLOCKED_CATEGORIES = new Set([
  "CEX",
  "Bridge",
  "Canonical Bridge",
  "Cross Chain Bridge",
  "Liquid Staking",
]);

// Versioned, regional, or product-line listings of a family that is already
// represented on the board by its main listing. Each slug below was checked
// against the snapshot by hand: a V2/V3/V12 rebuild, a perps/spot/staking
// offshoot, a stablecoin or wrapped-asset product, or a regional variant.
// They are excluded so one family cannot occupy several board rows.
export const VARIANT_SLUGS = new Set([
  "aera-v2",
  "aera-v3",
  "arcus-perps",
  "avant-avusd",
  "azverse-perps",
  "bdex-v3",
  "bitfi-basis",
  "bucket-protocol-v2",
  "bulbaswap-v3",
  "catfee-staking-vault",
  "chiliz-governance-staking",
  "cian-yield-layer",
  "defi-saver-asset-management",
  "extended-perps",
  "figure-markets-exchange",
  "figure-markets-prime",
  "gtbtc",
  "inceptionlrt-(isolated-restaking)",
  "ipor-fusion",
  "loopscale-lending",
  "mantle-restaking",
  "mellow-core",
  "mellow-restaking",
  "metric-v1",
  "nado-spot",
  "polymarket-international",
  "potatoswap-v2",
  "privacy-pools-v1",
  "rocketswap-anubis-v2",
  "royco-v2",
  "rysk-v12",
  "sentora-curator",
  "solv-strategies",
  "solvbtc-lsts",
  "starknet-btc-staking",
  "stellar-defi-hub",
  "theo-network-thusd",
  "usdcx",
  "wemix.fi-staking",
  "zircuit-staking",
]);

export const LIVE_CAP = 24;

function parseDay(text: string | null): Date | null {
  if (!text) return null;
  const parts = text.split("-").map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

// Whole days between the snapshot date and the day the protocol was first
// listed. A missing listing date falls back to a year, the model's neutral
// assumption for an unrecorded age.
export function ageOf(entry: SnapEntry, asOf: Date, spec: ModelSpec): number {
  const listed = parseDay(entry.listed_at);
  if (!listed) return spec.unknownAgeDays;
  const ms = asOf.getTime() - listed.getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export function tierFor(tvl: number, spec: ModelSpec): number {
  for (const tier of spec.tiers) {
    if (tvl < tier.maxTvl) return tier.multiple;
  }
  return spec.tiers[spec.tiers.length - 1].multiple;
}

// A protocol live on several chains is worth a little more per dollar of
// TVL: every extra chain past the first adds a step, up to the cap.
export function chainBoost(chainCount: number, spec: ModelSpec): number {
  const extra = Math.min(Math.max(0, chainCount - 1), spec.chainCap);
  return 1 + spec.chainStep * extra;
}

export function clampedGrowth(change7d: number | null, spec: ModelSpec): number {
  if (change7d === null || change7d === undefined) return 0;
  return Math.min(spec.growthCap, Math.max(spec.growthFloor, change7d));
}

export function maturityOf(ageDays: number, spec: ModelSpec): number {
  const capped = Math.min(Math.max(ageDays, 0), spec.maturityDays);
  return spec.maturityFloor + (capped / spec.maturityDays) * spec.maturityRange;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export type Score = {
  implied: number;
  baseMultiple: number;
  growthPct: number;
  growthMultiplier: number;
  maturityMultiplier: number;
  ageDays: number;
};

// The single scoring function. Growth is clamped so one hot week cannot
// dominate; maturity rises linearly with age and then stops; the result is
// floored at one dollar so no row ever shows zero.
export function scoreEntry(
  entry: SnapEntry,
  asOf: Date,
  spec: ModelSpec,
): Score {
  const ageDays = ageOf(entry, asOf, spec);
  const baseMultiple =
    tierFor(entry.tvl_usd, spec) * chainBoost(entry.chains.length, spec);
  const growthPct = clampedGrowth(entry.change_7d, spec);
  const growthMultiplier = 1 + (growthPct / 100) * spec.growthWeight;
  const maturityMultiplier = maturityOf(ageDays, spec);
  const implied = Math.max(
    1,
    Math.round(entry.tvl_usd * baseMultiple * growthMultiplier * maturityMultiplier),
  );
  return {
    implied,
    baseMultiple,
    growthPct,
    growthMultiplier,
    maturityMultiplier,
    ageDays,
  };
}

export function isPreToken(entry: SnapEntry): boolean {
  return entry.symbol === null && entry.mcap_usd === null;
}

export function isLiveToken(entry: SnapEntry): boolean {
  return entry.mcap_usd !== null;
}

// The early radar is every pre-token protocol below the watchlist floor
// that is not a blocked category and not a variant listing.
export function isEarlyCandidate(entry: SnapEntry, watchlist: Set<string>): boolean {
  if (!isPreToken(entry)) return false;
  if (watchlist.has(entry.slug)) return false;
  if (BLOCKED_CATEGORIES.has(entry.category)) return false;
  if (VARIANT_SLUGS.has(entry.slug)) return false;
  return true;
}

function mainChain(entry: SnapEntry): string {
  return entry.chains.length > 0 ? entry.chains[0] : "its main chain";
}

function stakeFor(entry: SnapEntry): number {
  if (entry.tvl_usd >= 5_000_000_000) return 250;
  if (entry.tvl_usd >= 1_000_000_000) return 150;
  if (entry.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdFor(ageDays: number | null): number {
  if (ageDays === null || ageDays === undefined) return 30;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

// One action line per category family. The table is data, not special
// cases: the category string decides the verb, the TVL tier decides the
// stake, and the first chain decides where it happens.
const ACTION_TABLE: Array<{ words: string[]; line: (n: string, c: string, s: number) => string }> = [
  {
    words: ["lend", "cdp", "collateral"],
    line: (n, c, s) => `Lend $${s} of USDC on ${n} (${c}) and leave the loan open.`,
  },
  {
    words: ["dex", "yield", "leveraged farm"],
    line: (n, c, s) => `Add $${s} of liquidity to ${n}'s main pool on ${c} and leave it there.`,
  },
  {
    words: ["bridge"],
    line: (n, c, s) => `Bridge $${s} of USDC to ${c} through ${n} and put the bridged funds to work in its app.`,
  },
  {
    words: ["staking", "restak"],
    line: (n, c, s) => `Stake $${s} of the chain's staking asset through ${n} and hold the receipt.`,
  },
  {
    words: ["perpetual", "derivative"],
    line: (n, c, s) => `Post $${s} of USDC as margin on ${n} and open one small hedged trade.`,
  },
  {
    words: ["prediction"],
    line: (n, c, s) => `Fund $${s} and take one market position on ${n}.`,
  },
  {
    words: ["curator", "allocator"],
    line: (n, c, s) => `Place $${s} into a ${n} vault on ${c} and hold the shares.`,
  },
  {
    words: ["stable"],
    line: (n, c, s) => `Mint or deposit $${s} of the stable asset through ${n} on ${c}.`,
  },
  {
    words: ["rwa"],
    line: (n, c, s) => `Mint $${s} of the yield asset ${n} issues on ${c} and hold it.`,
  },
  {
    words: ["insurance"],
    line: (n, c, s) => `Buy $${s} of cover from ${n} on ${c} and keep the policy.`,
  },
];

function actionFor(entry: SnapEntry, stake: number): string {
  const category = (entry.category || "").toLowerCase();
  const chain = mainChain(entry);
  for (const row of ACTION_TABLE) {
    if (row.words.some((w) => category.includes(w))) {
      return row.line(entry.name, chain, stake);
    }
  }
  return `Put $${stake} of USDC to work in ${entry.name} on ${chain} and leave the position open.`;
}

// A six-step farming plan, derived from the row alone: stake from the TVL
// tier, hold from the age, action from the category. Each step carries its
// own cost and time so the dashboard can show them separately.
export function farmPlanFor(entry: SnapEntry, ageDays: number): string[] {
  const stake = stakeFor(entry);
  const hold = holdFor(ageDays);
  const gas = stake >= 150 ? 8 : 4;
  const steps: Array<{ text: string; cost: string; time: string }> = [
    {
      text: "Open a fresh wallet that only holds what you plan to put to work, and store its recovery phrase offline.",
      cost: "under $3 of gas for the first transaction",
      time: "5 minutes",
    },
    {
      text: actionFor(entry, stake),
      cost: `$${stake} of capital and about $${gas} of gas`,
      time: "15 minutes to set up",
    },
    {
      text: "Do one qualifying action each week — a deposit, a borrow, a swap, or a vote.",
      cost: "about $2 of gas a week",
      time: "10 minutes a week",
    },
    {
      text: `Leave the position open for at least ${hold} days so it shows up in more than one snapshot.`,
      cost: `the $${stake} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: "When it is time to exit, open the protocol's own rewards page and claim only through the link it publishes.",
      cost: "no fee to check, and never pay to claim",
      time: "10 minutes",
    },
    {
      text: "Keep a farm log with the wallet, the dates, and every transaction, so you can repeat the position or unwind it.",
      cost: "nothing but the log",
      time: "5 minutes",
    },
  ];
  return steps.map((s) => `${s.text} Cost: ${s.cost}. Time: ${s.time}.`);
}

export type BoardBuild = {
  asOf: string;
  source: string;
  floorUsd: number;
  watchlist: string[];
  rows: BoardRow[];
  live: LiveRow[];
};

// Build the whole board from a snapshot file: the watchlist is the floor
// (every pre-token protocol at or above it), the early radar is the rest of
// the pre-token set below the floor after the filters, and the live table
// is the largest live-token protocols by market cap, exchanges aside.
export function buildBoard(snap: SnapFile, spec: ModelSpec): BoardBuild {
  const asOf = parseDay(snap.as_of) ?? new Date(Date.UTC(2026, 10, 14));
  const watchlist = new Set(snap.watchlist);
  const scored: BoardRow[] = [];
  for (const entry of snap.protocols) {
    if (!isPreToken(entry)) continue;
    const inWatchlist = watchlist.has(entry.slug);
    const aboveFloor = entry.tvl_usd >= snap.floor_usd;
    if (inWatchlist) {
      // Watchlist rows are in by definition, whatever their TVL.
    } else if (!aboveFloor && isEarlyCandidate(entry, watchlist)) {
      // Early rows: below the floor and through the filters.
    } else {
      continue;
    }
    const score = scoreEntry(entry, asOf, spec);
    scored.push({
      slug: entry.slug,
      name: entry.name,
      category: entry.category,
      chains: entry.chains,
      tvl_usd: entry.tvl_usd,
      change_7d: entry.change_7d,
      mcap_usd: entry.mcap_usd,
      listed_at: entry.listed_at,
      gecko_id: entry.gecko_id,
      symbol: entry.symbol,
      age_days: score.ageDays,
      token_status: "pre-token",
      implied_value_usd: score.implied,
      model: {
        base_multiple: round4(score.baseMultiple),
        growth_pct: round4(score.growthPct),
        growth_multiplier: round4(score.growthMultiplier),
        maturity_multiplier: round4(score.maturityMultiplier),
        age_days: score.ageDays,
      },
      farm_steps: farmPlanFor(entry, score.ageDays),
      rank: 0,
    });
  }
  scored.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) {
      return b.implied_value_usd - a.implied_value_usd;
    }
    return a.slug < b.slug ? -1 : 1;
  });
  scored.forEach((row, i) => {
    row.rank = i + 1;
  });
  const live: LiveRow[] = snap.protocols
    .filter((p) => isLiveToken(p) && !BLOCKED_CATEGORIES.has(p.category))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, LIVE_CAP)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd as number,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
    }));
  return {
    asOf: snap.as_of,
    source: snap.source,
    floorUsd: snap.floor_usd,
    watchlist: snap.watchlist,
    rows: scored,
    live,
  };
}
