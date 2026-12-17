# Tour de France D3 Explorer

A buildless D3.js Overview with a geographic route map, stage elevation fingerprints,
and linked stage selection. Starts with the 2025 edition. Application text and code
comments are in English.

## Mapbox token

Create `js/config.local.js` (it is gitignored, so each person uses their own token):

```js
export const MAPBOX_TOKEN = 'pk.your-public-token';
```

Use a **public** token (starts with `pk.`) from account.mapbox.com, ideally URL-restricted
to `http://localhost:8000`. With no file, an invalid token, or no network access to Mapbox,
the app falls back to Leaflet/OpenStreetMap and logs why in the console.

## Run locally

From this directory:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000. Use an HTTP server rather than opening index.html directly.
D3 7.9.0 is included in `vendor/d3.v7.min.js`; no npm install or build is required.
Stop the server with Ctrl+C.

## Deploy to GitHub Pages

The repository includes `.github/workflows/pages.yml`, which publishes the site on
each push to `main` and can also be started from the **Actions** tab with
**Run workflow**. Before the first run, open **Settings → Pages** and set
**Source** to **GitHub Actions**. This one-time setting creates the Pages site
that `actions/deploy-pages` deploys to.

Because `js/config.local.js` is gitignored, add the value from that file as an
environment secret named `MAPBOX_TOKEN` in the `github-pages` environment before
running the workflow. The workflow injects it into the published
`js/config.local.js`; if the secret is omitted, the site still deploys with its
Leaflet fallback. The Mapbox token is a public browser token, so restrict it to
the deployed GitHub Pages domain in Mapbox settings.

## Structure

The app is a **shell**: a persistent map on the left and a swappable pane on the
right. Pages change the pane and move the map camera; the map is never rebuilt.
Every screen has a URL (hash router), so the back button and shared links work.

| URL | Page | Layout |
|---|---|---|
| `#/overview/2025` | Stages of an edition: type filters, fingerprint grid, jersey timeline | map + pane |
| `#/teams/2025` | Teams of an edition: ranking and team success chart | map + pane |
| `#/stage/2025/14` | Stage page: map flies to the stage | map + pane |
| any URL + `?rider=<rider-id>` | Rider over the current page | side panel |
| any URL + `?team=<team-id>` | Team over the current page | side panel |

The nav bar switches between Stages and Teams and picks the edition and the stage.
Clicking a fingerprint card or a route on the map opens its stage page. On a stage page the
left and right arrow keys move to the neighbouring stages. With a rider or team panel open, the
overview highlights the stages where they finished in the top 10.

## Files

- `index.html`: the shell (header with breadcrumb, map section, `#pane`, `#drawer`).
- `css/styles.css`: shell layout, breadcrumb, pane, drawer, responsive rules.
- `js/app.js`: boot, route dispatch, breadcrumb. Views are mounted into `#pane`.
- `js/router.js`: hash parsing, link builders (`hrefStage`, `hrefPanel`, ...), `setQuery`.
- `js/shell.js`: shared context (`ctx`), `ensureYear`, `interact` (hover and click), colours.
- `js/state.js`: year, selected and hovered stage, type filter, selected rider.
- `js/views/overview.js`, `stage.js`: one file per page. A view exports
  `{ id, mount(pane, params, isCurrent), unmount() }`.
- `js/views/profile.js`: stage elevation profile (axes, hover and keyboard cursor, readout
  with approximate grade). The cursor also drops a marker on the map via `setProfileMarker`.
- `js/drawer.js`: the side panel, opened by `?rider=` or `?team=`, closed by Esc or the
  button. Draws the rider; `js/team-panel.js` draws the team.
- `js/stats.js`: one edition's wins, top 10s, jersey days and best rank for every rider and team.
- `js/compare.js`: the side panel's distribution curve, drawn from `stats.js`.
- `js/jersey.js`: the four leader jerseys and their shirt icon.
- `js/history.js`: the rider panel's ranking history over each year's field
  (`data/processed/gc_gaps.json`, from `scripts/build_gc_gaps.py`).
- `js/data.js`: read-only loading, GPX/GeoJSON parsing, distance and elevation extraction.
- `js/map.js`: map facade. Picks the engine at start-up and re-exports `drawMap`,
  `updateMap`, `focusStage`, `resetMap`. Views only ever import from here.
- `js/map-mapbox.js`: Mapbox GL backend (3D terrain, hillshade, tilted camera, animated fly-to).
- `js/map-leaflet.js`: Leaflet + D3 overlay backend, used when there is no valid token.
- `js/config.local.js`: **gitignored**, holds your public Mapbox token (see below).
- `js/route-files.json`: route paths by edition and stage code (written by the script below).
- `scripts/build_results.py`: collects each stage's top 10 from Wikipedia (CC BY-SA 4.0) into
  `data/processed/stage_results.json`.
