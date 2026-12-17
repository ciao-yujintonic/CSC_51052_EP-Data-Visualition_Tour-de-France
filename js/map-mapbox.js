// Mapbox GL backend: 3D terrain, tilted camera on stage pages, animated fly-to.
// Same interface as map-leaflet.js: init, dispose, drawMap, updateMap, focusStage, resetMap.
//
// Routes are native GeoJSON layers. Because the camera animates and the pane
// highlights are plain filters, hover/select cost almost nothing.
const d3 = window.d3;
const mapboxgl = window.mapboxgl;

// outdoors-v12 draws contour lines and relief colouring; light-v11 washed the relief out.
const STYLE = 'mapbox://styles/mapbox/outdoors-v12';
const SELECTED = '#efc916';
const TERRAIN_EXAGGERATION = 1.8;
// The overview is always tilted a little so relief reads.
const OVERVIEW_PITCH = 40;
const STAGE_PITCH = 60;
// Turn the camera to face the direction of travel on point-to-point stages.
// Set to false to always keep north up.
const FACE_DIRECTION = true;

const EMPTY = { type: 'FeatureCollection', features: [] };
let map, ready = false, byId = new Map(), raceBounds = null, hoveredByMap = null, last = {}, observer = null;

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lngLatBounds = coordinates => coordinates.reduce((b, c) => b.extend(c), new mapboxgl.LngLatBounds(coordinates[0], coordinates[0]));

function bearing(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export async function init(token) {
  mapboxgl.accessToken = token;
  map = new mapboxgl.Map({
    container: 'route-map', style: STYLE, center: [2.5, 46.5], zoom: 4.6,
    maxPitch: 75, antialias: true, cooperativeGestures: false,
    trackResize: false   // the observer below does it; Mapbox's own would look like the user moving the map
  });
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-left');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Mapbox style load timed out')), 20000);
    map.on('error', event => {
      const status = event.error?.status;
      if (!ready && (status === 401 || status === 403)) { clearTimeout(timer); reject(new Error(`Mapbox rejected the token (HTTP ${status})`)); }
      else if (ready) d3.select('#tile-status').property('hidden', false).text('Some map data could not load. Routes remain available.');
    });
    // style.load is enough to add sources and layers; tiles keep streaming in after that.
    map.once('style.load', () => { clearTimeout(timer); resolve(); });
  });
  addTerrainAndLayers();
  ready = true;
  map.on('movestart', () => d3.select('#tooltip').property('hidden', true));
  // Keep the framed route in view when the layout changes, unless the user moved the map.
  let height = map.getContainer().clientHeight, timer = 0;
  observer = new ResizeObserver(() => {
    map.resize();
    const now = map.getContainer().clientHeight;
    if (Math.abs(now - height) < 20) return;
    height = now;
    clearTimeout(timer);
    timer = setTimeout(() => reframe?.(), 150);
  });
  map.on('movestart', event => { if (event.originalEvent) reframe = null; });
  observer.observe(map.getContainer());
}

export function dispose() {
  observer?.disconnect();
  map?.remove();
  map = null;
  ready = false;
  bound = false;
}

// Keep the physical map (land cover, water, contours, relief, mountain names, borders)
// and drop road/transit/POI clutter that competes with the stage routes.
const CLUTTER = new Set(['road', 'structure', 'aeroway', 'poi_label', 'transit_stop_label', 'airport_label', 'motorway_junction', 'ferry']);
function hideClutter() {
  map.getStyle().layers
    .filter(layer => CLUTTER.has(layer['source-layer']))
    .forEach(layer => map.setLayoutProperty(layer.id, 'visibility', 'none'));
}

