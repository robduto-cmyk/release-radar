/* ReleaseRadar app. Vanilla JS, no build step.
 * Views (hash routes): #/home  #/calendar  #/year[/2026]  #/month/2026-12  #/watchlist  #/radar */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const TABS = [['all', 'This week'], ['theaters', 'Theaters'], ['streaming', 'Streaming'], ['tv', 'TV']];
  const CAT_LABEL = { theaters: 'Theaters', streaming: 'Streaming', tv: 'TV' };
  const LS_WATCH = 'rr:watchlist';
  const LS_TOKEN = 'rr:tmdbToken';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
  const ICON_LEFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';
  const ICON_RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

  const state = {
    index: { weeks: [], months: [] },
    weekId: null,
    week: null,
    tab: 'all',
    groupBy: (() => { try { return localStorage.getItem('rr:groupBy') || 'category'; } catch { return 'category'; } })(),
    genre: '',
    redrawMonth: null,
    route: 'home',
    renderId: 0,
    weekFiles: new Map(),   // id -> Promise<week json>
    all: null,              // Promise<all dated items across weeks + months>
  };

  // ---------------------------------------------------------------- dates
  const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const fmt = (d, o) => d.toLocaleDateString('en-US', o);
  const shortDate = s => fmt(parseDate(s), { weekday: 'short', month: 'short', day: 'numeric' });
  const longDate = s => fmt(parseDate(s), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const monthLabel = ym => fmt(parseDate(ym + '-01'), { month: 'long', year: 'numeric' });
  const monthName = ym => fmt(parseDate(ym + '-01'), { month: 'long' });
  const mondayOf = s => { const d = parseDate(s); return iso(addDays(d, -((d.getDay() + 6) % 7))); };
  const weekMonth = id => iso(addDays(parseDate(id), 3)).slice(0, 7); // the month that holds the week's Thursday
  function weekRange(id) {
    const s = parseDate(id), e = addDays(s, 6);
    const sm = fmt(s, { month: 'short' }), em = fmt(e, { month: 'short' });
    return `${sm} ${s.getDate()} – ${em === sm ? '' : em + ' '}${e.getDate()}`;
  }
  const weekLabel = id => `Week of ${weekRange(id)}, ${addDays(parseDate(id), 6).getFullYear()}`;
  const todayIso = () => iso(new Date());

  // ---------------------------------------------------------------- items
  const typeOf = it => (it.type === 'tv' ? 'tv' : 'movie');
  /** Stable identity for watchlist + dedupe: type|title|year. */
  const keyOf = it => [typeOf(it), String(it.title || '').trim().toLowerCase(), it.year || ''].join('|');

  function merge(a, b) {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) if (out[k] == null || out[k] === '') out[k] = v;
    return out;
  }

  function categoryOf(it, row) {
    if (it.category) return it.category;
    const tabs = (row && row.tabs || []).filter(t => t !== 'all');
    if (tabs.length === 1) return tabs[0];
    return typeOf(it) === 'tv' ? 'tv' : 'theaters';
  }

  /** Flatten a week's rows into unique items (an item can sit in several rows). */
  function weekItems(week) {
    const map = new Map();
    for (const row of week.rows || []) {
      for (const raw of row.items || []) {
        const it = { ...raw, category: categoryOf(raw, row), _week: week.week };
        const k = keyOf(it) + '@' + (it.date || '');
        map.set(k, map.has(k) ? merge(map.get(k), it) : it);
      }
    }
    return [...map.values()];
  }

  // Every rendered card gets an id that maps back to the exact item it shows.
  const registry = new Map();
  let regSeq = 0;
  const reg = it => { const id = 'i' + (++regSeq); registry.set(id, it); return id; };

  // ---------------------------------------------------------------- data loading
  // data/bundle.js holds a copy of every JSON file (written by `npm run index`), so the app
  // also works when index.html is opened by double-click, where browsers block fetch().
  function fromBundle(url) {
    const b = window.RELEASE_RADAR_BUNDLE;
    if (!b) return undefined;
    let m;
    if (url === 'data/index.json') return b.index;
    if ((m = url.match(/^data\/months\/(\d{4}-\d{2})\.json$/))) return b.months[m[1]];
    if ((m = url.match(/^data\/(\d{4}-\d{2}-\d{2})\.json$/))) return b.weeks[m[1]];
    return undefined;
  }
  async function getJSON(url) {
    if (location.protocol === 'file:') {
      const d = fromBundle(url);
      if (d) return JSON.parse(JSON.stringify(d));
      throw new Error(`${url} isn't in data/bundle.js — run npm run index`);
    }
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`${url} → ${res.status}`);
      return await res.json();
    } catch (e) {
      const d = fromBundle(url);
      if (d) return JSON.parse(JSON.stringify(d));
      throw e;
    }
  }
  function loadWeek(id) {
    if (!state.weekFiles.has(id)) {
      const p = getJSON(`data/${id}.json`);
      p.catch(() => state.weekFiles.delete(id));
      state.weekFiles.set(id, p);
    }
    return state.weekFiles.get(id);
  }

  /** All items from every week file and every month file, de-duplicated by title + date. */
  function loadAll() {
    if (state.all) return state.all;
    state.all = (async () => {
      const weekLists = await Promise.all(state.index.weeks.map(id => loadWeek(id).then(weekItems).catch(() => [])));
      const monthLists = await Promise.all(state.index.months.map(ym =>
        getJSON(`data/months/${ym}.json`)
          .then(m => (m.items || []).map(it => ({ ...it, category: it.category || categoryOf(it), _month: ym })))
          .catch(() => [])));
      const map = new Map();
      for (const it of [...weekLists.flat(), ...monthLists.flat()]) {
        // an undated weekly item belongs to that week; an undated month item to that month
        const when = it.date || (it._week ? it._week + '~' : (it._month ? it._month + '-99' : ''));
        const k = keyOf(it) + '@' + (it.date || it._week || it._month);
        const n = { ...it, _when: when };
        map.set(k, map.has(k) ? merge(map.get(k), n) : n);
      }
      return [...map.values()].sort((a, b) => a._when.localeCompare(b._when) || a.title.localeCompare(b.title));
    })();
    return state.all;
  }
  const itemMonth = it => (it.date ? it.date.slice(0, 7) : it._week ? weekMonth(it._week) : it._month || null);
  async function monthItems(ym) { return (await loadAll()).filter(it => itemMonth(it) === ym); }

  // ---------------------------------------------------------------- watchlist
  function getWatch() { try { return JSON.parse(localStorage.getItem(LS_WATCH)) || []; } catch { return []; } }
  function setWatch(list) { localStorage.setItem(LS_WATCH, JSON.stringify(list)); }
  const isSaved = it => getWatch().some(w => w.key === keyOf(it));
  function toggleWatch(it) {
    const list = getWatch();
    const k = keyOf(it);
    const i = list.findIndex(w => w.key === k);
    let saved;
    if (i >= 0) { list.splice(i, 1); saved = false; }
    else {
      const keep = ['title', 'type', 'year', 'badge', 'meta', 'date', 'category', 'tmdbId', 'blurb', 'credits'];
      const entry = { key: k, addedAt: Date.now() };
      keep.forEach(f => { if (it[f] != null) entry[f] = it[f]; });
      list.unshift(entry); saved = true;
    }
    setWatch(list);
    toast(saved ? `Added “${it.title}” to your watchlist` : `Removed “${it.title}” from your watchlist`);
    refreshSaved(k);
    if (state.route === 'watchlist') render();
  }
  function watchBtn(it, extraClass = '') {
    const saved = isSaved(it);
    return `<button class="btn btn-primary ${extraClass}" type="button" data-action="watch" data-id="${reg(it)}" aria-pressed="${saved}">${saved ? '✓ On watchlist' : '+ Watchlist'}</button>`;
  }
  function refreshSaved(k) {
    for (const el of $$('[data-action="watch"]')) {
      const it = registry.get(el.dataset.id);
      if (!it || keyOf(it) !== k) continue;
      const saved = isSaved(it);
      el.setAttribute('aria-pressed', saved);
      el.textContent = saved ? '✓ On watchlist' : '+ Watchlist';
    }
    for (const el of $$('.poster[data-id]')) {
      const it = registry.get(el.dataset.id);
      if (!it || keyOf(it) !== k) continue;
      const mark = $('.saved-mark', el);
      if (isSaved(it) && !mark) el.insertAdjacentHTML('beforeend', savedMark());
      if (!isSaved(it) && mark) mark.remove();
    }
  }
  const savedMark = () => `<span class="saved-mark"><span class="sr-only">On your watchlist</span>${ICON_CHECK}</span>`;

  // ---------------------------------------------------------------- markup helpers
  function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }

  function posterHTML(it, { badge = it.badge, size = 'w342' } = {}) {
    const id = reg(it);
    return `<span class="poster" data-id="${id}" data-size="${size}" style="--h:${hue(it.title)}">` +
      `<span class="poster-fallback" aria-hidden="true">${esc(it.title)}</span>` +
      (badge ? `<span class="card-badge">${esc(badge)}</span>` : '') +
      (isSaved(it) ? savedMark() : '') +
      `</span>`;
  }

  function cardHTML(it, { meta = it.meta } = {}) {
    return `<button class="card" type="button" data-open="${reg(it)}">` +
      posterHTML(it) +
      `<span class="card-title">${esc(it.title)}</span>` +
      (meta ? `<span class="card-meta">${esc(meta)}</span>` : '') +
      `</button>`;
  }

  function listItemHTML(it, { meta, tag = it.badge } = {}) {
    const m = meta ?? it.meta ?? '';
    return `<button class="list-item" type="button" data-open="${reg(it)}">` +
      posterHTML(it, { badge: null, size: 'w92' }) +
      `<span class="li-text"><span class="li-title">${esc(it.title)}</span>` +
      (m ? `<span class="li-meta">${esc(m)}</span>` : '') + `</span>` +
      (tag ? `<span class="li-tag">${esc(tag)}</span>` : '') +
      `</button>`;
  }

  function rowHTML(row) {
    const hid = 'row-' + esc(row.id || hue(row.title));
    return `<section class="row" aria-labelledby="${hid}">
      <div class="row-head">
        <h2 class="row-title" id="${hid}">${esc(row.title)}</h2>
        <div class="row-arrows">
          <button class="icon-btn" type="button" data-scroll="-1" aria-label="Scroll ${esc(row.title)} back">${ICON_LEFT}</button>
          <button class="icon-btn" type="button" data-scroll="1" aria-label="Scroll ${esc(row.title)} forward">${ICON_RIGHT}</button>
        </div>
      </div>
      <div class="scroller">${(row.items || []).map(it => cardHTML(it)).join('')}</div>
    </section>`;
  }

  function heroHTML(h) {
    const id = reg(h);
    const badges = (h.badges || []).map((b, i) => `<li class="badge${i === 0 ? ' accent' : ''}">${esc(b)}</li>`).join('');
    return `<section class="hero" aria-labelledby="heroTitle" style="--h:${hue(h.title)}">
      <div class="hero-media" data-hero="${id}"></div>
      <div class="hero-body">
        ${badges ? `<ul class="badges" aria-label="Highlights">${badges}</ul>` : ''}
        <h2 class="hero-title" id="heroTitle">${esc(h.title)}</h2>
        ${h.blurb ? `<p class="hero-blurb">${esc(h.blurb)}</p>` : ''}
        ${h.credits ? `<p class="hero-credits">${esc(h.credits)}</p>` : ''}
        <div class="btn-row">
          ${watchBtn(h)}
          <button class="btn btn-ghost" type="button" data-open="${id}">Details</button>
        </div>
      </div>
    </section>`;
  }

  function tokenNotice() {
    if (TMDB.hasToken()) return '';
    return `<div class="notice"><p>Add your TMDb token to load real posters.</p>
      <button class="btn btn-primary" type="button" data-action="settings">Add token</button></div>`;
  }

  const byTab = it => state.tab === 'all' || it.category === state.tab;
  const dateMeta = it => it.date ? `${shortDate(it.date)}${it.badge ? ' · ' + it.badge : ''}` : (it.meta || it.badge || '');

  /** Groups month items by week: [{label, items}] */
  function groupByWeek(items) {
    const groups = new Map();
    for (const it of items) {
      const wk = it.date ? mondayOf(it.date) : (it._week || 'tba');
      if (!groups.has(wk)) groups.set(wk, []);
      groups.get(wk).push(it);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([wk, list]) => ({ wk, label: wk === 'tba' ? 'Date to be announced' : weekRange(wk), items: list }));
  }

  // ---------------------------------------------------------------- browse categories
  // Finer-grained groups inside Theaters / Streaming / TV, in the order they appear.
  const GROUPS = [
    { key: 'wide', label: 'Wide in theaters', cat: 'theaters' },
    { key: 'limited', label: 'Limited & festival', cat: 'theaters' },
    { key: 'international', label: 'International cinema', cat: 'theaters' },
    { key: 'event', label: 'Events, concerts & re-releases', cat: 'theaters' },
    { key: 'streaming', label: 'New on streaming', cat: 'streaming' },
    { key: 'digital', label: 'Rent or buy at home', cat: 'streaming' },
    { key: 'premiere', label: 'New series', cat: 'tv' },
    { key: 'season', label: 'New seasons & finales', cat: 'tv' },
    { key: 'special', label: 'Specials & live TV', cat: 'tv' },
  ];
  const GROUP_BY_KEY = Object.fromEntries(GROUPS.map(g => [g.key, g]));

  /** An item's browse group. Uses `format` from the data if set, otherwise reads meta/badge. */
  function groupKeyOf(it) {
    const m = `${it.meta || ''} ${it.badge || ''}`.toLowerCase();
    let f = it.format;
    if (!f || !GROUP_BY_KEY[f]) {
      if (it.category === 'theaters') {
        f = /re-?release|imax|70mm|concert|event/.test(m) ? 'event'
          : /limited|oscar|festival/.test(m) ? 'limited' : 'wide';
      } else if (it.category === 'streaming') {
        f = /digital|rent|buy/.test(m) ? 'digital' : 'streaming';
      } else {
        f = /season|\bs\d+\b|finale/.test(m) ? 'season' : /\blive\b|special|awards/.test(m) ? 'special' : 'premiere';
      }
    }
    // non-English films in theaters get their own shelf
    if (it.category === 'theaters' && f !== 'event' && it.lang && it.lang !== 'en') f = 'international';
    return f;
  }

  function serviceOf(it) {
    if (it.category === 'theaters') return 'In theaters';
    if (groupKeyOf(it) === 'digital') return 'Rent or buy';
    const b = it.badge || 'Other';
    return ({ HBO: 'HBO Max', 'Apple TV+': 'Apple TV', 'Disney Plus': 'Disney+' })[b] || b;
  }

  const genresOf = it => it.genres || [];

  /** [{key, label, items}] for the chosen grouping. */
  function groupItems(items, by) {
    if (by === 'week') {
      return groupByWeek(items).map(g => ({ key: 'w-' + g.wk, label: g.label, items: g.items }));
    }
    if (by === 'service') {
      const map = new Map();
      items.forEach(it => { const k = serviceOf(it); if (!map.has(k)) map.set(k, []); map.get(k).push(it); });
      return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
        .map(([k, list]) => ({ key: 's-' + k.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label: k, items: list }));
    }
    return GROUPS.map(g => ({ key: g.key, label: g.label, items: items.filter(it => groupKeyOf(it) === g.key) }))
      .filter(g => g.items.length);
  }

  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function groupsHTML(groups) {
    return groups.map(g => `<section class="group" id="g-${esc(g.key)}" tabindex="-1">
      <h3 class="group-title">${esc(g.label)}<span class="count">${plural(g.items.length, 'title')}</span></h3>
      <div class="grid">${g.items.map(it => cardHTML(it, { meta: it.date ? shortDate(it.date) : it.meta })).join('')}</div>
    </section>`).join('');
  }

  /** Chip buttons that scroll to each group. */
  function jumpHTML(groups) {
    if (groups.length < 2) return '';
    return `<nav class="jump" aria-label="Jump to a section">${groups.map(g =>
      `<button class="jchip" type="button" data-jump="g-${esc(g.key)}">${esc(g.label)} <b>${g.items.length}</b></button>`).join('')}</nav>`;
  }

  function genreChipsHTML(items) {
    const counts = new Map();
    items.forEach(it => genresOf(it).forEach(g => counts.set(g, (counts.get(g) || 0) + 1)));
    if (!counts.size) return '';
    const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const chip = (val, label, n) => `<button class="gchip" type="button" data-genre="${esc(val)}" aria-pressed="${(state.genre || '') === val}">${esc(label)}${n != null ? ` <span>${n}</span>` : ''}</button>`;
    return `<div class="gchips" role="group" aria-label="Filter by genre">${chip('', 'All genres')}${list.map(([g, n]) => chip(g, g, n)).join('')}</div>`;
  }

  function groupBySwitchHTML() {
    const opts = [['category', 'Category'], ['week', 'Week'], ['service', 'Service']];
    return `<div class="seg" role="group" aria-label="Group titles by">${opts.map(([k, l]) =>
      `<button class="seg-btn" type="button" data-groupby="${k}" aria-pressed="${state.groupBy === k}">${l}</button>`).join('')}</div>`;
  }

  /** Look up genres/language on TMDb for items the data doesn't describe yet. Resolves true if anything changed. */
  async function fillMissingInfo(items) {
    if (!TMDB.hasToken()) return false;
    const todo = items.filter(it => !it.genres || !it.lang);
    if (!todo.length) return false;
    let changed = false;
    await Promise.all(todo.map(async it => {
      const r = await TMDB.lookup(it).catch(() => null);
      if (!r) return;
      if (!it.genres && r.genres && r.genres.length) { it.genres = r.genres; changed = true; }
      if (!it.lang && r.lang) { it.lang = r.lang; changed = true; }
    }));
    return changed;
  }

  // ---------------------------------------------------------------- views
  async function viewHome(view, rid) {
    const w = state.week;
    const rows = (w.rows || []).filter(r => state.tab === 'all' || (r.tabs || []).includes(state.tab));
    const ym = weekMonth(state.weekId);
    view.innerHTML = `<div class="wrap">
      ${tokenNotice()}
      ${state.tab === 'all' && w.hero ? heroHTML(w.hero) : ''}
      ${rows.map(rowHTML).join('') || `<p class="empty">Nothing in this category this week.</p>`}
      <section class="month-section" aria-labelledby="monthTitle" id="monthSection">
        <div class="row-head">
          <div>
            <h2 class="row-title" id="monthTitle">Everything in ${esc(monthName(ym))}</h2>
          </div>
          <a class="link-btn" href="#/month/${ym}">Browse the month ${ICON_RIGHT.replace('<svg', '<svg width="16" height="16"')}</a>
        </div>
        <div id="monthBody"><p class="muted">Loading…</p></div>
      </section>
    </div>`;
    hydrate(view);

    const all = await monthItems(ym);
    if (rid !== state.renderId) return;
    const drawMonth = () => {
      const items = all.filter(byTab);
      const body = $('#monthBody', view);
      if (!body) return;
      const groups = groupItems(items, 'category');
      body.innerHTML = groups.length
        ? `<p class="row-sub">${plural(items.length, 'title')} in ${groups.length} categories</p>` + groups.map(g => `<section class="row" aria-labelledby="mr-${g.key}">
            <div class="row-head">
              <h3 class="row-title" id="mr-${g.key}">${esc(g.label)} <span class="row-count">${g.items.length}</span></h3>
              <a class="link-btn" href="#/month/${ym}/${g.key}" aria-label="See all ${g.items.length} in ${esc(g.label)}">See all ${ICON_RIGHT.replace('<svg', '<svg width="16" height="16"')}</a>
            </div>
            <div class="scroller">${g.items.slice(0, 20).map(it => cardHTML(it, { meta: it.date ? shortDate(it.date) : it.meta })).join('')}</div>
          </section>`).join('')
        : `<p class="empty">Nothing for ${esc(monthName(ym))} in this category yet.</p>`;
      hydrate(body);
    };
    drawMonth();
    if (await fillMissingInfo(all) && rid === state.renderId) drawMonth();
  }

  function viewCalendar(view) {
    const items = weekItems(state.week).filter(byTab);
    const start = parseDate(state.weekId);
    const end = iso(addDays(start, 6));
    const today = todayIso();
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = iso(addDays(start, i));
      const list = items.filter(it => it.date === d);
      days.push(`<section class="day${d === today ? ' today' : ''}" aria-labelledby="d-${d}">
        <h2 class="day-head" id="d-${d}"><span class="dow">${fmt(parseDate(d), { weekday: 'long' })}</span> ${fmt(parseDate(d), { month: 'short', day: 'numeric' })}
          ${list.length ? `<span class="count">${list.length}</span>` : ''}</h2>
        ${list.length ? `<div class="list two-col">${list.map(it => listItemHTML(it)).join('')}</div>` : `<p class="day-empty">No releases.</p>`}
      </section>`);
    }
    const undated = items.filter(it => !it.date);
    const later = items.filter(it => it.date && it.date > end);
    view.innerHTML = `<div class="wrap">
      <div class="page-head"><h1 class="page-title">Calendar</h1><p class="page-sub">${esc(state.week.label || weekLabel(state.weekId))}</p></div>
      ${days.join('')}
      ${undated.length ? `<section class="day" aria-labelledby="d-tba"><h2 class="day-head" id="d-tba"><span class="dow">Sometime this week</span><span class="count">${undated.length}</span></h2>
        <div class="list two-col">${undated.map(it => listItemHTML(it)).join('')}</div></section>` : ''}
      ${later.length ? `<section class="day" aria-labelledby="d-later"><h2 class="day-head" id="d-later"><span class="dow">Coming up</span><span class="count">${later.length}</span></h2>
        <div class="list two-col">${later.map(it => listItemHTML(it, { meta: dateMeta(it), tag: CAT_LABEL[it.category] })).join('')}</div></section>` : ''}
    </div>`;
    hydrate(view);
  }

  async function viewYear(view, rid, yearArg) {
    view.innerHTML = `<div class="wrap"><div class="page-head"><h1 class="page-title">Year</h1><p class="page-sub">Loading…</p></div></div>`;
    const all = await loadAll();
    if (rid !== state.renderId) return;
    const thisYear = Number(weekMonth(state.weekId).slice(0, 4));
    const years = new Set([thisYear]);
    all.forEach(it => { const m = itemMonth(it); if (m) years.add(Number(m.slice(0, 4))); });
    const year = Number(yearArg) || thisYear;
    const currentYm = weekMonth(state.weekId);
    const yearItems = all.filter(it => (itemMonth(it) || '').startsWith(year + '-'));

    const cards = [];
    for (let m = 1; m <= 12; m++) {
      const ym = `${year}-${String(m).padStart(2, '0')}`;
      const list = yearItems.filter(it => itemMonth(it) === ym);
      const top = (list.some(it => it.highlight) ? list.filter(it => it.highlight) : list).slice(0, 3);
      const strip = [0, 1, 2].map(i => top[i] ? posterHTML(top[i], { size: 'w154' }) : `<span class="ph" aria-hidden="true"></span>`).join('');
      cards.push(`<a class="month-card${ym === currentYm ? ' current' : ''}" href="#/month/${ym}" aria-label="${esc(monthLabel(ym))}: ${list.length} title${list.length === 1 ? '' : 's'}">
        <span class="month-card-head"><span class="month-name">${esc(monthName(ym))}</span><span class="month-count">${list.length ? list.length + ' title' + (list.length === 1 ? '' : 's') : 'Nothing yet'}</span></span>
        <span class="month-strip" aria-hidden="true">${strip}</span>
        ${top.length ? `<ul class="month-top" aria-hidden="true">${top.map(it => `<li>${esc(it.title)}</li>`).join('')}</ul>` : ''}
      </a>`);
    }
    const ys = [...years].sort();
    view.innerHTML = `<div class="wrap">
      <div class="page-head">
        <h1 class="page-title">${year} release year</h1>
        <p class="page-sub">Every month at a glance. ${yearItems.length} titles tracked.</p>
      </div>
      ${ys.length > 1 ? `<div class="year-switch" role="group" aria-label="Choose year">${ys.map(y => `<a class="tab" href="#/year/${y}" ${y === year ? 'aria-current="page" style="background:var(--text);color:var(--bg)"' : ''}>${y}</a>`).join('')}</div>` : ''}
      <div class="months">${cards.join('')}</div>
    </div>`;
    hydrate(view);
  }

  async function viewMonth(view, rid, ym, focus) {
    if (!/^\d{4}-\d{2}$/.test(ym || '')) ym = weekMonth(state.weekId);
    if (focus && GROUP_BY_KEY[focus]) { state.groupBy = 'category'; state.genre = ''; }
    view.innerHTML = `<div class="wrap"><div class="page-head"><h1 class="page-title">${esc(monthLabel(ym))}</h1><p class="page-sub">Loading…</p></div></div>`;
    const allMonth = await monthItems(ym);
    if (rid !== state.renderId) return;
    const d = parseDate(ym + '-01');
    const prev = iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)).slice(0, 7);
    const next = iso(new Date(d.getFullYear(), d.getMonth() + 1, 1)).slice(0, 7);

    const draw = () => {
      const inTab = allMonth.filter(byTab);
      if (state.genre && !inTab.some(it => genresOf(it).includes(state.genre))) state.genre = '';
      const items = state.genre ? inTab.filter(it => genresOf(it).includes(state.genre)) : inTab;
      const groups = groupItems(items, state.groupBy);
      const showing = [state.tab !== 'all' ? CAT_LABEL[state.tab] : '', state.genre].filter(Boolean).join(' · ');
      view.innerHTML = `<div class="wrap">
        <div class="page-head">
          <a class="link-btn" href="#/year/${ym.slice(0, 4)}">${ICON_LEFT.replace('<svg', '<svg width="16" height="16"')} ${ym.slice(0, 4)}</a>
          <div class="page-nav">
            <h1 class="page-title">Everything in ${esc(monthLabel(ym))}</h1>
            <div class="pager">
              <a class="icon-btn" href="#/month/${prev}" aria-label="Previous month, ${esc(monthLabel(prev))}">${ICON_LEFT}</a>
              <a class="icon-btn" href="#/month/${next}" aria-label="Next month, ${esc(monthLabel(next))}">${ICON_RIGHT}</a>
            </div>
          </div>
          <p class="page-sub" role="status">${plural(allMonth.length, 'title')}${showing ? ` · showing ${items.length} in ${esc(showing)}` : ''}</p>
        </div>
        ${allMonth.length ? `<div class="browse-bar">
          <div class="browse-row"><span class="browse-label" aria-hidden="true">Group by</span>${groupBySwitchHTML()}</div>
          ${genreChipsHTML(inTab)}
          ${jumpHTML(groups)}
        </div>` : ''}
        ${items.length ? groupsHTML(groups) : `<div class="empty"><strong>Nothing here yet</strong>Add a week file or <code>data/months/${esc(ym)}.json</code> to fill this month. See the README.</div>`}
      </div>`;
      hydrate(view);
    };
    state.redrawMonth = draw;
    draw();
    if (focus) {
      const el = document.getElementById('g-' + focus);
      if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); }
    }
    if (await fillMissingInfo(allMonth) && rid === state.renderId) {
      const y = window.scrollY; draw(); window.scrollTo(0, y);
    }
  }

  function viewWatchlist(view) {
    const list = getWatch();
    view.innerHTML = `<div class="wrap">
      <div class="page-head"><h1 class="page-title">Watchlist</h1>
        <p class="page-sub">${list.length ? `${list.length} saved title${list.length === 1 ? '' : 's'}, newest first.` : ''}</p></div>
      ${list.length
        ? `<div class="grid" style="margin-top:16px">${list.map(it => cardHTML(it, { meta: it.date ? dateMeta(it) : it.meta })).join('')}</div>`
        : `<div class="empty"><strong>Your watchlist is empty</strong>Open any title and tap “+ Watchlist” to save it here.</div>`}
    </div>`;
    hydrate(view);
  }

  async function viewRadar(view, rid) {
    view.innerHTML = `<div class="wrap"><div class="page-head"><h1 class="page-title">On the radar</h1><p class="page-sub">Loading…</p></div></div>`;
    const all = await loadAll();
    if (rid !== state.renderId) return;
    const after = iso(addDays(parseDate(state.weekId), 6));
    const horizon = iso(addDays(parseDate(state.weekId), 120));
    const upcoming = all.filter(it => it.date && it.date > after && it.date <= horizon);
    const months = new Map();
    upcoming.forEach(it => { const m = it.date.slice(0, 7); if (!months.has(m)) months.set(m, []); months.get(m).push(it); });
    view.innerHTML = `<div class="wrap">
      <div class="page-head"><h1 class="page-title">On the radar</h1>
        <p class="page-sub">What's coming after ${esc(weekRange(state.weekId))}, for the next four months.</p></div>
      ${upcoming.length ? [...months.entries()].map(([m, list]) => `<section class="day" aria-labelledby="r-${m}">
          <h2 class="day-head" id="r-${m}"><span class="dow">${esc(monthLabel(m))}</span><span class="count">${list.length}</span></h2>
          <div class="list two-col">${list.map(it => listItemHTML(it, { meta: dateMeta(it), tag: CAT_LABEL[it.category] })).join('')}</div>
        </section>`).join('')
        : `<div class="empty"><strong>Nothing on the radar yet</strong>Add dated items to a week's “On the radar” row or to a month file.</div>`}
    </div>`;
    hydrate(view);
  }

  // ---------------------------------------------------------------- posters (lazy)
  let tokenErrorShown = false;
  function onTmdbError(e) {
    if ((e.status === 401 || e.status === 403) && !tokenErrorShown) {
      tokenErrorShown = true;
      toast('TMDb rejected the token. Check it in Settings.');
    }
    return null;
  }

  async function fillPoster(el) {
    el.dataset.done = '1';
    const it = registry.get(el.dataset.id);
    if (!it) return;
    const r = await TMDB.lookup(it).catch(onTmdbError);
    if (!r || !r.poster) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => { img.classList.add('loaded'); el.classList.add('has-img'); };
    img.src = TMDB.img(r.poster, el.dataset.size || 'w342');
    el.prepend(img);
  }

  async function fillHero(el) {
    el.dataset.done = '1';
    const it = registry.get(el.dataset.hero);
    const r = await TMDB.lookup(it).catch(onTmdbError);
    const path = r && (r.backdrop || r.poster);
    if (!path) return;
    const img = new Image();
    img.alt = '';
    img.onload = () => img.classList.add('loaded');
    img.src = TMDB.img(path, r.backdrop ? 'w780' : 'w342');
    el.appendChild(img);
  }

  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => {
        for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); fillPoster(e.target); }
      }, { rootMargin: '300px 400px' })
    : null;

  function hydrate(root) {
    if (!TMDB.hasToken()) return;
    $$('.poster[data-id]:not([data-done])', root).forEach(el => (io ? io.observe(el) : fillPoster(el)));
    $$('[data-hero]:not([data-done])', root).forEach(fillHero);
  }

  // ---------------------------------------------------------------- details sheet
  function fmtRuntime(m) { if (!m) return null; const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; }

  function sheetHTML(it, d) {
    const facts = [];
    if (it.date) facts.push(['Release', longDate(it.date)]);
    if (it.meta) facts.push(['This week', it.meta]);
    if (it.badge) facts.push([it.category === 'theaters' ? 'Studio' : 'Where', it.badge]);
    if (d) {
      if (d.type === 'movie' && d.runtime) facts.push(['Runtime', fmtRuntime(d.runtime)]);
      if (d.type === 'tv' && d.seasons) facts.push(['Seasons', `${d.seasons} season${d.seasons === 1 ? '' : 's'}${d.episodes ? ` · ${d.episodes} episodes` : ''}`]);
      if (d.type === 'tv' && d.nextEpisode && d.nextEpisode.date) facts.push(['Next episode', `S${d.nextEpisode.season} E${d.nextEpisode.episode} · ${shortDate(d.nextEpisode.date)}`]);
      if (d.type === 'tv' && d.episodeRuntime) facts.push(['Episode length', fmtRuntime(d.episodeRuntime)]);
      if (d.date && (d.type === 'tv' || !it.date)) facts.push([d.type === 'tv' ? 'First aired' : 'Release (TMDb)', longDate(d.date)]);
      if (d.genres && d.genres.length) facts.push(['Genre', d.genres.slice(0, 3).join(', ')]);
    }
    if (it.credits) facts.push(['Credits', it.credits]);

    let overview;
    if (d && d.overview) overview = d.overview;
    else if (it.blurb) overview = it.blurb;
    else if (!TMDB.hasToken()) overview = 'Add your TMDb token in Settings to see the overview.';
    else if (d === undefined) overview = 'Loading from TMDb…';
    else overview = 'TMDb doesn’t have an overview for this title yet.';

    const backdrop = d && d.backdrop ? `<img src="${esc(TMDB.img(d.backdrop, 'w780'))}" alt="">` : '';
    const badges = [CAT_LABEL[it.category], typeOf(it) === 'tv' ? 'Series' : 'Film'].filter(Boolean)
      .map(b => `<li class="badge">${esc(b)}</li>`).join('');
    return `<div class="sheet-backdrop" style="--h:${hue(it.title)}">${backdrop}</div>
      <div class="sheet-main">
        ${posterHTML(it, { size: 'w342' })}
        <div class="sheet-head">
          <h2 class="sheet-title" id="sheetTitle">${esc(it.title)}</h2>
          <ul class="badges">${badges}</ul>
        </div>
      </div>
      <div class="sheet-content">
        ${d && d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ''}
        <p class="overview">${esc(overview)}</p>
        <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      </div>
      <div class="sheet-actions">
        ${watchBtn(it)}
        ${d ? `<a class="btn btn-ghost" href="${esc(TMDB.pageUrl(d))}" target="_blank" rel="noopener">View on TMDb</a>` : ''}
      </div>`;
  }

  async function openSheet(it) {
    const dlg = $('#sheet');
    const body = $('#sheetBody');
    const token = Symbol();
    dlg._token = token;
    body.innerHTML = sheetHTML(it, TMDB.hasToken() ? undefined : null);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    hydrate(body);
    if (!TMDB.hasToken()) return;
    const d = await TMDB.details(it).catch(onTmdbError);
    if (dlg._token !== token || !dlg.open) return;
    body.innerHTML = sheetHTML(it, d);
    hydrate(body);
  }

  // ---------------------------------------------------------------- search
  async function runSearch(q) {
    const out = $('#searchResults');
    const count = $('#searchCount');
    q = q.trim().toLowerCase();
    if (!q) { out.innerHTML = ''; count.textContent = ''; return; }
    const pool = [...weekItems(state.week), ...(await loadAll())];
    const seen = new Set();
    const hits = pool.filter(it => {
      const hay = `${it.title} ${it.badge || ''} ${it.meta || ''} ${genresOf(it).join(' ')}`.toLowerCase();
      const k = keyOf(it) + '@' + (it.date || '');
      if (!hay.includes(q) || seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 40);
    out.innerHTML = hits.length
      ? hits.map(it => listItemHTML(it, { meta: dateMeta(it), tag: CAT_LABEL[it.category] })).join('')
      : `<p class="empty">No matches for “${esc(q)}”.</p>`;
    count.textContent = `${hits.length} result${hits.length === 1 ? '' : 's'}`;
    hydrate(out);
  }

  // ---------------------------------------------------------------- settings / token
  function resolveToken() {
    const cfg = (window.RELEASE_RADAR_CONFIG || {}).tmdbToken;
    if (cfg && !/^PASTE/i.test(cfg)) return { token: cfg.trim(), source: 'config' };
    const ls = localStorage.getItem(LS_TOKEN);
    if (ls) return { token: ls, source: 'settings' };
    return { token: null, source: null };
  }
  function applyToken() {
    const { token } = resolveToken();
    TMDB.setToken(token);
    tokenErrorShown = false;
  }
  function settingsStatus(msg, cls = '') {
    const s = $('#tokenStatus');
    s.className = 'status ' + cls;
    s.textContent = msg;
  }
  function openSettings() {
    const { source } = resolveToken();
    $('#tokenInput').value = '';
    if (source === 'config') settingsStatus('Using the token from config.local.js. A token saved here is only used when that file is missing (for example on your hosted site).', 'ok');
    else if (source === 'settings') settingsStatus('A token is saved in this browser.', 'ok');
    else settingsStatus('No token yet. Posters show as coloured cards until you add one.');
    $('#settings').showModal();
  }

  // ---------------------------------------------------------------- UI chrome
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function renderTabs() {
    $('#tabs').innerHTML = TABS.map(([id, label]) =>
      `<button class="tab" type="button" data-tab="${id}" aria-pressed="${state.tab === id}">${label}</button>`).join('');
  }

  function renderWeekSelect() {
    $('#weekSelect').innerHTML = state.index.weeks.map(id =>
      `<option value="${id}"${id === state.weekId ? ' selected' : ''}>${esc(weekLabel(id))}</option>`).join('');
  }

  function parseRoute() {
    const [name = 'home', arg, arg2] = location.hash.replace(/^#\/?/, '').split('/');
    return { name: ['home', 'calendar', 'year', 'month', 'watchlist', 'radar'].includes(name) ? name : 'home', arg, arg2 };
  }

  async function render() {
    const { name, arg, arg2 } = parseRoute();
    const changed = name !== state.route || location.hash !== state.lastHash;
    state.lastHash = location.hash;
    state.route = name;
    const rid = ++state.renderId;
    const view = $('#view');
    const nav = name === 'month' ? 'year' : name;
    $$('.bottom-nav a').forEach(a => a.dataset.nav === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    $('#tabs').hidden = !['home', 'calendar', 'month'].includes(name);
    $('#weekPicker').hidden = ['year', 'month', 'watchlist'].includes(name);
    const titles = { home: 'This week', calendar: 'Calendar', year: 'Year', month: 'Month', watchlist: 'Watchlist', radar: 'Radar' };
    document.title = `${titles[name]} · ReleaseRadar`;
    try {
      if (name === 'home') await viewHome(view, rid);
      else if (name === 'calendar') viewCalendar(view);
      else if (name === 'year') await viewYear(view, rid, arg);
      else if (name === 'month') await viewMonth(view, rid, arg, arg2);
      else if (name === 'watchlist') viewWatchlist(view);
      else if (name === 'radar') await viewRadar(view, rid);
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="wrap"><p class="empty"><strong>Something went wrong</strong>${esc(e.message)}</p></div>`;
    }
    if (changed && !(name === 'month' && arg2)) { window.scrollTo(0, 0); }
  }

  async function selectWeek(id) {
    state.weekId = id;
    state.week = await loadWeek(id);
    renderWeekSelect();
    render();
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-open],[data-action],[data-tab],[data-scroll],[data-close],[data-groupby],[data-genre],[data-jump]');
    if (!t) return;
    if (t.dataset.open) {
      const it = registry.get(t.dataset.open);
      if (!it) return;
      const search = $('#search');
      if (search.open) search.close();
      openSheet(it);
    } else if (t.dataset.action === 'watch') {
      const it = registry.get(t.dataset.id);
      if (it) toggleWatch(it);
    } else if (t.dataset.action === 'settings') {
      openSettings();
    } else if (t.dataset.tab) {
      state.tab = t.dataset.tab;
      renderTabs();
      render();
    } else if (t.dataset.scroll) {
      const sc = t.closest('.row').querySelector('.scroller');
      sc.scrollBy({ left: Number(t.dataset.scroll) * sc.clientWidth * 0.85, behavior: 'smooth' });
    } else if (t.dataset.groupby) {
      state.groupBy = t.dataset.groupby;
      try { localStorage.setItem('rr:groupBy', state.groupBy); } catch { /* ignore */ }
      if (state.redrawMonth) state.redrawMonth();
    } else if (t.hasAttribute('data-genre')) {
      state.genre = t.dataset.genre;
      if (state.redrawMonth) {
        state.redrawMonth();
        const chip = document.querySelector(`.gchip[data-genre="${CSS.escape(state.genre)}"]`);
        if (chip) { chip.focus({ preventScroll: true }); chip.scrollIntoView({ block: 'nearest', inline: 'center' }); }
      }
    } else if (t.dataset.jump) {
      const el = document.getElementById(t.dataset.jump);
      if (el) { el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); el.focus({ preventScroll: true }); }
    } else if (t.hasAttribute('data-close')) {
      t.closest('dialog').close();
    }
  });

  // close a dialog when its backdrop is tapped
  $$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

  $('#weekSelect').addEventListener('change', e => selectWeek(e.target.value));
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#searchBtn').addEventListener('click', () => {
    $('#search').showModal();
    $('#searchInput').focus();
    $('#searchInput').select();
  });
  let searchTimer;
  $('#searchInput').addEventListener('input', e => { clearTimeout(searchTimer); searchTimer = setTimeout(() => runSearch(e.target.value), 120); });

  $('#saveToken').addEventListener('click', async () => {
    const val = $('#tokenInput').value.trim();
    if (!val) { settingsStatus('Paste your token first.', 'err'); return; }
    settingsStatus('Checking with TMDb…');
    const ok = await TMDB.checkToken(val);
    if (!ok) { settingsStatus('TMDb didn’t accept that token. Make sure it’s the long “API Read Access Token”.', 'err'); return; }
    localStorage.setItem(LS_TOKEN, val);
    applyToken();
    $('#tokenInput').value = '';
    settingsStatus(resolveToken().source === 'config'
      ? 'Saved, but config.local.js has a token too, so that one is used here.'
      : 'Token saved. Loading posters…', 'ok');
    render();
  });
  $('#removeToken').addEventListener('click', () => {
    localStorage.removeItem(LS_TOKEN);
    applyToken();
    settingsStatus(resolveToken().source === 'config' ? 'Removed. Still using the token from config.local.js.' : 'Token removed from this browser.');
    render();
  });
  $('#clearCache').addEventListener('click', () => {
    const n = TMDB.clearCache();
    toast(`Cleared ${n} cached lookup${n === 1 ? '' : 's'}`);
    render();
  });

  window.addEventListener('hashchange', render);

  // ---------------------------------------------------------------- boot
  function loadConfig() {
    return new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'config.local.js';
      s.onload = s.onerror = () => resolve();
      document.head.appendChild(s);
    });
  }

  async function init() {
    renderTabs();
    await loadConfig();
    applyToken();
    try {
      state.index = await getJSON('data/index.json');
    } catch (e) {
      $('#view').innerHTML = `<div class="wrap"><div class="empty"><strong>Couldn't load data/index.json</strong>
        Make sure the whole release-radar folder is unzipped (index.html needs the data, js and css folders next to it), then run <code>npm run index</code>. See the README.</div></div>`;
      return;
    }
    state.index.weeks = (state.index.weeks || []).slice().sort().reverse();
    state.index.months = (state.index.months || []).slice().sort();
    if (!state.index.weeks.length) { $('#view').innerHTML = '<p class="empty">No weeks in data/index.json yet.</p>'; return; }
    await selectWeek(state.index.weeks[0]);
  }

  init();
})();
