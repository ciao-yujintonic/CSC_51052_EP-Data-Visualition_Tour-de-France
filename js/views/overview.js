// Overview page: year selector, stage-type filters and the fingerprint grid.
// Pane view contract: { id, mode, crumbs(params), mount(pane, params, isCurrent), unmount() }.
import { ctx, ensureYear, interact, stageDescription } from '../shell.js';
import { updateMap, focusStage } from '../map.js';
import { state } from '../state.js';
import { hrefOverview } from '../router.js';

const d3 = window.d3;

export const id = 'overview';
export const mode = 'map';
export const crumbs = ({ year }) => [{ label: `Overview ${year}` }];

const template = year => `
  <div class="heading"><h1 tabindex="-1">The shape of the Tour <span>${year}</span></h1>
    <label class="year-label">Edition<select id="year-select" aria-label="Edition"></select></label></div>
  <div id="filter-bar" class="filter-bar" hidden><span class="filter-label">Stage type</span><div id="type-filters" role="group" aria-label="Filter by stage type"></div></div>
  <p id="status" class="error" role="status" aria-live="polite" hidden></p>
  <section class="fingerprint-panel" aria-labelledby="fingerprint-title">
    <div class="panel-heading"><h2 id="fingerprint-title">Stage fingerprints</h2><span id="fingerprint-count"></span></div>
    <p id="scale-note" class="scale-note"></p>
    <div id="fingerprints" aria-label="Stage elevation profiles"></div>
    <p id="empty-filter" hidden>No stages match this filter.</p>
  </section>`;

export async function mount(pane, { year }, isCurrent) {
  state.selectedStageId = null;
  state.hoveredStageId = null;
  state.stageType = 'All';
  pane.innerHTML = template(year);
  d3.select('#year-select').selectAll('option').data(ctx.data.years).join('option')
    .attr('value', d => d).text(d => d);
  d3.select('#year-select').property('value', year)
    .on('change', event => { location.hash = hrefOverview(+event.target.value); });
  const content = d3.select('.fingerprint-panel').style('opacity', .35).attr('inert', '');

  const stages = await ensureYear(year);
  if (!stages || !isCurrent()) return;

  ctx.refresh = updateSelection;
  drawFingerprints();
  drawFilters();
  updateSelection();
  focusStage(null);
  content.style('opacity', 1).attr('inert', null);
  // Type filters only appear once stages are classified; until then they would all be dead buttons.
  d3.select('#filter-bar').property('hidden', !stages.some(d => d.type !== 'Unknown'));
  // The status line is for problems only.
  const routes = stages.filter(d => d.route).length;
  const problems = [...ctx.data.errors, ...(routes < stages.length ? ['Some routes are unavailable.'] : [])];
  d3.select('#status').property('hidden', !problems.length).text(problems.join(' '));
}

export function unmount() {
  ctx.refresh = () => {};
}

function drawFilters() {
  const types = ctx.types.filter(type => type === 'All' || ctx.stages.some(d => d.type === type));
  const buttons = d3.select('#type-filters').selectAll('button').data(types).join('button')
    .attr('class', 'filter').attr('type', 'button')
    .property('disabled', type => type !== 'All' && !ctx.stages.some(d => d.type === type))
    .attr('title', type => type !== 'All' && !ctx.stages.some(d => d.type === type) ? 'No source classifications available for this category' : `Show ${type.toLowerCase()} stages`)
    .on('click', (event, type) => {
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
  // Shared domains are computed before filtering, so the same horizontal and
  // vertical length always represents the same km and metres within an edition.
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
  d3.select('#scale-note').text(`Same scale on every card: 0–${x.domain()[1]} km · ${d3.format(',')(y.domain()[0])} to ${d3.format(',')(y.domain()[1])} m`);
  const cards = d3.select('#fingerprints').selectAll('button').data(ctx.stages, d => d.id).join('button')
    .attr('class', 'fingerprint').attr('type', 'button').attr('aria-label', stageDescription)
    .on('pointerenter', (event, d) => interact('hover', d, event))
    .on('pointermove', (event, d) => interact('move', d, event))
    .on('pointerleave', (event, d) => interact('leave', d, event))
    .on('focus', (event, d) => interact('hover', d, event))
    .on('blur', (event, d) => interact('leave', d, event))
    .on('click', (event, d) => interact('select', d, event));
  cards.selectAll('*').remove();
  const headings = cards.append('span').attr('class', 'fingerprint-heading');
  headings.append('b').text(d => `S${String(d.code).padStart(2, '0')}`);
  headings.append('span').text(d => d.distance === null ? 'No route' : `${d.distance.toFixed(1)} km`);
  const charts = cards.append('svg').attr('viewBox', '0 0 156 80').attr('aria-hidden', true);
  charts.each(function(stage) {
    const chart = d3.select(this);
    chart.selectAll('line').data([y.domain()[0], y.domain()[1] / 2, y.domain()[1]]).enter().append('line')
      .attr('class', 'profile-grid').attr('x1', 6).attr('x2', 148).attr('y1', d => y(d)).attr('y2', d => y(d));
    const hasElevation = stage.profile.some(d => d.elevation !== null);
    if (hasElevation) chart.append('path').datum(stage.profile).attr('class', 'profile-area').attr('d', area).attr('fill', ctx.color(stage.type));
    else if (stage.distance !== null) {
      chart.append('rect').attr('class', 'distance-bar').attr('x', 6).attr('y', 54).attr('width', x(stage.distance) - 6).attr('height', 10).attr('fill', ctx.color(stage.type));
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
  d3.selectAll('.fingerprint').property('hidden', d => !visible(d))
    .classed('is-hovered', d => d.id === state.hoveredStageId)
    .classed('is-dimmed', d => state.hoveredStageId && d.id !== state.hoveredStageId)
    .classed('is-selected', d => d.id === state.selectedStageId);
  updateMap(state, ctx.color, ctx.stages);
  const count = ctx.stages.filter(visible).length;
  d3.select('#fingerprint-count').text(count < ctx.stages.length ? `${count} / ${ctx.stages.length} stages` : '');
  d3.select('#empty-filter').property('hidden', count > 0);
}
