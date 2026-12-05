import { loadData, loadStages } from './data.js';
import { drawMap, updateMap, resetMap } from './map.js';
import { state } from './state.js';

const d3 = window.d3;
const ctx = {
  stages: [], data: null, request: 0, cache: new Map(),
  types: ['All', 'Flat', 'Hilly', 'Mountain', 'ITT', 'Unknown'],
  color: d3.scaleOrdinal().domain(['Flat', 'Hilly', 'Mountain', 'ITT', 'Unknown'])
    .range(['#519c8b', '#c18e50', '#946a97', '#558aad', '#617887'])
};

function stageDescription(stage) {
  return `Stage ${stage.code} · ${stage.start} → ${stage.finish}\n${stage.distance === null ? 'Distance unavailable' : stage.distance.toFixed(1) + ' km (route-derived)'} · Type: ${stage.type}`
    + (stage.metadataConflict ? '\nConflicting location records in source data.' : '')
    + (stage.routeStatus !== 'ready' ? '\nRoute unavailable.' : '')
    + (stage.missingElevation ? `\n${stage.missingElevation} elevation samples missing; gaps are not interpolated.` : '');
}

function interact(action, stage, event) {
  const tooltip = d3.select('#tooltip');
  if (action === 'hover') state.hoveredStageId = stage.id;
  if (action === 'leave') { state.hoveredStageId = null; tooltip.property('hidden', true); }
  if (action === 'select') state.selectedStageId = stage.id;
  if (action === 'hover' || action === 'move') {
    tooltip.text(stageDescription(stage)).property('hidden', false);
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || bounds.x + bounds.width/2;
    const y = event.clientY || bounds.y;
    const box = tooltip.node().getBoundingClientRect();
    tooltip.style('left', `${Math.max(8, Math.min(x+15, window.innerWidth-box.width-8))}px`)
      .style('top', `${Math.max(8, Math.min(y+15, window.innerHeight-box.height-8))}px`);
  }
  if (action !== 'move') updateSelection();
}

function drawFilters() {
  const buttons = d3.select('#type-filters').selectAll('button').data(ctx.types).join('button')
    .attr('class', 'filter').attr('type', 'button')
    .property('disabled', type => type !== 'All' && !ctx.stages.some(d => d.type === type))
    .attr('title', type => type !== 'All' && !ctx.stages.some(d => d.type === type) ? 'No source classifications available for this category' : `Show ${type.toLowerCase()} stages`)
    .on('click', (event,type) => {
      state.stageType = type;
      state.hoveredStageId = null;
      d3.select('#tooltip').property('hidden', true);
      updateSelection();
    });
  buttons.selectAll('*').remove();
  buttons.filter(type => type !== 'All').append('span').attr('class', 'filter-dot').style('background', type => ctx.color(type));
  buttons.append('span').text(type => `${type} ${type === 'All' ? ctx.stages.length : ctx.stages.filter(d => d.type === type).length}`);
}

function drawFingerprints() {
  // Compute shared domains before filtering. The same horizontal/vertical length
  // always represents the same km/meters within an edition (Labs 02 and 04).
  const maxDistance = d3.max(ctx.stages, d => d.distance) || 1;
  let minElevation = 0;
  let maxElevation = 1;
  ctx.stages.forEach(stage => stage.profile.forEach(point => {
    if (point.elevation !== null) {
      minElevation = Math.min(minElevation, point.elevation);
      maxElevation = Math.max(maxElevation, point.elevation);
    }
  }));
  const x = d3.scaleLinear().domain([0, maxDistance]).nice().range([6, 148]);
  const y = d3.scaleLinear().domain([minElevation, maxElevation]).nice().range([64, 7]);
  const area = d3.area().defined(d => d.elevation !== null)
    .x(d => x(d.distance)).y0(y(y.domain()[0])).y1(d => y(d.elevation));
  d3.select('#scale-note').text(`All profiles: 0–${x.domain()[1]} km horizontally · ${y.domain()[0]}–${y.domain()[1]} m vertically. Scales stay fixed when filtering.`);
  const cards = d3.select('#fingerprints').selectAll('button').data(ctx.stages, d => d.id).join('button')
    .attr('class', 'fingerprint').attr('type', 'button').attr('aria-label', stageDescription)
    .on('pointerenter', (event,d) => interact('hover', d, event))
    .on('pointermove', (event,d) => interact('move', d, event))
    .on('pointerleave', (event,d) => interact('leave', d, event))
    .on('focus', (event,d) => interact('hover', d, event))
    .on('blur', (event,d) => interact('leave', d, event))
    .on('click', (event,d) => interact('select', d, event));
  cards.selectAll('*').remove();
  const headings = cards.append('span').attr('class', 'fingerprint-heading');
  headings.append('b').text(d => `S${String(d.code).padStart(2, '0')}`);
  headings.append('span').text(d => d.distance === null ? 'No route' : `${d.distance.toFixed(1)} km`);
  const charts = cards.append('svg').attr('viewBox', '0 0 156 80').attr('aria-hidden', true);
  charts.each(function(stage) {
    const chart = d3.select(this);
    chart.selectAll('line').data([y.domain()[0], y.domain()[1]/2, y.domain()[1]]).enter().append('line')
      .attr('class', 'profile-grid').attr('x1', 6).attr('x2', 148).attr('y1', d => y(d)).attr('y2', d => y(d));
    const hasElevation = stage.profile.some(d => d.elevation !== null);
    if (hasElevation) chart.append('path').datum(stage.profile).attr('class', 'profile-area').attr('d', area).attr('fill', ctx.color(stage.type));
    else if (stage.distance !== null) {
      chart.append('rect').attr('class', 'distance-bar').attr('x', 6).attr('y', 54).attr('width', x(stage.distance)-6).attr('height', 10).attr('fill', ctx.color(stage.type));
      chart.append('text').attr('class', 'profile-empty').attr('x', 7).attr('y', 36).text('No elevation data');
    } else chart.append('text').attr('class', 'profile-empty').attr('x', 7).attr('y', 36).text('Route unavailable');
    chart.append('text').attr('class', 'profile-axis').attr('x', 6).attr('y', 77).text('0');
    chart.append('text').attr('class', 'profile-axis').attr('x', 148).attr('y', 77).attr('text-anchor', 'end').text(`${x.domain()[1]} km`);
    if (stage.missingElevation) chart.append('text').attr('class', 'profile-axis').attr('x', 148).attr('y', 14).attr('text-anchor', 'end').text('gaps');
  });
}

