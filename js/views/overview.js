// Overview page: year selector, stage-type filters and the fingerprint grid.
// Pane view contract: { id, crumbs(params), mount(pane, params, isCurrent), unmount() }.
import { ctx, ensureYear, interact, stageDescription, esc } from '../shell.js';
import { updateMap, focusStage } from '../map.js';
import { state } from '../state.js';
import { hrefOverview, hrefPanel, setQuery } from '../router.js';

const d3 = window.d3;

export const id = 'overview';
export const crumbs = ({ year }) => [{ label: `Overview ${year}` }];

const template = year => `
  <div class="overview-top">
    <div class="heading"><h1 tabindex="-1">The shape of the Tour <span>${year}</span></h1>
      <label class="year-label">Edition<select id="year-select" aria-label="Edition"></select></label></div>
    <section class="stage-overview-panel" aria-label="Stage overview and filters">
      <div id="filter-bar" class="filter-bar" hidden><span class="filter-label">Stage type</span><div id="type-filters" role="group" aria-label="Filter by stage type"></div></div>
      <p id="status" class="error" role="status" aria-live="polite" hidden></p>
      <section class="fingerprint-panel" aria-labelledby="fingerprint-title">
        <div class="panel-heading"><h2 id="fingerprint-title">Stage fingerprints</h2><span id="fingerprint-count"></span></div>
        <p id="scale-note" class="scale-note"></p>
        <div id="fingerprints" aria-label="Stage elevation profiles"></div>
        <p id="empty-filter" hidden>No stages match this filter.</p>
      </section>
    </section>
    <section class="jersey-panel" aria-labelledby="jersey-title">
      <div class="panel-heading"><h2 id="jersey-title">Jersey timeline</h2><span id="jersey-summary"></span></div>
      <p class="scale-note">Leaders by stage · markers show a change of owner</p>
      <div id="jersey-timeline" aria-label="Jersey leaders by stage"></div>
    </section>
  </div>
  <section class="team-success-panel" aria-labelledby="team-success-title">
    <div class="panel-heading"><h2 id="team-success-title">Team success</h2></div>
    <div class="team-success-content">
      <div class="team-success-graph">
        <p class="scale-note">Stage wins and the best final GC rank of each team · bubble size shows jersey leads</p>
        <div id="team-success-chart" aria-label="Relationship between team stage wins and best final general classification rank"></div>
        <p id="team-success-note" class="scale-note"></p>
      </div>
      <div id="team-summary" class="team-summary"></div>
    </div>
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
  drawJerseyTimeline();
  drawTeamSuccess(year);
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

function teamSuccessStats(year) {
  const teams = new Map();
  const ensureTeam = (id, name) => {
    if (!id) return null;
    if (!teams.has(id)) teams.set(id, { id, name: ctx.data.index.team(id)?.name || name || id, stageWins: 0, jerseyLeads: 0, bestGcRank: null });
    const team = teams.get(id);
    if (name && (!team.name || team.name === id)) team.name = name;
    return team;
  };

  ctx.data.results.filter(result => result.year === year).forEach(result => {
    if (result.team?.id) ensureTeam(result.team.id, result.team.name).stageWins++;
    JERSEYS.forEach(jersey => {
      const holder = result[jersey.key];
      const rider = holder?.id ? ctx.data.index.rider(holder.id, year) : null;
      if (rider?.teamId) ensureTeam(rider.teamId, rider.teamName).jerseyLeads++;
    });
  });

  for (const [riderId, history] of ctx.data.gc) {
    const row = history.find(entry => entry.year === year && entry.rank !== null);
    const rider = row ? ctx.data.index.rider(riderId, year) : null;
    if (!row || !rider?.teamId) continue;
    const team = ensureTeam(rider.teamId, rider.teamName);
    team.bestGcRank = team.bestGcRank === null ? row.rank : Math.min(team.bestGcRank, row.rank);
  }
  return [...teams.values()].sort((a, b) => b.stageWins - a.stageWins || (a.bestGcRank ?? Infinity) - (b.bestGcRank ?? Infinity) || a.name.localeCompare(b.name));
}

function drawTeamSuccess(year) {
  const teams = teamSuccessStats(year);
  const plotted = teams.filter(team => team.stageWins > 0 && team.bestGcRank !== null);
  const width = 620;
  const height = 268;
  const margin = { top: 18, right: 18, bottom: 42, left: 44 };
  const svg = d3.select('#team-success-chart').append('svg')
    .attr('class', 'team-success-chart')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('role', 'img')
    .attr('aria-label', `Team stage wins compared with best final GC rank in ${year}`);
  const x = d3.scaleLinear().domain([0, Math.max(2, d3.max(teams, d => d.stageWins) || 1)]).nice().range([margin.left, width - margin.right]);
  const y = d3.scaleLinear().domain([Math.max(1, d3.max(teams, d => d.bestGcRank) || 1), 1]).nice().range([height - margin.bottom, margin.top]);
  const r = d3.scaleSqrt().domain([0, Math.max(1, d3.max(teams, d => d.jerseyLeads) || 1)]).range([5, 15]);
  const xAxis = d3.axisBottom(x).ticks(Math.min(6, x.domain()[1])).tickFormat(d3.format('d'));
  const yAxis = d3.axisLeft(y).ticks(5).tickFormat(d => `#${d}`);
  svg.append('g').attr('class', 'team-axis').attr('transform', `translate(0,${height - margin.bottom})`).call(xAxis);
  svg.append('g').attr('class', 'team-axis').attr('transform', `translate(${margin.left},0)`).call(yAxis);
  svg.append('text').attr('class', 'team-axis-label').attr('x', (margin.left + width - margin.right) / 2).attr('y', height - 5).attr('text-anchor', 'middle').text('Stage wins');
  svg.append('text').attr('class', 'team-axis-label').attr('transform', `translate(12 ${(margin.top + height - margin.bottom) / 2}) rotate(-90)`).attr('text-anchor', 'middle').text('Best final GC rank');
  const nodes = plotted.map(team => ({ ...team, targetX: x(team.stageWins), targetY: y(team.bestGcRank) }));
  const simulation = d3.forceSimulation(nodes)
    .force('x', d3.forceX(d => d.targetX).strength(.45))
    .force('y', d3.forceY(d => d.targetY).strength(.45))
    .force('collide', d3.forceCollide(d => r(d.jerseyLeads) + 5))
    .stop();
  for (let i = 0; i < 180; i++) simulation.tick();
  nodes.forEach(d => {
    d.x = Math.max(margin.left + r(d.jerseyLeads), Math.min(width - margin.right - r(d.jerseyLeads), d.x));
    d.y = Math.max(margin.top + r(d.jerseyLeads), Math.min(height - margin.bottom - r(d.jerseyLeads), d.y));
  });
  const points = svg.append('g').selectAll('g').data(nodes, d => d.id).join('g').attr('class', 'team-point');
  points.append('line').attr('class', 'team-connector').attr('x1', d => d.targetX).attr('y1', d => d.targetY).attr('x2', d => d.x).attr('y2', d => d.y);
  points.append('circle').attr('class', 'team-dot').attr('cx', d => d.x).attr('cy', d => d.y).attr('r', d => r(d.jerseyLeads));
  points.append('circle').attr('class', 'team-hit').attr('cx', d => d.x).attr('cy', d => d.y).attr('r', d => r(d.jerseyLeads) + 8)
    .attr('tabindex', 0)
    .attr('role', 'button')
    .on('click', (event, d) => setQuery({ team: d.id, rider: null }))
    .on('keydown', (event, d) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setQuery({ team: d.id, rider: null }); } })
    .attr('aria-label', d => `${d.name}: ${d.stageWins} stage wins, best GC rank ${d.bestGcRank}, ${d.jerseyLeads} jersey leads`)
    .on('pointerenter focus', (event, d) => { d3.select(event.currentTarget.parentNode).classed('is-hovered', true); teamHover(event, d); })
    .on('pointermove', (event, d) => teamHover(event, d))
    .on('pointerleave blur', event => { d3.select(event.currentTarget.parentNode).classed('is-hovered', false); d3.select('#tooltip').property('hidden', true); });
  if (!plotted.length) d3.select('#team-success-note').text('No teams have both a recorded stage win and a final GC rank for this edition.');
  else d3.select('#team-success-note').text(`${plotted.length} teams plotted · a higher point means a better GC result; bubble size is the number of stage-level jersey leads.`);
  const teamRows = (rows, offset = 0) => rows.map((team, i) => `<tr><td>${offset + i + 1}</td><th scope="row"><a href="${hrefPanel({ team: team.id })}">${esc(team.name)}</a></th><td>${team.stageWins}</td><td>${team.jerseyLeads}</td><td>${team.bestGcRank === null ? '—' : `#${team.bestGcRank}`}</td></tr>`).join('');
  d3.select('#team-summary').html(`<div class="team-summary-heading"><h3>Team ranking</h3><span id="team-success-count">${teams.length} teams</span></div><p class="team-summary-note">Sorted by stage wins</p><div class="team-ranking-scroll"><table><caption class="sr-only">Team summary for ${year}</caption><thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col">Wins</th><th scope="col">Jerseys</th><th scope="col">Best GC</th></tr></thead><tbody>${teamRows(teams)}</tbody></table></div>`);
}

