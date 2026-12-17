// Leaflet + D3 overlay backend. Fallback when no Mapbox token is configured.
const d3 = window.d3;
const L = window.L;
let map, root, routeGroups, transfers, cityLabels, raceBounds, path;

// Lab 09: all overlay positions use Leaflet's layer coordinate system.
function projection(coordinates) {
  const point = map.latLngToLayerPoint([coordinates[1], coordinates[0]]);
  return [point.x, point.y];
}

function createMap() {
  map = L.map('route-map', { zoomAnimation: false, worldCopyJump: true });
  // Standard browser caching and Referer behavior; no prefetch or offline download.
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, minZoom: 2, detectRetina: false, keepBuffer: 0,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  let tileFailures = 0;
  tiles.on('loading', () => { tileFailures = 0; });
  tiles.on('tileerror', () => {
    tileFailures++;
    d3.select('#tile-status').property('hidden', false).text('Some map tiles could not load. Routes remain available.');
  });
  tiles.on('load', () => {
    d3.select('#tile-status').property('hidden', tileFailures === 0);
  });
  map.setView([46.5, 2.5], 5);
  // Leaflet manages this SVG's viewport as the map moves. D3 owns its marks.
  L.svg().addTo(map);
  const svg = d3.select(map.getPanes().overlayPane).select('svg');
  // Keep full paths available during a drag; only the map container clips them.
  svg.style('overflow', 'visible');
  svg.append('defs').append('marker').attr('id', 'transfer-arrow')
    .attr('viewBox', '0 0 8 8').attr('refX', 7).attr('refY', 4)
    .attr('markerWidth', 5).attr('markerHeight', 5).attr('orient', 'auto')
    .append('path').attr('d', 'M0,0 L8,4 L0,8').attr('fill', '#9aa2a8');
  root = svg.select('g').append('g').attr('class', 'stage-overlay');
  const transform = d3.geoTransform({ point: function(lon, lat) {
    const point = map.latLngToLayerPoint([lat, lon]);
    this.stream.point(point.x, point.y);
  } });
  path = d3.geoPath().projection(transform);
  map.on('zoom viewreset moveend resize', redraw);
  map.on('movestart zoomstart', () => d3.select('#tooltip').property('hidden', true));
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(map.getContainer());
}

function redraw() {
  if (!routeGroups) return;
  routeGroups.selectAll('.route, .route-casing, .route-hit').attr('d', d => path(d.route));
  routeGroups.select('circle').attr('cx', d => projection(d.first)[0]).attr('cy', d => projection(d.first)[1]);
  routeGroups.select('rect').attr('x', d => projection(d.last)[0]-3).attr('y', d => projection(d.last)[1]-3);
  transfers.attr('d', d => `M${projection(d.source.last)}L${projection(d.target.first)}`);
  cityLabels.selectAll('text').attr('x', d => projection(d.point)[0]+7).attr('y', d => projection(d.point)[1]+d.offset);
}

