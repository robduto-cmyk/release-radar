#!/usr/bin/env node
// npm run enrich [-- --force]
// Adds tmdbId, genres and lang (original language) from TMDb to every title in data/ that's
// missing them, then rebuilds data/index.json + data/bundle.js. Genres power the genre filter;
// lang puts non-English films on the "International cinema" shelf.
// Token: TMDB_TOKEN env var, or the one in config.local.js.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from './build-index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const force = process.argv.includes('--force');

let token = process.env.TMDB_TOKEN;
if (!token && existsSync(join(ROOT, 'config.local.js'))) {
  const m = readFileSync(join(ROOT, 'config.local.js'), 'utf8').match(/tmdbToken:\s*['"]([^'"]+)['"]/);
  if (m && !/^PASTE/i.test(m[1])) token = m[1];
}
if (!token) { console.error('No TMDb token: set TMDB_TOKEN or fill in config.local.js.'); process.exit(1); }

const api = async (path, params = {}) => {
  const url = new URL('https://api.themoviedb.org/3' + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
  for (let i = 0; ; i++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, accept: 'application/json' } });
    if (res.status === 429 && i < 3) { await new Promise(r => setTimeout(r, 1500)); continue; }
    if (!res.ok) throw new Error(`TMDb ${res.status} for ${path}`);
    return res.json();
  }
};

// Same genre folding as js/tmdb.js
const SPLIT = { 'Action & Adventure': ['Action', 'Adventure'], 'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'],
  'War & Politics': ['War'], 'Science Fiction': ['Sci-Fi'], 'Kids': ['Family'], 'TV Movie': [] };
const genres = list => [...new Set((list || []).flatMap(g => SPLIT[g.name] || [g.name]))];
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

async function findId(it) {
  const type = it.type === 'tv' ? 'tv' : 'movie';
  const search = async params => (await api(`/search/${type}`, { query: it.title, include_adult: false, ...params })).results || [];
  let res = type === 'movie' ? await search({ year: it.year }) : await search({ first_air_date_year: it.firstAirYear });
  if (!res.length && (it.year || it.firstAirYear)) res = await search({});
  if (!res.length) return null;
  const exact = res.filter(r => norm(r.title || r.name) === norm(it.title));
  return (exact[0] || res[0]).id;
}

const cache = new Map();
async function details(type, id) {
  const k = `${type}/${id}`;
  if (!cache.has(k)) cache.set(k, api(`/${k}`));
  return cache.get(k);
}

let updated = 0, pinned = [], missing = [];
async function enrich(it) {
  if (!it || !it.title) return;
  if (!force && it.tmdbId && it.genres && it.lang) return;
  const type = it.type === 'tv' ? 'tv' : 'movie';
  if (!it.tmdbId) {
    const id = await findId(it);
    if (!id) { missing.push(it.title); return; }
    it.tmdbId = id; pinned.push(`${it.title} → ${id}`);
  }
  const d = await details(type, it.tmdbId);
  it.genres = genres(d.genres);
  it.lang = d.original_language || it.lang;
  if (type === 'movie' && !it.year && d.release_date) it.year = Number(d.release_date.slice(0, 4));
  updated++;
}

const files = [
  ...readdirSync(DATA).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f => join(DATA, f)),
  ...(existsSync(join(DATA, 'months')) ? readdirSync(join(DATA, 'months')).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).map(f => join(DATA, 'months', f)) : []),
];
for (const file of files) {
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const items = [doc.hero, ...(doc.rows || []).flatMap(r => r.items || []), ...(doc.items || [])].filter(Boolean);
  for (const it of items) await enrich(it);
  writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
}
buildIndex();
console.log(`Enriched ${updated} title entries across ${files.length} files.`);
if (pinned.length) console.log(`Pinned new TMDb matches (check these):\n  ${pinned.join('\n  ')}`);
if (missing.length) console.log(`No TMDb match for:\n  ${missing.join('\n  ')}`);