function teamHover(event, team) {
  const tooltip = d3.select('#tooltip').text(`${team.name}\n${team.stageWins} stage wins · best GC #${team.bestGcRank}\n${team.jerseyLeads} jersey leads`).property('hidden', false);
  const bounds = event.currentTarget.getBoundingClientRect();
  const box = tooltip.node().getBoundingClientRect();
  const x = event.clientX || bounds.x + bounds.width / 2;
  const y = event.clientY || bounds.y;
  tooltip.style('left', `${Math.max(8, Math.min(x + 15, window.innerWidth - box.width - 8))}px`)
    .style('top', `${Math.max(8, Math.min(y + 15, window.innerHeight - box.height - 8))}px`);
}

const JERSEYS = [
  { key: 'yellow', label: 'GC', detail: 'Yellow', color: '#f5cc12' },
  { key: 'green', label: 'Points', detail: 'Green', color: '#2f9e57' },
  { key: 'polka', label: 'KOM', detail: 'Polka-dot', color: '#ee6d7b' },
  { key: 'white', label: 'U25s', detail: 'White', color: '#d9dde1' }
];

function jerseyHolder(stage, jersey) {
  const holder = stage?.result?.[jersey.key];
  return holder ? { id: holder.id || holder.name, name: holder.name } : null;
}