export function onRouteCursor() { /* not supported in the fallback */ }
let profileMarker = null;
export function setProfileMarker(coord) {
  if (!map) return;
  if (!coord) { if (profileMarker) { map.removeLayer(profileMarker); profileMarker = null; } return; }
  const latlng = [coord[1], coord[0]];
  if (profileMarker) profileMarker.setLatLng(latlng);
  else profileMarker = L.circleMarker(latlng, { radius: 6, color: '#233039', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(map);
}

export function init() { /* created lazily in drawMap */ }

export function drawMap(countries, stages, color, interact) {
  // Retain the existing interface; do not duplicate OSM country boundaries.
  if (!map) createMap();
  root.selectAll('*').remove();
  routeGroups = null;
  const available = stages.filter(d => d.route);
  raceBounds = L.latLngBounds([]);
  available.forEach(stage => {
    const geometry = stage.route.geometry;
    const segments = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    segments.forEach(segment => segment.forEach(point => raceBounds.extend([point[1], point[0]])));
  });
  resetMap();
  const connections = [];
  stages.forEach((stage, i) => {
    const next = stages[i+1];
    if (stage.last && next?.first && +next.code === +stage.code + 1) connections.push({ source: stage, target: next });
  });
  transfers = root.append('g').selectAll('path').data(connections).enter().append('path')
    .attr('class', 'transfer').attr('marker-end', 'url(#transfer-arrow)')
    .attr('d', d => `M${projection(d.source.last)}L${projection(d.target.first)}`);
  routeGroups = root.append('g').attr('id', 'routes').selectAll('g').data(available, d => d.id).enter().append('g');
  routeGroups.append('path').attr('class', 'route-casing').attr('d', d => path(d.route)).attr('stroke', '#ffffff');
  routeGroups.append('path').attr('class', 'route').attr('d', d => path(d.route)).attr('stroke', d => color(d.type));
  routeGroups.append('path').attr('class', 'route-hit').attr('d', d => path(d.route))
    .attr('tabindex', 0).attr('role', 'button').attr('aria-label', d => `Stage ${d.code}: ${d.start} to ${d.finish}`)
    .on('pointerenter', (event,d) => interact('hover', d, event))
    .on('pointermove', (event,d) => interact('move', d, event))
    .on('pointerleave', (event,d) => interact('leave', d, event))
    .on('focus', (event,d) => interact('hover', d, event))
    .on('blur', (event,d) => interact('leave', d, event))
    .on('click', (event,d) => interact('select', d, event))
    .on('keydown', (event,d) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); interact('select', d, event); } });
  routeGroups.append('circle').attr('class', 'endpoint').attr('r', 3).attr('fill', d => color(d.type))
    .attr('cx', d => projection(d.first)[0]).attr('cy', d => projection(d.first)[1]);
  routeGroups.append('rect').attr('class', 'endpoint').attr('width', 6).attr('height', 6).attr('fill', d => color(d.type))
    .attr('x', d => projection(d.last)[0]-3).attr('y', d => projection(d.last)[1]-3);
  cityLabels = root.append('g').attr('id', 'city-labels');
  redraw();
  d3.select('#map-empty').property('hidden', available.length > 0);
}

export function updateMap(state, color, stages) {
  if (!routeGroups) return;
  const matches = d => state.stageType === 'All' || d.type === state.stageType;
  const active = state.hoveredStageId || state.selectedStageId;
  routeGroups.style('display', d => matches(d) ? null : 'none')
    .style('opacity', d => (active ? d.id !== active && d.id !== state.selectedStageId : state.topTens && !state.topTens.has(d.id)) ? .14 : 1);
  routeGroups.select('.route-casing').style('opacity', d => d.id === active || d.id === state.selectedStageId ? 1 : .72);
  routeGroups.select('.route').attr('stroke', d => d.id === state.selectedStageId || d.id === state.hoveredStageId ? '#ffd43b' : color(d.type))
    .style('stroke-width', d => d.id === active || d.id === state.selectedStageId ? 5 : 2.5);
  routeGroups.selectAll('.endpoint').attr('fill', d => d.id === state.selectedStageId ? '#e5bd04' : color(d.type));
  routeGroups.select('.route-hit').attr('aria-pressed', d => d.id === state.selectedStageId);
  routeGroups.filter(d => d.id === active || d.id === state.selectedStageId).raise();
  transfers.style('display', d => matches(d.source) && matches(d.target) ? null : 'none');
  const selected = stages.find(d => d.id === active && matches(d) && d.route);
  const available = stages.filter(d => d.route && matches(d));
  const labels = selected ? [
    { point: selected.first, name: selected.start, offset: -9 },
    { point: selected.last, name: selected.finish, offset: 16 }
  ] : available.length ? [
    { point: available[0].first, name: available[0].start, offset: -9 },
    { point: available.at(-1).last, name: available.at(-1).finish, offset: 16 }
  ] : [];
  cityLabels.selectAll('text').data(labels.filter(d => d.name !== 'Location unavailable')).join('text')
    .attr('class', 'city-label').attr('x', d => projection(d.point)[0]+7)
    .attr('y', d => projection(d.point)[1]+d.offset).text(d => d.name);
}

// Fit one stage (or the whole race when stage is null). The map is persistent,
// so pages move the camera instead of rebuilding it. Not animated: the D3
// overlay cannot follow Leaflet's zoom animation (see zoomAnimation above).
export function focusStage(stage) {
  if (!map) return;
  if (!stage?.route) return resetMap();
  map.invalidateSize({ pan: false });
  const bounds = L.latLngBounds([]);
  stage.route.geometry.coordinates.forEach(segment => segment.forEach(point => bounds.extend([point[1], point[0]])));
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [50, 50], maxZoom: 11, animate: false });
}

export function resetMap() {
  if (!map) return;
  map.invalidateSize({ pan: false });
  if (raceBounds?.isValid()) map.fitBounds(raceBounds, { padding: [35, 35], maxZoom: 9, animate: false });
  else map.setView([46.5, 2.5], 5);
}