function addTerrainAndLayers() {
  hideClutter();
  const firstSymbol = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
  map.addSource('mapbox-dem', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
  map.setTerrain({ source: 'mapbox-dem', exaggeration: TERRAIN_EXAGGERATION });
  map.setFog({ range: [1, 12], color: '#f4f6f7', 'horizon-blend': 0.06 });
  // Routes sit below place labels so names stay readable.
  // A separate DEM source keeps hillshade at full resolution (terrain shares a lower-res one).
  map.addSource('mapbox-dem-hillshade', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
  map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'mapbox-dem-hillshade',
    paint: { 'hillshade-exaggeration': 0.75, 'hillshade-shadow-color': '#3f4a45', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5a6a62' } }, firstSymbol);
  ['routes', 'transfers', 'endpoints', 'labels', 'marker'].forEach(id => map.addSource(id, { type: 'geojson', data: EMPTY }));

  const round = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'transfers', type: 'line', source: 'transfers',
    paint: { 'line-color': '#9aa2a8', 'line-width': 1.2, 'line-dasharray': [2, 2] } }, firstSymbol);
  map.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: round,
    paint: { 'line-color': '#ffffff', 'line-width': 5.5, 'line-opacity': 0.85 } }, firstSymbol);
  map.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: round,
    paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 1 } }, firstSymbol);
  map.addLayer({ id: 'route-hover-casing', type: 'line', source: 'routes', layout: round, filter: ['==', ['get', 'id'], ''],
    paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.95 } }, firstSymbol);
  map.addLayer({ id: 'route-hover', type: 'line', source: 'routes', layout: round, filter: ['==', ['get', 'id'], ''],
    paint: { 'line-color': '#ffd43b', 'line-width': 6 } }, firstSymbol);
  map.addLayer({ id: 'route-selected-casing', type: 'line', source: 'routes', layout: round, filter: ['==', ['get', 'id'], ''],
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 } }, firstSymbol);
  map.addLayer({ id: 'route-selected', type: 'line', source: 'routes', layout: round, filter: ['==', ['get', 'id'], ''],
    paint: { 'line-color': SELECTED, 'line-width': 5.5 } }, firstSymbol);
  map.addLayer({ id: 'routes-hit', type: 'line', source: 'routes', layout: round,
    paint: { 'line-color': '#000000', 'line-width': 14, 'line-opacity': 0 } });
  map.addLayer({ id: 'endpoints', type: 'circle', source: 'endpoints',
    paint: {
      'circle-radius': 3.5, 'circle-stroke-width': 1.75,
      'circle-color': ['case', ['==', ['get', 'kind'], 'finish'], '#ffffff', ['get', 'color']],
      'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'finish'], ['get', 'color'], '#ffffff']
    } });
  map.addLayer({ id: 'profile-marker', type: 'circle', source: 'marker',
    paint: { 'circle-radius': 7, 'circle-color': '#ffffff', 'circle-stroke-color': '#233039', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'viewport' } });
  map.addLayer({ id: 'labels', type: 'symbol', source: 'labels',
    layout: {
      'text-field': ['get', 'name'], 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-size': 13,
      'text-anchor': ['get', 'anchor'], 'text-offset': [0.7, 0], 'text-allow-overlap': true, 'text-optional': true
    },
    paint: { 'text-color': '#263d49', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } });
}

// The elevation profile subscribes to this: fn(stageId, [lon, lat]) while the
// pointer is over a route, fn(null) when it leaves.
let routeCursor = null;
export function onRouteCursor(fn) { routeCursor = fn; }

export function setProfileMarker(coord) {
  if (!ready) return;
  map.getSource('marker').setData(coord ? { type: 'Feature', geometry: { type: 'Point', coordinates: coord }, properties: {} } : EMPTY);
}

export function drawMap(countries, stages, color, interact) {
  const available = stages.filter(stage => stage.route);
  byId = new Map(stages.map(stage => [stage.id, stage]));
  map.getSource('routes').setData({ type: 'FeatureCollection', features: available.map(stage => ({
    type: 'Feature', geometry: stage.route.geometry,
    properties: { id: stage.id, type: stage.type, color: color(stage.type) }
  })) });
  map.getSource('endpoints').setData({ type: 'FeatureCollection', features: available.flatMap(stage => ['first', 'last'].map(key => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: stage[key] },
    properties: { id: stage.id, type: stage.type, color: color(stage.type), kind: key === 'first' ? 'start' : 'finish' }
  }))) });
  const connections = [];
  stages.forEach((stage, i) => {
    const next = stages[i + 1];
    if (stage.last && next?.first && +next.code === +stage.code + 1) {
      connections.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [stage.last, next.first] }, properties: { from: stage.type, to: next.type } });
    }
  });
  map.getSource('transfers').setData({ type: 'FeatureCollection', features: connections });

  const all = available.flatMap(stage => stage.route.geometry.coordinates.flat());
  raceBounds = all.length ? lngLatBounds(all) : null;
  last = {};
  bindInteraction(interact);
  d3.select('#map-empty').property('hidden', available.length > 0);
  resetMap(0);
}

let boundInteract = null, bound = false;
function bindInteraction(interact) {
  boundInteract = interact;
  if (bound) return;
  bound = true;
  // The synthetic event gives the shared tooltip a pointer position.
  const synthetic = e => ({ clientX: e.originalEvent.clientX, clientY: e.originalEvent.clientY, currentTarget: map.getCanvas() });
  const stageAt = e => byId.get(e.features?.[0]?.properties?.id);
  map.on('mousemove', 'routes-hit', e => {
    const stage = stageAt(e);
    if (!stage) return;
    map.getCanvas().style.cursor = 'pointer';
    boundInteract(hoveredByMap === stage.id ? 'move' : 'hover', stage, synthetic(e));
    hoveredByMap = stage.id;
    routeCursor?.(stage.id, [e.lngLat.lng, e.lngLat.lat]);
  });
  map.on('mouseleave', 'routes-hit', e => {
    map.getCanvas().style.cursor = '';
    const stage = byId.get(hoveredByMap);
    hoveredByMap = null;
    routeCursor?.(null);
    if (stage) boundInteract('leave', stage, synthetic(e));
  });
  map.on('click', 'routes-hit', e => { const stage = stageAt(e); if (stage) boundInteract('select', stage, synthetic(e)); });
}