function drawJerseyTimeline() {
  const stages = ctx.stages;
  const width = 620;
  const left = 112;
  const right = 12;
  const top = 36;
  const rowHeight = 32;
  const bandHeight = 20;
  const plotWidth = width - left - right;
  const x = d3.scaleBand().domain(stages.map(d => d.id)).range([left, width - right]).paddingInner(.035);
  const svg = d3.select('#jersey-timeline').append('svg')
    .attr('class', 'jersey-chart')
    .attr('viewBox', `0 0 ${width} ${top + JERSEYS.length * rowHeight + 10}`)
    .attr('role', 'img')
    .attr('aria-labelledby', 'jersey-title');

  const tickStages = stages.filter((d, i) => i === 0 || i === stages.length - 1 || d.code === '5' || d.code === '10' || d.code === '15');
  svg.append('g').attr('class', 'jersey-axis').selectAll('text').data(tickStages).join('text')
    .attr('x', d => x(d.id) + x.bandwidth() / 2).attr('y', 16).attr('text-anchor', 'middle').text(d => d.code);
  svg.append('text').attr('class', 'jersey-axis-label').attr('x', left).attr('y', 29).text('Stage');

  const rows = svg.selectAll('.jersey-row').data(JERSEYS).join('g')
    .attr('class', 'jersey-row').attr('transform', (d, i) => `translate(0, ${top + i * rowHeight})`);
  rows.append('text').attr('class', 'jersey-label').attr('x', 0).attr('y', 8).text(d => d.label);
  rows.append('text').attr('class', 'jersey-detail').attr('x', 0).attr('y', 21).text(d => `(${d.detail})`);
  rows.append('rect').attr('class', 'jersey-track').attr('x', left).attr('y', 0).attr('width', plotWidth).attr('height', bandHeight);

  rows.each(function(jersey) {
    const row = d3.select(this);
    const entries = stages.map(stage => ({ stage, holder: jerseyHolder(stage, jersey) }));
    const segments = entries.map((entry, i) => {
      const previous = entries[i - 1]?.holder;
      const changed = i > 0 && (entry.holder?.id !== previous?.id || (!entry.holder && previous));
      return { ...entry, changed };
    });
    row.selectAll('rect.jersey-segment').data(segments, d => d.stage.id).join('rect')
      .attr('class', 'jersey-segment')
      .attr('x', d => x(d.stage.id)).attr('y', 0).attr('width', x.bandwidth()).attr('height', bandHeight)
      .style('fill', d => d.holder ? jersey.color : '#eef1f3')
      .style('opacity', d => d.holder ? .95 : 1)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', d => `Stage ${d.stage.code}, ${jersey.label} jersey: ${d.holder?.name || 'No data'}`)
      .on('pointerenter focus', (event, d) => jerseyHover(event, d, jersey))
      .on('pointermove', (event, d) => jerseyHover(event, d, jersey))
      .on('pointerleave blur', () => d3.select('#tooltip').property('hidden', true))
      .on('click', (event, d) => interact('select', d.stage, event))
      .on('keydown', (event, d) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); interact('select', d.stage, event); } });
    row.selectAll('line.jersey-change').data(segments.filter(d => d.changed)).join('line')
      .attr('class', 'jersey-change').attr('x1', d => x(d.stage.id) - 1).attr('x2', d => x(d.stage.id) - 1)
      .attr('y1', -2).attr('y2', bandHeight + 2);
  });

  const changes = JERSEYS.reduce((total, jersey) => total + stages.reduce((count, stage, i) => {
    const current = jerseyHolder(stage, jersey)?.id;
    const previous = jerseyHolder(stages[i - 1], jersey)?.id;
    return count + (i > 0 && current !== previous ? 1 : 0);
  }, 0), 0);
  d3.select('#jersey-summary').text(`${changes} ownership changes`);
}

function jerseyHover(event, entry, jersey) {
  const holder = entry.holder?.name || 'No data';
  const tooltip = d3.select('#tooltip').text(`Stage ${entry.stage.code} · ${jersey.label} (${jersey.detail})\n${holder}`).property('hidden', false);
  const bounds = event.currentTarget.getBoundingClientRect();
  const box = tooltip.node().getBoundingClientRect();
  const x = event.clientX || bounds.x + bounds.width / 2;
  const y = event.clientY || bounds.y;
  tooltip.style('left', `${Math.max(8, Math.min(x + 15, window.innerWidth - box.width - 8))}px`)
    .style('top', `${Math.max(8, Math.min(y + 15, window.innerHeight - box.height - 8))}px`);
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
