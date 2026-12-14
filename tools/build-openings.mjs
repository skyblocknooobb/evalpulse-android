#!/usr/bin/env node
// Builds app/src/main/assets/openings.tsv from the Lichess chess-openings dataset (CC0).
// Output lines: "<placement> <side>\t<ECO>\t<name>". Run: node tools/build-openings.mjs
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const C = createRequire(import.meta.url)('../app/src/main/assets/chess-core.js');
const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../app/src/main/assets/openings.tsv');

export function rowsToEntries(tsvText) {
  const entries = new Map();
  for (const line of tsvText.split('\n').slice(1)) {
    if (!line.trim()) continue;
    const [eco, name, pgn] = line.split('\t');
    const r = C.parsePgn(pgn);
    if (r.error || !r.moves.length) { console.warn('skip', eco, name, r.error); continue; }
    const fen = r.moves[r.moves.length - 1].fen.split(' ');
    entries.set(`${fen[0]} ${fen[1]}`, { eco, name });
  }
  return entries;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = new Map();
  for (const f of ['a', 'b', 'c', 'd', 'e']) {
    const res = await fetch(`${BASE}${f}.tsv`);
    if (!res.ok) throw new Error(`Failed to download ${f}.tsv: HTTP ${res.status}`);
    for (const [k, v] of rowsToEntries(await res.text())) all.set(k, v); // later (longer) lines win ties
  }
  if (all.size < 2000) throw new Error(`Only ${all.size} openings parsed; refusing to write a broken book`);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, [...all].map(([k, v]) => `${k}\t${v.eco}\t${v.name}`).join('\n') + '\n');
  console.log(`Wrote ${all.size} openings to ${OUT}`);
}
