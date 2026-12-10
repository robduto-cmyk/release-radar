#!/usr/bin/env node
// Rebuilds data/index.json from the files in data/ and data/months/.
// A static host can't list folders, so the app reads this manifest instead.
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export function buildIndex() {
  const weeks = readdirSync(DATA).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 10)).sort().reverse();
  const monthsDir = join(DATA, 'months');
  const months = existsSync(monthsDir)
    ? readdirSync(monthsDir).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 7)).sort()
    : [];
  const index = { weeks, months };
  writeFileSync(join(DATA, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { weeks, months } = buildIndex();
  console.log(`data/index.json: ${weeks.length} week(s), ${months.length} month file(s). Newest week: ${weeks[0] || 'none'}`);
}
