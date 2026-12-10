#!/usr/bin/env node
// npm run new-week [-- 2026-12-14] [-- --force]
// Copies the newest week file to the next Monday (or the date you give), rolling dates forward:
// "week", "label", every "date" field, and day text like "Fri Dec 11" in meta/badges/blurbs.
// Then rebuilds data/index.json. Replace the titles with the new week's releases afterwards.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from './build-index.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const args = process.argv.slice(2);
const force = args.includes('--force');
const target = args.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = d => d.toISOString().slice(0, 10);
const add = (d, n) => new Date(d.getTime() + n * 86400000);
const label = d => {
  const e = add(d, 6), sm = MONTHS[d.getUTCMonth()], em = MONTHS[e.getUTCMonth()];
  return `Week of ${sm} ${d.getUTCDate()} – ${em === sm ? '' : em + ' '}${e.getUTCDate()}, ${e.getUTCFullYear()}`;
};

const index = buildIndex();
const latest = index.weeks[0];
if (!latest) { console.error('No week files in data/. Create one first (see README).'); process.exit(1); }

const from = parse(latest);
const to = target ? parse(target) : add(from, 7);
const shift = Math.round((to - from) / 86400000);
const out = join(DATA, `${iso(to)}.json`);
if (existsSync(out) && !force) { console.error(`${out} already exists. Pass --force to overwrite.`); process.exit(1); }

// "Fri Dec 11" -> "Fri Dec 18". The year is taken from the source week (a December
// week rolling into January is handled because we shift real dates, not text).
const dayText = new RegExp(`\\b(${DAYS.join('|')}) (${MONTHS.join('|')}) (\\d{1,2})\\b`, 'g');
function rollText(s) {
  return s.replace(dayText, (m, _dow, mon, day) => {
    let y = from.getUTCFullYear();
    const mi = MONTHS.indexOf(mon);
    if (mi < from.getUTCMonth() - 6) y++; // e.g. "Jan 3" mentioned in a December week
    const d = add(new Date(Date.UTC(y, mi, Number(day))), shift);
    return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  });
}
function roll(node, keyName) {
  if (Array.isArray(node)) return node.map(n => roll(n, keyName));
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, roll(v, k)]));
  }
  if (typeof node === 'string') {
    if (keyName === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(node)) return iso(add(parse(node), shift));
    return rollText(node);
  }
  return node;
}

const src = JSON.parse(readFileSync(join(DATA, `${latest}.json`), 'utf8'));
const next = roll(src);
next.week = iso(to);
next.label = label(to);
writeFileSync(out, JSON.stringify(next, null, 2) + '\n');
buildIndex();
console.log(`Created data/${iso(to)}.json from ${latest} (dates moved ${shift} days).`);
console.log('Now replace the titles with this week\'s releases (or paste the digest into Claude using the README prompt).');
