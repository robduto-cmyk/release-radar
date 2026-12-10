# ReleaseRadar

A personal, non-commercial web app that shows the week's new movie and TV releases in a streaming-app layout, with real poster art from [TMDb](https://www.themoviedb.org/).

It's a static site: `index.html`, two small JS files, a stylesheet and a `data/` folder. There's no framework and no build step.

| Phone | Desktop |
|---|---|
| ![Home on a phone](docs/screenshot-phone-home.png) | ![Home on desktop](docs/screenshot-desktop-home.png) |
| ![Month page on a phone](docs/screenshot-phone-month.png) | ![Month page on desktop](docs/screenshot-desktop-month.png) |
| ![Year view on a phone](docs/screenshot-phone-year.png) | ![Year view on desktop](docs/screenshot-desktop-year.png) |

## What's in it

- **Home:** this week's hero pick, horizontally scrolling poster rows, and **Everything this month**, which lists every title in the current month, grouped by week.
- **Filter tabs:** This week · Theaters · Streaming · TV. They filter Home, Calendar and the month pages.
- **Week picker:** the week label in the header is a dropdown of every week in `data/`.
- **Details sheet:** tap any poster to see TMDb's overview, runtime or seasons, the release date and a watchlist toggle.
- **Bottom nav:**
  - **Home**
  - **Calendar:** the selected week, day by day.
  - **Year:** all 12 months at a glance. Tap a month to open its full page, "Everything in December 2026", with previous and next arrows.
  - **Watchlist:** saved titles, stored in `localStorage`.
  - **Radar:** everything dated in the next four months.
- **Search:** finds titles, studios, services and genres across every week and month.

### Browsing by category

Every title sits in one of three areas (Theaters, Streaming, TV) and one finer shelf:

| Area | Shelves |
|---|---|
| Theaters | Wide in theaters · Limited & festival · International cinema · Events, concerts & re-releases |
| Streaming | New on streaming · Rent or buy at home |
| TV | New series · New seasons & finales · Specials & live TV |

- **Home → Everything in December:** one scrolling row per shelf, each with **See all**.
- **Month page:** group by **Category**, **Week** or **Service** (Netflix, Hulu, In theaters, Rent or buy…), filter by **genre** with the chips, and use the shelf chips to jump down the page. The Theaters / Streaming / TV tabs narrow everything further.

## 1. Get a TMDb token

1. Create a free account at themoviedb.org.
2. Go to **Settings → API** and request an API key (choose "Personal" / non-commercial use).
3. Copy the long **API Read Access Token** (it starts with `eyJ…`). The app needs this token, not the short "API Key".

## 2. Add the token (it's never committed)

Use one of these:

- **Local file (recommended on your Mac):**
  ```sh
  cp config.example.js config.local.js
  # then paste your token into config.local.js
  ```
  `config.local.js` is in `.gitignore`.
- **Settings panel:** tap the ⚙︎ icon, paste the token and press **Save token**. The app checks the token with TMDb, then saves it in that browser's `localStorage`. Use this on your iPhone and on your hosted site.

If both are set, `config.local.js` wins.

## 3. Open it

**Quickest:** double-click `index.html`. It works straight from the folder, as long as `index.html` stays next to the `css/`, `js/` and `data/` folders. It reads its data from `data/bundle.js`, which `npm run index` and `npm run new-week` rebuild. If you edit a JSON file by hand, run `npm run index` afterwards so the double-click version picks up the change.

**Or serve it** (needed to open it from your iPhone):

```sh
npm start              # same as: npx serve . -l 3000
# or, with nothing installed:
python3 -m http.server 3000
```

Open http://localhost:3000.

**On your iPhone (same Wi-Fi):** find your Mac's address with `ipconfig getifaddr en0`, then open `http://<that-address>:3000` in Safari. Add your token in Settings, since `config.local.js` only applies on the Mac. Tip: Share → **Add to Home Screen** makes it feel like an app.

## 4. Host it on robsperduto.com

Upload these files and folders to any static host:

- `index.html`
- `css/`
- `js/`
- `data/`

Some ways to do that:

- **Subfolder of your existing site:** upload to something like `robsperduto.com/radar/`. All paths are relative, so it works from a subfolder.
- **GitHub Pages:** push this repo, turn on Pages in the repo settings, and point a subdomain (for example `radar.robsperduto.com`) at it with a CNAME record.
- **Netlify or Cloudflare Pages:** drag and drop the folder, then add your domain.

**Don't upload `config.local.js`.** Anything served to a browser is public. On the hosted site, paste your token in Settings once per device. TMDb read tokens are read-only, but they're still yours.

## Data

### Week files: `data/YYYY-MM-DD.json` (the Monday of the week)

