// Elevation profile for one stage: axes, hover/keyboard cursor, readout, and a
// marker on the map that follows the cursor. Draws from stage.profile
// ({ distance km, elevation m | null, coord [lon, lat] | null }), unsmoothed.
// The edition's other stages are drawn behind it on one shared scale, so flat stages
// look flat; with the comparison off, the scale fits this stage alone.
import { setProfileMarker, onRouteCursor } from '../map.js';

const d3 = window.d3;
const fmt = d3.format(',.0f');
const GRADE_WINDOW_KM = 0.3;   // ± window for the approximate grade at the cursor
const BACKGROUND_STEP_KM = 0.3; // background stages are context: one point per step is enough
let comparing = true;           // kept while moving between stages

function thin(points) {
  let last = -Infinity;
  return points.filter((p, i) => {
    if (p.elevation !== null && i < points.length - 1 && p.distance - last < BACKGROUND_STEP_KM) return false;
    last = p.distance;
    return true;
  });
}

export function profileStats(stage) {
  const elevations = stage.profile.map(p => p.elevation).filter(e => e !== null);
  return elevations.length ? { min: d3.min(elevations), max: d3.max(elevations) } : null;
}

// Returns { destroy() }. `readout` receives the text description, `toggle` is the
// button that turns the comparison with `stages` (the whole edition) on and off.
export function drawProfile(container, stage, readout, color, stages, toggle) {
  const points = stage.profile;
  const valid = points.filter(p => p.elevation !== null);
  const root = d3.select(container).html('');
  if (!valid.length) {
    root.append('p').attr('class', 'muted').text('No elevation data for this stage.');
    readout.textContent = '';
    return { destroy() {} };
  }
  const maxDistance = stage.distance;
  const stats = profileStats(stage);
  const edition = stages.map(s => ({ stage: s, stats: profileStats(s) })).filter(d => d.stats);
  // Same type last, so those lines sit on top of the rest.
  const others = edition.filter(d => d.stage !== stage)
    .map(d => ({ id: d.stage.id, same: d.stage.type === stage.type, points: thin(d.stage.profile) }))
    .sort((a, b) => a.same - b.same);
  const shared = { distance: d3.max(edition, d => d.stage.distance), min: d3.min(edition, d => d.stats.min), max: d3.max(edition, d => d.stats.max) };
  const idle = '';
  readout.textContent = idle;

  const svg = root.append('svg').attr('class', 'pf').attr('role', 'img').attr('tabindex', 0)
    .attr('aria-label', `Elevation profile, ${fmt(stats.min)} to ${fmt(stats.max)} metres over ${maxDistance.toFixed(1)} kilometres. Use left and right arrow keys to move along the route.`);
  const plot = svg.append('g');
  const grid = plot.append('g');
  const xAxis = plot.append('g').attr('class', 'pf-axis');
  const yAxis = plot.append('g').attr('class', 'pf-axis');
  const background = plot.append('g');
  const area = plot.append('path').attr('class', 'pf-area').attr('fill', color);
  const line = plot.append('path').attr('class', 'pf-line').attr('stroke', color);
  const cursor = plot.append('g').attr('class', 'pf-cursor').attr('hidden', true);
  cursor.append('line');
  cursor.append('circle').attr('r', 5);
  const hit = plot.append('rect').attr('fill', 'transparent');

  let scales = null;
  let cursorKm = null;

  function layout() {
    const width = Math.max(260, container.clientWidth);
    const height = Math.max(90, container.clientHeight);
    const margin = { top: 10, right: 12, bottom: 28, left: 46 };
    const w = width - margin.left - margin.right;
    const h = height - margin.top - margin.bottom;
    const x = d3.scaleLinear().domain([0, comparing ? shared.distance : maxDistance]).range([0, w]);
    const { min, max } = comparing ? shared : stats;
    const pad = Math.max(20, (max - min) * 0.08);
    // Start at 0 m unless the data actually dips below sea level.
    const low = min < 0 ? min - pad : Math.max(0, min - pad);
    const y = d3.scaleLinear().domain([low, max + pad]).nice().range([h, 0]);
    scales = { x, y, w, h };
    const rows = Math.max(2, Math.min(5, Math.floor(h / 28)));
    svg.attr('width', width).attr('height', height);
    plot.attr('transform', `translate(${margin.left},${margin.top})`);
    grid.selectAll('line').data(y.ticks(rows)).join('line').attr('class', 'pf-grid')
      .attr('x1', 0).attr('x2', w).attr('y1', d => y(d)).attr('y2', d => y(d));
    yAxis.call(d3.axisLeft(y).ticks(rows).tickSize(0).tickPadding(8).tickFormat(d => `${fmt(d)} m`)).select('.domain').remove();
    xAxis.attr('transform', `translate(0,${h})`)
      .call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(w / 70))).tickSize(4).tickPadding(6).tickFormat(d => `${d}${d === 0 ? ' km' : ''}`));
    // Missing elevations break the shape; they are never interpolated.
    const defined = d => d.elevation !== null;
    background.selectAll('path').data(comparing ? others : [], d => d.id).join('path')
      .attr('class', d => `pf-other${d.same ? ' is-same' : ''}`).style('stroke', d => d.same ? color : null)
      .attr('d', d => d3.line().defined(defined).x(p => x(p.distance)).y(p => y(p.elevation))(d.points));
    area.attr('d', d3.area().defined(defined).x(d => x(d.distance)).y0(h).y1(d => y(d.elevation))(points));
    line.attr('d', d3.line().defined(defined).x(d => x(d.distance)).y(d => y(d.elevation))(points));
    cursor.select('line').attr('y1', 0).attr('y2', h);
    hit.attr('width', w).attr('height', h);
    if (cursorKm !== null) show(cursorKm);
  }

  // Nearest point that has an elevation.
  const bisect = d3.bisector(d => d.distance).center;
  function nearest(km) {
    let i = bisect(points, km);
    for (let step = 0; step < points.length; step++) {
      for (const j of [i - step, i + step]) if (points[j] && points[j].elevation !== null) return points[j];
    }
    return null;
  }

  // Approximate grade around the cursor, from unsmoothed GPX samples.
  function grade(p) {
    const a = nearest(p.distance - GRADE_WINDOW_KM);
    const b = nearest(p.distance + GRADE_WINDOW_KM);
    if (!a || !b || b.distance - a.distance < 0.05) return null;
    return (b.elevation - a.elevation) / ((b.distance - a.distance) * 1000) * 100;
  }

  function show(km) {
    showPoint(nearest(Math.max(0, Math.min(maxDistance, km))));
  }

  function showPoint(p) {
    if (!p) return;
    cursorKm = p.distance;
    const { x, y } = scales;
    cursor.attr('hidden', null).attr('transform', `translate(${x(p.distance)},0)`);
    cursor.select('circle').attr('cy', y(p.elevation));
    const g = grade(p);
    readout.textContent = `km ${p.distance.toFixed(1)} · ${fmt(p.elevation)} m`
      + (g === null ? '' : ` · grade ≈ ${g > 0 ? '+' : ''}${g.toFixed(1)}%`);
    setProfileMarker(p.coord);
  }

  function clear() {
    cursorKm = null;
    cursor.attr('hidden', true);
    readout.textContent = idle;
    setProfileMarker(null);
  }

  // Map to chart: snap the pointer on the trail to the nearest recorded point.
  const located = valid.filter(p => p.coord);
  onRouteCursor((stageId, lonLat) => {
    if (!lonLat) { if (!svg.node().contains(document.activeElement)) clear(); return; }
    if (stageId !== stage.id || !located.length) return;
    const k = Math.cos(lonLat[1] * Math.PI / 180);   // squash longitude so distances are comparable
    let best = null, bestD = Infinity;
    for (const p of located) {
      const dx = (p.coord[0] - lonLat[0]) * k, dy = p.coord[1] - lonLat[1];
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = p; }
    }
    showPoint(best);
  });

  hit.on('pointermove', event => show(scales.x.invert(d3.pointer(event, hit.node())[0])))
    .on('pointerleave', clear);
  svg.on('keydown', event => {
    const step = maxDistance / 100;
    const keys = { ArrowRight: () => (cursorKm ?? -step) + step, ArrowLeft: () => (cursorKm ?? step) - step, Home: () => 0, End: () => maxDistance };
    if (!keys[event.key]) return;
    event.preventDefault();
    show(keys[event.key]());
  }).on('blur', clear);

  function setComparing(on) {
    comparing = on;
    toggle.setAttribute('aria-pressed', on);
    layout();
  }
  toggle.onclick = () => setComparing(!comparing);
  setComparing(comparing);
  const observer = new ResizeObserver(layout);
  observer.observe(container);
  return { destroy() { observer.disconnect(); onRouteCursor(null); setProfileMarker(null); } };
}
