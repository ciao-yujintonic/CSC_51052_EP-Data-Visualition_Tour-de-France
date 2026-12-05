# Tour de France D3 Explorer

A buildless D3.js Overview with a geographic route map, stage elevation fingerprints,
and linked stage selection. Starts with the 2025 edition. Application text and code
comments are in English.

## Run locally

From this directory:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000. Use an HTTP server rather than opening index.html directly.
D3 7.9.0 is included in `vendor/d3.v7.min.js`; no npm install or build is required.
Stop the server with Ctrl+C.

## Files

- `index.html`: year selector, filters, map and fingerprints; no GC table or sidebars.
- `css/styles.css`: responsive layout and chart styling.
- `js/data.js`: read-only loading, GPX/GeoJSON parsing, distance and elevation extraction.
- `js/map.js`: one Mercator projection for country polygons, routes, endpoints and transfers.
- `js/app.js`: shared fingerprint scales, data binding, filters, tooltips and linked events.
- `js/state.js`: year, selected stage, hovered stage and type-filter state.
- `js/route-files.json`: existing route paths, grouped by edition and stage code.

## Existing data and limitations

- Country polygons: `data/geography/countries.geojson`, used directly without downloads.
- Stage locations: `data/raw/TDF_Stages_History.csv`, read only. Conflicting location
  records (2022 stage 1) are shown as unavailable rather than arbitrarily resolved.
- Routes: 105 GPX files, 21 per edition from 2022 through 2026. There are no separate
  stage GeoJSON files in the current checkout. GPX tracks are converted to GeoJSON
  **in memory**, preserving segment boundaries. The same loader accepts a stage
  GeoJSON path in the route index (LineString/MultiLineString).
- All routes contain elevation samples. Missing elevations: 419 in 2022, 4 in 2023,
  778 in 2024, 268 in 2025, and 0 in 2026. The area generator breaks at missing
  elevations and between track segments; it does not interpolate these gaps.
- Distance is the sum of spherical distances between successive coordinates within
  each segment, using a mean Earth radius of 6371.0088 km. It is not official race
  distance. The profile uses actual recorded elevation in meters without smoothing.
- All profiles share distance and elevation domains within the selected edition.
  Domains are calculated before filtering, so filters cannot distort comparison.
  Changing editions recalculates both domains; the scale note displays their ranges.
- There is **no stage type field** in the existing stage CSV or GPX tracks. Every
  stage is Unknown, rendered in blue-gray. Flat/Hilly/Mountain/ITT filters remain
  visible but disabled with an explanation. No classification is inferred. If a
  future stage GeoJSON supplies `properties.stage_type`, the loader accepts explicit
  Flat/Hilly/Mountain/Mountainous/ITT/Individual time trial labels (case-insensitive).
- Dashed arrows show a conceptual connection from one stage finish to the next start,
  not a measured transfer itinerary or a cycling route. Filtering never creates a
  new connection between nonconsecutive stages.
- Start and finish locations label the recorded route endpoints. GPX endpoints may
  correspond to timing points rather than town centers; no city coordinates are invented.
- The request mentioned a reference image, but the attachment contained text only.
  The map/fingerprints/filter layout follows the written specification.

## Interaction

Hover or keyboard-focus a fingerprint or map route to highlight both linked views.
Click either to select a stage; selection is yellow. Filters hide nonmatching stages
in both views but retain the selected stage ID, even when hidden. Changing edition
clears the stage selection. Drag/scroll the map to pan/zoom; Reset view resets zoom.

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
