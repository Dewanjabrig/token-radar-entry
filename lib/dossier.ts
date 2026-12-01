// Dossier builder — packs the dashboard and its screenshots into the
// makefun/dossier/v1 record the entry ships with.
//
// The dossier is the entry's paper trail in one file: the dashboard sources
// in full, so a reviewer can read exactly what was graded, and the three
// screenshots as base64, so the graded views are frozen next to the code
// that produced them.

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export type ShotImage = {
  base64: string;
  media_type: string;
  name: string;
  sha256: string;
};

export type Dossier = {
  cover: number;
  images: ShotImage[];
  schema: string;
  text: string;
};

const SHOT_FILES = ["1-board.png", "2-detail.png", "3-filtered.png"];
const DASH_FILES = ["app.css", "app.js", "index.html"] as const;
const LANG_OF: Record<string, string> = {
  "app.css": "css",
  "app.js": "js",
  "index.html": "html",
};

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readShot(shotsDir: string, name: string): Promise<ShotImage | null> {
  try {
    const bytes = await readFile(path.join(shotsDir, name));
    return {
      base64: bytes.toString("base64"),
      media_type: "image/png",
      name,
      sha256: sha256Hex(bytes),
    };
  } catch {
    return null;
  }
}

// The screenshots, in their canonical order, skipping any that have not
// been taken yet. A dossier built before the screenshots exist carries an
// empty image list; re-running the build after the screenshots fills it.
export async function collectShots(shotsDir: string): Promise<ShotImage[]> {
  const found: ShotImage[] = [];
  for (const name of SHOT_FILES) {
    const shot = await readShot(shotsDir, name);
    if (shot) found.push(shot);
  }
  return found;
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

// The dossier text: a file inventory, then each dashboard source in full
// behind a fenced block, so the record is readable without unpacking.
export async function dossierText(dashDir: string): Promise<string> {
  const parts: string[] = ["## Dashboard", ""];
  const entries: Array<{ name: string; bytes: number; lines: number; body: string }> = [];
  let total = 0;
  for (const name of DASH_FILES) {
    const full = path.join(dashDir, name);
    const body = await readFile(full, "utf8");
    const bytes = Buffer.byteLength(body, "utf8");
    total += bytes;
    entries.push({ name, bytes, lines: countLines(body), body });
  }
  parts.push(`Files: ${entries.length} (${total} bytes)`);
  for (const e of entries) parts.push(`- ${e.name} (${e.bytes} bytes)`);
  parts.push("", "## Source", "");
  for (const e of entries) {
    parts.push(`### ${e.name}`, "");
    parts.push(`${e.bytes} bytes, ${e.lines} lines`, "");
    parts.push(`\`\`\`${LANG_OF[e.name]}`);
    parts.push(e.body.replace(/\n$/, ""));
    parts.push("```", "");
  }
  return parts.join("\n");
}

export async function buildDossier(
  dashDir: string,
  shotsDir: string,
): Promise<Dossier> {
  const [images, text] = await Promise.all([
    collectShots(shotsDir),
    dossierText(dashDir),
  ]);
  return { cover: 0, images, schema: "makefun/dossier/v1", text };
}

// Small helper main.ts uses to list what it is about to ship.
export async function listDir(dir: string): Promise<string[]> {
  const names = await readdir(dir);
  const out: string[] = [];
  for (const name of names.sort()) {
    const info = await stat(path.join(dir, name));
    if (info.isFile()) out.push(name);
  }
  return out;
}