// Only touch the map when something actually changed.
function set(key, value, apply) {
  const json = JSON.stringify(value);
  if (last[key] === json) return;
  last[key] = json;
  apply(value);
}

export function updateMap(state, color, stages) {
  if (!ready || !map.getSource('routes')) return;
  const type = state.stageType;
  const matches = d => type === 'All' || d.type === type;
  const active = state.hoveredStageId || state.selectedStageId;
  const typeFilter = type === 'All' ? null : ['==', ['get', 'type'], type];
  ['routes-casing', 'routes-line', 'routes-hit', 'endpoints'].forEach(layer => set(`filter-${layer}`, typeFilter, f => map.setFilter(layer, f)));
  set('filter-transfers', type, () => map.setFilter('transfers', type === 'All' ? null : ['all', ['==', ['get', 'from'], type], ['==', ['get', 'to'], type]]));
  // Everything fades behind one active stage; with a panel open, only the stages
  // outside its top 10s do.
  set('dim', active ? [] : state.topTens ? [...state.topTens.keys()] : null, lit => {
    const fade = (full, dim) => !lit ? full : !lit.length ? dim : ['case', ['in', ['get', 'id'], ['literal', lit]], full, dim];
    map.setPaintProperty('routes-line', 'line-opacity', fade(1, 0.16));
    map.setPaintProperty('routes-casing', 'line-opacity', fade(0.85, 0.1));
    map.setPaintProperty('endpoints', 'circle-opacity', fade(1, 0.25));
    map.setPaintProperty('endpoints', 'circle-stroke-opacity', fade(1, 0.25));
  });
  set('hover', state.hoveredStageId || '', id => {
    const filter = ['==', ['get', 'id'], id];
    map.setFilter('route-hover-casing', filter);
    map.setFilter('route-hover', filter);
  });
  set('selected', state.selectedStageId || '', id => ['route-selected-casing', 'route-selected'].forEach(layer => map.setFilter(layer, ['==', ['get', 'id'], id])));

  const focus = stages.find(d => d.id === active && matches(d) && d.route);
  const visible = stages.filter(d => d.route && matches(d));
  const labels = focus ? [
    { point: focus.first, name: focus.start, anchor: 'bottom-left' },
    { point: focus.last, name: focus.finish, anchor: 'top-left' }
  ] : visible.length ? [
    { point: visible[0].first, name: visible[0].start, anchor: 'bottom-left' },
    { point: visible.at(-1).last, name: visible.at(-1).finish, anchor: 'top-left' }
  ] : [];
  set('labels', labels.map(l => [l.name, l.point]), () => map.getSource('labels').setData({ type: 'FeatureCollection',
    features: labels.filter(l => l.name !== 'Location unavailable').map(l => ({ type: 'Feature', geometry: { type: 'Point', coordinates: l.point }, properties: { name: l.name, anchor: l.anchor } })) }));
}

// Fly to a stage, tilted and (on point-to-point stages) facing the finish.
let reframe = null;   // repeats the last framing after a resize

export function focusStage(stage) {
  if (!ready) return;
  if (!stage?.route) return resetMap();
  map.resize();   // the page layout may have just changed
  reframe = () => focusStage(stage);
  const bounds = lngLatBounds(stage.route.geometry.coordinates.flat());
  const straightKm = d3.geoDistance(stage.first, stage.last) * 6371;
  map.fitBounds(bounds, {
    padding: Math.min(56, map.getContainer().clientHeight * .14), maxZoom: 11.5, pitch: STAGE_PITCH, essential: true,
    bearing: FACE_DIRECTION && straightKm > 25 ? bearing(stage.first, stage.last) : 0,
    duration: reduceMotion() ? 0 : 1800
  });
}

// Whole race, flat and north-up.
export function resetMap(duration = 1200) {
  if (!ready) return;
  map.resize();
  reframe = () => resetMap(0);
  const options = { padding: Math.min(35, map.getContainer().clientHeight * .08), maxZoom: 9, pitch: OVERVIEW_PITCH, bearing: 0, essential: true, duration: reduceMotion() ? 0 : duration };
  if (raceBounds) map.fitBounds(raceBounds, options);
  else map.jumpTo({ center: [2.5, 46.5], zoom: 4.6, pitch: OVERVIEW_PITCH, bearing: 0 });
}