- `js/photos.js`: rider photos from Wikimedia Commons, looked up in the browser (needs network).
- `scripts/build_routes.py`: converts the GPX files into the JSON routes in
  `data/processed/routes/` that the app loads. Run `python3 scripts/build_routes.py`
  after adding or changing a GPX file.

To add a page: create `js/views/<name>.js`, add a route in `resolve()` in `js/app.js`,
and a link builder in `js/router.js`.

## Existing data and limitations

- Country polygons: `data/geography/countries.geojson`, used directly without downloads.
- Stage locations and results: `data/raw/TDF_Stages_History.csv`, read only. Stage 1
  of 2022 has conflicting rows; see `docs/data-notes.md` for how they are resolved.
- Routes: 105 GPX files, 21 per edition from 2022 through 2026. The app loads the
  GeoJSON copies in `data/processed/routes/`, which keep every point and the segment
  boundaries.
- All routes contain elevation samples. Missing elevations: 419 in 2022, 4 in 2023,
  778 in 2024, 268 in 2025, and 0 in 2026. The area generator breaks at missing
  elevations and between track segments; it does not interpolate these gaps.
- Distance is the sum of spherical distances between successive coordinates within
  each segment, using a mean Earth radius of 6371.0088 km. It is not official race
  distance. The profile uses actual recorded elevation in meters without smoothing.
- The stage page draws the edition's other stages behind the profile on one shared scale;
  **Compare stages** turns that off and fits the scale to the stage.
- All fingerprints share distance and elevation domains within the selected edition.
  Domains are calculated before filtering, so filters cannot distort comparison.
  Changing editions recalculates both domains; the scale note displays their ranges.
- Stage types are loaded from `data/processed/stage_types.csv`, keyed by edition and
  stage number. The file records Flat/Hilly/Mountain/ITT/TTT classifications from the
  published stage-characteristics tables. `scripts/build_results.py` refreshes the same
  classification while collecting stage results. If a stage GeoJSON supplies an explicit
  `properties.stage_type`, the loader accepts Flat/Hilly/Mountain/Mountainous/ITT/
  Individual time trial/TTT/Team time trial labels (case-insensitive).
- Dashed arrows show a conceptual connection from one stage finish to the next start,
  not a measured transfer itinerary or a cycling route. Filtering never creates a
  new connection between nonconsecutive stages.
- Start and finish locations label the recorded route endpoints. GPX endpoints may
  correspond to timing points rather than town centers; no city coordinates are invented.
- The request mentioned a reference image, but the attachment contained text only.
  The map/fingerprints/filter layout follows the written specification.

## Interaction

Hover or keyboard-focus a fingerprint or map route to highlight both linked views.
Click either to open the stage page, which shows the elevation profile; hover it (or focus it
and use the arrow keys, Home and End) to move a marker along the route on the map. The map zooms to that stage and dims the
others. Use the nav bar ("All stages") to return. Filters hide nonmatching
stages in both views. Drag/scroll the map to pan/zoom; Reset view re-fits it. The map
camera flies between pages with Mapbox (stage pages tilt the terrain and face the finish;
set `FACE_DIRECTION = false` in `js/map-mapbox.js` to keep north up). The Leaflet fallback
jumps instead. The Mapbox style is `outdoors-v12` with roads, transit and points of interest
hidden (see `CLUTTER` in `js/map-mapbox.js`), plus extra hillshade and 1.8x terrain
exaggeration. The overview is tilted 40 degrees so relief reads; the "3D relief" button
flattens it for comparing routes. With Mapbox, tilt and rotate with right-drag or Ctrl-drag. Map routes are
clickable but not keyboard-focusable; use the fingerprint cards for keyboard access.

## Lab patterns reused

Read from the supplied local `DataVisual-CSC_51052_EP` solutions:

- Lab 02 (`ex02_full.js`): D3 scales, SVG groups and explicit data binding.
- Lab 04 (`ex04_full.js`): shared numeric scales for comparisons and compact grouped charts.
- Lab 06-1 (`ex06-1_full.js`): `Promise.all`, geographic layers and a shared `geoPath`.
  This application uses geographic coordinates and `geoMercator`, not the lab's
  `geoIdentity` for already projected data.
- Lab 07 (`ex07_full.js`): geographic endpoint/link positioning and event-driven updates.

## Verification

Checked indexed file existence, GPX coordinate/elevation validity for all 105 routes,
source-file hashes, metropolitan France polygon winding, and English application text.
Browser and JavaScript-runtime tool access were declined, so rendered layout and
interactive execution have **not** been verified in this environment.

Suggested browser checks: 2025 loads 21 profiles; hover links both views; clicking
selects a yellow stage; All/Unknown preserve selection; unavailable type filters stay
disabled; years 2022–2026 update map and profiles; 2025 stage 3 displays elevation gaps.

D3 documentation: https://d3js.org/getting-started
D3 source/license: https://github.com/d3/d3/blob/v7.9.0/LICENSE