```json
{
  "week": "2026-12-07",
  "label": "Week of Dec 7 – 13, 2026",
  "hero": {
    "title": "The Debut", "type": "movie", "year": 2026,
    "badges": ["Top pick", "Limited · Fri Dec 11"],
    "blurb": "One-line description.",
    "credits": "A24 · Comedy · 1h 45m · R"
  },
  "rows": [
    {
      "id": "top",
      "title": "Top picks this week",
      "tabs": ["all"],
      "items": [
        { "title": "The Debut", "type": "movie", "year": 2026, "badge": "A24",
          "meta": "Limited · Fri Dec 11", "date": "2026-12-11", "category": "theaters" }
      ]
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | Shown on the card, and used for the TMDb search. |
| `type` | yes | `movie` or `tv`. Decides whether `/search/movie` or `/search/tv` is used. |
| `year` | movies | Release year. It's passed to the movie search, which retries without it if nothing comes back. For TV it only helps rank the matches. |
| `badge` | – | The small label on the poster: studio or service. |
| `meta` | – | The one line under the title. |
| `date` | – | `YYYY-MM-DD`. Places the item in Calendar, the month view, the Year view and Radar. Items without a date show under "Sometime this week". |
| `category` | – | `theaters`, `streaming` or `tv`. Only needed in rows whose `tabs` aren't a single category, such as Top picks and On the radar. Otherwise it comes from the row. |
| `tmdbId` | – | Pins the exact TMDb match (every seeded title already has one). Use it for generic titles like "Ink", "Rose", "Bunker" or "Bad Day". Find the number in the title's TMDb URL, e.g. `themoviedb.org/movie/12345-ink` → `12345`. After adding one, use Settings → **Clear poster cache**. |
| `firstAirYear` | – | TV only. Filters the TV search to series that first aired that year. |
| `format` | – | The shelf: `wide`, `limited`, `international`, `event`, `streaming`, `digital`, `premiere`, `season` or `special`. If it's missing, the app works it out from `category` and the words in `meta` (for example "Limited", "re-release", "Season 3", "Rent or buy"). Non-English films in theaters go to International automatically. |
| `genres`, `lang` | – | Genres and original language from TMDb. `npm run enrich` fills them in, and the app looks them up itself when they're missing. |
| `highlight` | – | `true` puts the item in its month's poster strip on the Year page. |

A row's `tabs` decides where it shows. Use `all` for "This week", plus any of `theaters`, `streaming` and `tv`. A row with all four shows on every tab.

### Month files (optional): `data/months/YYYY-MM.json`

Use these for titles outside the weeks you've added, such as big releases earlier or later in the year:

```json
{
  "month": "2026-07",
  "label": "July 2026",
  "items": [
    { "title": "The Odyssey", "type": "movie", "year": 2026, "badge": "Universal",
      "meta": "In theaters · Fri Jul 17", "date": "2026-07-17", "category": "theaters", "highlight": true }
  ]
}
```

**How months are built:** a month's page, the Year page and "Everything this month" all merge every week file plus every month file, then keep the items dated in that month. Titles you add to a week appear in its month automatically, and a dated "On the radar" item lands in the right month.

> `data/months/2026-12.json` fills in December around the week files (Dec 1–6, extra titles in the week of Dec 7, and Dec 14–31) from TMDb's US release dates. The month files for January–November 2026 hold big theatrical releases only. Their dates were checked against TMDb's US theatrical dates on Dec 10, 2026. Add the streaming or TV titles you care about.

### `data/index.json`

A static host can't list folders, so the app reads this manifest of week and month files. Run `npm run index` after adding a file by hand. `npm run new-week` runs it for you.

## Adding a new week

### Option A: paste the digest into Claude

Copy this prompt, add your Monday digest under it and paste the result into `data/<monday>.json`:

> Here's this week's release digest. Turn it into a ReleaseRadar week JSON file following the schema in the README (the "Week files" section). Use the Monday of the week as `week`, and a label like "Week of Dec 14 – 20, 2026". Make these rows: "Top picks this week" (tabs `["all"]`, 4–6 items, each with a `category`), "In theaters Friday — wide" (`["theaters"]`), "Limited & festival" (`["theaters"]`), "New on streaming" (`["streaming"]`), "From theaters to home" (`["streaming"]`), "TV this week" (`["tv"]`), "On the radar" (`["all","theaters","streaming","tv"]`, each item with a `category`). Give every item `type`, `year`, `badge` (studio or service), a short `meta` like "Netflix · Fri Dec 18", and a `date` when the digest gives a day. Pick one hero with badges, a one-line blurb and a credits line. Output only the JSON.
>
> [paste digest here]

Then run `npm run enrich` (adds TMDb IDs, genres and language, and rebuilds the index) and reload. Check the "Pinned new TMDb matches" it prints for generic titles.

### Option B: start from last week

```sh
npm run new-week                 # copies the newest week to the next Monday
npm run new-week -- 2026-12-21   # or to a specific Monday
```

The script moves `week`, `label`, every `date`, and day text like "Fri Dec 11" forward, then updates `data/index.json`. Then replace the titles with the new week's releases.

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Serve the folder at http://localhost:3000 |
| `npm run new-week` | Copy the newest week to the next Monday with dates rolled forward |
| `npm run enrich` | Add `tmdbId`, `genres` and `lang` from TMDb to any title missing them (`-- --force` refreshes all) |
| `npm run index` | Rebuild `data/index.json` and `data/bundle.js` |

## Project layout

```
index.html            page shell, dialogs, bottom nav
css/styles.css        all styles (mobile-first)
js/tmdb.js            TMDb search/details, image URLs, localStorage cache
js/app.js             data loading, views, watchlist, settings, search
config.example.js     copy to config.local.js (git-ignored) for your token
data/index.json       manifest of week + month files
data/bundle.js        generated copy of all data (for double-click opening)
data/2026-12-07.json  a week
data/months/*.json    optional month files
scripts/              new-week, enrich and index helpers (Node 18+)
```

## TMDb

This product uses the TMDB API but is not endorsed or certified by TMDB. The app shows TMDb's logo and this notice in the footer, uses the API for personal, non-commercial purposes, and caches lookups in the browser to keep requests low. See TMDb's [API terms of use](https://www.themoviedb.org/api-terms-of-use).