function updateSelection() {
  const visible = stage => state.stageType === 'All' || stage.type === state.stageType;
  d3.selectAll('.filter').attr('aria-pressed', type => type === state.stageType);
  const cards = d3.selectAll('.fingerprint').property('hidden', d => !visible(d))
    .classed('is-selected', d => d.id === state.selectedStageId)
    .classed('is-hovered', d => d.id === state.hoveredStageId)
    .attr('aria-pressed', d => d.id === state.selectedStageId);
  cards.each(function(stage) {
    d3.select(this).selectAll('.profile-area, .distance-bar').attr('fill', stage.id === state.selectedStageId ? '#e7bf15' : ctx.color(stage.type));
  });
  updateMap(state, ctx.color, ctx.stages);
  const count = ctx.stages.filter(visible).length;
  d3.select('#fingerprint-count').text(`${count} / ${ctx.stages.length} stages`);
  d3.select('#empty-filter').property('hidden', count > 0);
  const stage = ctx.stages.find(d => d.id === state.selectedStageId);
  d3.select('#selection').text(stage ? stageDescription(stage).replaceAll('\n', ' · ') + (!visible(stage) ? ' · Selected stage is hidden by the current filter.' : '') : 'Hover to compare. Click a stage to keep it selected.');
}

async function showYear(year) {
  const request = ++ctx.request;
  state.year = year;
  state.selectedStageId = null;
  state.hoveredStageId = null;
  state.stageType = 'All';
  d3.select('#tooltip').property('hidden', true);
  d3.select('#heading-year').text(year);
  d3.select('#status').classed('error', false).text(`Loading ${year} routes and elevations…`);
  d3.select('.visualizations').style('opacity', .35).style('pointer-events', 'none').attr('inert', '');
  d3.select('#type-filters').attr('inert', '');
  if (!ctx.cache.has(year)) ctx.cache.set(year, loadStages(ctx.data, year));
  const stages = await ctx.cache.get(year);
  if (request !== ctx.request) return;
  ctx.stages = stages;
  drawMap(ctx.data.countries, stages, ctx.color, interact);
  drawFingerprints();
  drawFilters();
  updateSelection();
  d3.select('.visualizations').style('opacity', 1).style('pointer-events', null).attr('inert', null);
  d3.select('#type-filters').attr('inert', null);
  const routes = stages.filter(d => d.route).length;
  const profiles = stages.filter(d => d.profile.some(p => p.elevation !== null)).length;
  d3.select('#map-count').text(`${routes} / ${stages.length} routes · shared geographic projection`);
  d3.select('#status').classed('error', routes < stages.length || ctx.data.errors.length > 0)
    .text(`${year}: ${routes} routes · ${profiles} elevation profiles. ${ctx.data.errors.join(' ')}${routes < stages.length ? ' Some routes are unavailable.' : ''}`);
  const unknown = stages.filter(d => d.type === 'Unknown').length;
  d3.select('#type-note').text(unknown ? `Stage type is unavailable for ${unknown} stages. Unknown stages use blue-gray; empty categories are disabled. No classifications are inferred.` : 'Stage colors use source classifications. Yellow marks the selected stage.');
}

async function createViz() {
  ctx.data = await loadData();
  if (!ctx.data.years.length) throw new Error('No editions found in route-files.json');
  d3.select('#year-select').selectAll('option').data(ctx.data.years).join('option').attr('value', d => d).text(d => d);
  const initial = ctx.data.years.includes(2025) ? 2025 : ctx.data.years.at(-1);
  d3.select('#year-select').property('disabled', false).property('value', initial)
    .on('change', event => showYear(+event.target.value).catch(showError));
  d3.select('#reset-map').on('click', resetMap);
  await showYear(initial);
}
function showError(error) {
  console.error(error);
  d3.select('#status').classed('error', true).text(`Unable to load visualization: ${error.message}. Run this project through a local HTTP server.`);
}
createViz().catch(showError);
