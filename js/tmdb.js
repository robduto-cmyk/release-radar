/* TMDb client: search, details, image URLs and a localStorage cache.
 * Uses the API Read Access Token as a Bearer token. Never hardcode the token here. */
window.TMDB = (() => {
  'use strict';
  const API = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const PREFIX = 'rr:tmdb:v2:';
  const DAY = 24 * 60 * 60 * 1000;
  const TTL_HIT = 30 * DAY;     // found a match
  const TTL_MISS = 2 * DAY;     // nothing found yet (new titles get added to TMDb over time)
  const TTL_DETAILS = 3 * DAY;  // runtime, seasons, next episode

  let token = null;
  const inflight = new Map();

  // --- tiny concurrency limiter so a page of posters doesn't fire 60 requests at once
  let active = 0;
  const waiting = [];
  function limit(fn) {
    return new Promise((resolve, reject) => {
      const go = () => {
        active++;
        fn().then(resolve, reject).finally(() => { active--; if (waiting.length) waiting.shift()(); });
      };
      active < 4 ? go() : waiting.push(go);
    });
  }

  async function api(path, params = {}, tok = token) {
    if (!tok) { const e = new Error('No TMDb token'); e.status = 0; throw e; }
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
    return limit(async () => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${tok}`, accept: 'application/json' } });
        if (res.status === 429 && attempt < 2) { await new Promise(r => setTimeout(r, 1200 * (attempt + 1))); continue; }
        if (!res.ok) { const e = new Error(`TMDb ${res.status}`); e.status = res.status; throw e; }
        return res.json();
      }
    });
  }

  // --- cache
  function read(key) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      if (!v || Date.now() - v.t > v.ttl) return undefined;
      return v.d; // may be null = cached "not found"
    } catch { return undefined; }
  }
  function write(key, d, ttl) {
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), ttl, d })); } catch { /* storage full: skip */ }
  }
  function clearCache() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
    keys.forEach(k => localStorage.removeItem(k));
    return keys.length;
  }

  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
  const typeOf = item => (item.type === 'tv' ? 'tv' : 'movie');

  /** Cache key: type + title + year (+ pinned tmdbId). */
  function cacheKey(item) {
    return PREFIX + [typeOf(item), norm(item.title), item.year || '', item.tmdbId || ''].join('|');
  }

  function pick(results, item) {
    if (!results || !results.length) return null;
    const want = norm(item.title);
    const name = r => norm(r.title || r.name);
    const orig = r => norm(r.original_title || r.original_name);
    const year = r => Number((r.release_date || r.first_air_date || '').slice(0, 4)) || 0;
    const exact = results.filter(r => name(r) === want || orig(r) === want);
    const pool = exact.length ? exact : results.slice(0, 5);
    const score = r => (r.poster_path ? 4 : 0) + (item.year && year(r) === Number(item.year) ? 2 : 0);
    // keep TMDb's relevance order as the tie-breaker
    return pool.map((r, i) => ({ r, s: score(r), i })).sort((a, b) => b.s - a.s || a.i - b.i)[0].r;
  }

  // TMDb genre ids (movie + TV lists), folded into one set of names for filtering.
  const GENRE_IDS = {
    28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
    18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
    9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 10770: 'TV Movie', 53: 'Thriller', 10752: 'War',
    37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News', 10764: 'Reality',
    10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics',
  };
  const SPLIT = {
    'Action & Adventure': ['Action', 'Adventure'], 'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'],
    'War & Politics': ['War'], 'Science Fiction': ['Sci-Fi'], 'Kids': ['Family'], 'TV Movie': [],
  };
  function normalizeGenres(list) {
    const out = [];
    for (const g of list || []) {
      const name = typeof g === 'number' ? GENRE_IDS[g] : (g && g.name) || g;
      if (!name) continue;
      for (const n of SPLIT[name] || [name]) if (!out.includes(n)) out.push(n);
    }
    return out;
  }

  function slim(r, type) {
    return {
      genres: normalizeGenres(r.genres || r.genre_ids),
      lang: r.original_language || null,
      id: r.id, type,
      title: r.title || r.name,
      poster: r.poster_path || null,
      backdrop: r.backdrop_path || null,
      overview: r.overview || '',
      date: r.release_date || r.first_air_date || null,
    };
  }

  /** Find the TMDb match for a data item. Resolves to a slim result or null. */
  async function lookup(item) {
    const key = cacheKey(item);
    const cached = read(key);
    if (cached !== undefined) return cached;
    if (!token) return null;
    if (inflight.has(key)) return inflight.get(key);

    const type = typeOf(item);
    const p = (async () => {
      let r = null;
      if (item.tmdbId) {
        r = await api(`/${type}/${item.tmdbId}`);
      } else if (type === 'movie') {
        let res = await api('/search/movie', { query: item.title, year: item.year, include_adult: false });
        r = pick(res.results, item);
        if (!r && item.year) {
          res = await api('/search/movie', { query: item.title, include_adult: false });
          r = pick(res.results, item);
        }
      } else {
        // TV: a returning series' first-air year is rarely this year, so only filter if the data says so.
        let res = await api('/search/tv', { query: item.title, first_air_date_year: item.firstAirYear, include_adult: false });
        r = pick(res.results, item);
        if (!r && item.firstAirYear) {
          res = await api('/search/tv', { query: item.title, include_adult: false });
          r = pick(res.results, item);
        }
      }
      const out = r ? slim(r, type) : null;
      write(key, out, out ? TTL_HIT : TTL_MISS);
      return out;
    })().finally(() => inflight.delete(key));

    inflight.set(key, p);
    return p;
  }

  /** Lookup plus runtime / seasons / next episode, for the details sheet. */
  async function details(item) {
    const base = await lookup(item);
    if (!base) return null;
    const key = `${PREFIX}details|${base.type}|${base.id}`;
    let extra = read(key);
    if (extra === undefined) {
      const d = await api(`/${base.type}/${base.id}`);
      const ne = d.next_episode_to_air;
      extra = {
        overview: d.overview || base.overview,
        tagline: d.tagline || '',
        runtime: d.runtime || null,
        episodeRuntime: (d.episode_run_time && d.episode_run_time[0]) || null,
        seasons: d.number_of_seasons || null,
        episodes: d.number_of_episodes || null,
        status: d.status || null,
        genres: normalizeGenres(d.genres),
        nextEpisode: ne ? { date: ne.air_date, season: ne.season_number, episode: ne.episode_number } : null,
        lastAir: d.last_air_date || null,
      };
      write(key, extra, TTL_DETAILS);
    }
    return { ...base, ...extra };
  }

  /** Check a token against TMDb. Resolves true/false. */
  async function checkToken(tok) {
    try { const r = await api('/authentication', {}, tok); return !!r.success; }
    catch { return false; }
  }

  return {
    setToken: t => { token = t || null; },
    hasToken: () => !!token,
    lookup, details, checkToken, clearCache, normalizeGenres,
    img: (path, size = 'w342') => (path ? IMG + size + path : null),
    pageUrl: r => (r ? `https://www.themoviedb.org/${r.type}/${r.id}` : null),
  };
})();
