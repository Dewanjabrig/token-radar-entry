// Token Radar — entrypoint.
//
// Reads the sealed DefiLlama snapshot, scores every protocol with the
// radar-2 model, and writes the offline dashboard bundle:
//
//   out/board.json     the ranked rows, one object per protocol
//   out/data.js        the same board as window.RADAR for the dashboard
//   out/dashboard/     a copy of dashboard/ (the page itself)
//   out/screenshots/   copies of the three graded screenshots, when taken
//   out/dossier.json   the makefun/dossier/v1 record for the entry
//
// Usage:
//   node main.ts --input <snapshot.json> [--out <dir>]
//   [--shots <dir>] [--dash <dir>]
//
// With no flags it uses the kit snapshot next to this repository and the
// local out/, screenshots/ and dashboard/ directories. Run it again after
// taking the screenshots: the dossier picks the images up on the second run.

import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RADAR_MODEL,
  buildBoard,
  modelForDisplay,
  type SnapFile,
} from "./lib/model.ts";
import { buildDossier } from "./lib/dossier.ts";

const REPO = path.dirname(fileURLToPath(import.meta.url));

type Flags = {
  input: string;
  out: string;
  shots: string;
  dash: string;
};

function parseFlags(argv: string[]): Flags {
  const flags: Flags = {
    input: path.join(REPO, "..", "kit", "token-radar-01-kit", "input", "snapshot.json"),
    out: path.join(REPO, "out"),
    shots: path.join(REPO, "screenshots"),
    dash: path.join(REPO, "dashboard"),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--input" && next) {
      flags.input = next;
      i++;
    } else if (arg === "--out" && next) {
      flags.out = next;
      i++;
    } else if (arg === "--shots" && next) {
      flags.shots = next;
      i++;
    } else if (arg === "--dash" && next) {
      flags.dash = next;
      i++;
    } else if (arg === "--help" || arg === "-h") {
      console.log("node main.ts --input <snapshot.json> [--out <dir>] [--shots <dir>] [--dash <dir>]");
      process.exit(0);
    }
  }
  return flags;
}

function usd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  const snap = JSON.parse(
    await readFile(flags.input, "utf8"),
  ) as SnapFile;
  const board = buildBoard(snap, RADAR_MODEL);
  const earlySize = board.rows.filter((r) => !board.watchlist.includes(r.slug)).length;

  const dashOut = path.join(flags.out, "dashboard");
  const shotsOut = path.join(flags.out, "screenshots");
  await mkdir(dashOut, { recursive: true });
  await mkdir(shotsOut, { recursive: true });

  // The ranked rows on their own.
  await writeFile(
    path.join(flags.out, "board.json"),
    `${JSON.stringify({ rows: board.rows }, null, 2)}\n`,
    "utf8",
  );

  // The same board as a script the dashboard loads with no network.
  const payload = {
    as_of: board.asOf,
    source: board.source,
    floor_usd: board.floorUsd,
    model: modelForDisplay(RADAR_MODEL),
    model_version: RADAR_MODEL.version,
    watchlist: board.watchlist,
    watchlist_size: board.watchlist.length,
    board_size: board.rows.length,
    early_size: earlySize,
    live_size: board.live.length,
    rows: board.rows,
    live: board.live,
  };
  await writeFile(
    path.join(flags.out, "data.js"),
    `window.RADAR=${JSON.stringify(payload)};\n`,
    "utf8",
  );

  // The page itself, copied verbatim so out/ is self-contained.
  for (const name of ["app.css", "app.js", "index.html"]) {
    await copyFile(path.join(flags.dash, name), path.join(dashOut, name));
  }

  // Screenshots, when they exist: copied alongside the board.
  for (const name of ["1-board.png", "2-detail.png", "3-filtered.png"]) {
    try {
      await copyFile(path.join(flags.shots, name), path.join(shotsOut, name));
    } catch {
      // Not taken yet — the dossier run after the screenshots fills these in.
    }
  }

  // The dossier: dashboard sources plus whatever screenshots exist now.
  const dossier = await buildDossier(dashOut, flags.shots);
  await writeFile(
    path.join(flags.out, "dossier.json"),
    `${JSON.stringify(dossier, null, 2)}\n`,
    "utf8",
  );

  console.log(`snapshot ${board.asOf} (${snap.protocols.length} protocols)`);
  console.log(`board ${board.rows.length} rows (${board.watchlist.length} watchlist + ${earlySize} early), ${board.live.length} live set aside`);
  for (const row of board.rows.slice(0, 5)) {
    console.log(`#${row.rank} ${row.name} ${usd(row.implied_value_usd)}`);
  }
  console.log(`dossier images: ${dossier.images.length}`);
  console.log(`wrote ${flags.out}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
