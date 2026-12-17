// Side panel for a rider (?rider=<id>) or a team (?team=<id>, see team-panel.js).
// Non-modal: the map and the page behind it stay usable. With both set, the rider
// is shown with a link back to the team. The rider panel shows nationality, team, final GC rank by year, stage wins and
// jersey days and top 10 finishes (2022 on), and a photo from Wikimedia Commons (photos.js).
// Age, height and weight are empty in the data.
import { state } from './state.js';
import { setQuery } from './router.js';
import { ctx, esc } from './shell.js';
import { riderPhoto } from './photos.js';
import { credit } from './riders.js';
import { hrefPanel, hrefStage } from './router.js';
import { teamPanel } from './team-panel.js';
import { editionStats } from './stats.js';
import { compareSection, drawCompare } from './compare.js';

const drawer = () => document.getElementById('drawer');
let returnFocus = null;
let shown = null;   // what the open panel shows

const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const country = code => /^[A-Z]{2}$/.test(code) ? countries.of(code) : code;

const JERSEYS = [['yellow', 'Yellow'], ['green', 'Green'], ['polka', 'Polka-dot'], ['white', 'White']];

// Final GC rank by year: higher on the chart is better. Years without a rank are gaps.
function drawHistory(node, rows) {
  const d3 = window.d3;
  const ranked = rows.filter(d => d.rank !== null);
  if (!ranked.length) { node.textContent = 'No final classification on record.'; return; }
  const width = 360, height = 170, m = { top: 18, right: 12, bottom: 22, left: 34 };
  const [first, last] = d3.extent(ranked, d => d.year);
  const x = d3.scalePoint(d3.range(first, last + 1), [m.left, width - m.right]).padding(.4);
  const y = d3.scaleLinear([1, Math.max(10, d3.max(ranked, d => d.rank))], [m.top, height - m.bottom]);
  const svg = d3.select(node).append('svg').attr('viewBox', `0 0 ${width} ${height}`).attr('role', 'img')
    .attr('aria-label', 'Final overall rank by year: ' + ranked.map(d => `${d.year}, ${d.rank}`).join('; '));
  const ticks = [1, ...y.ticks(4).filter(t => t > y.domain()[1] * .15)];
  const axis = svg.append('g').attr('class', 'history-axis');
  axis.selectAll('line').data(ticks).join('line').attr('x1', m.left).attr('x2', width - m.right).attr('y1', y).attr('y2', y);
  axis.selectAll('text.rank').data(ticks).join('text').attr('class', 'rank').attr('x', m.left - 6).attr('y', t => y(t) + 4).attr('text-anchor', 'end').text(t => t);
  axis.selectAll('text.year').data(x.domain()).join('text').attr('class', 'year').attr('x', x).attr('y', height - 5).attr('text-anchor', 'middle')
    .text(t => x.domain().length > 8 ? `’${String(t).slice(2)}` : t);
  const byYear = new Map(ranked.map(d => [d.year, d.rank]));
  svg.append('path').attr('class', 'history-line')
    .attr('d', d3.line().defined(t => byYear.has(t)).x(x).y(t => y(byYear.get(t)))(x.domain()));
  const point = svg.selectAll('g.point').data(ranked).join('g').attr('class', 'point').attr('transform', d => `translate(${x(d.year)},${y(d.rank)})`);
  point.append('circle').attr('r', 4);
  point.append('text').attr('y', -8).attr('text-anchor', 'middle').text(d => d.rank);
}

function winsByType(riderId) {
  return [...window.d3.rollup(
    ctx.data.results.filter(r => r.winner?.id === riderId),
    values => values.length,
    r => r.type
  )].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function drawWinsByType(node, values) {
  const d3 = window.d3;
  const width = 360, rowHeight = 28, height = values.length * rowHeight + 8;
  const labelWidth = 94, valueWidth = 24, right = 8;
  const barWidth = width - labelWidth - valueWidth - right;
  const max = d3.max(values, d => d[1]) || 1;
  const x = d3.scaleLinear().domain([0, max]).range([0, barWidth]);
  const svg = d3.select(node).append('svg').attr('viewBox', `0 0 ${width} ${height}`)
    .attr('role', 'img').attr('aria-label', 'Stage wins by stage type: ' + values.map(d => `${d[0]}, ${d[1]}`).join('; '));
  const rows = svg.selectAll('g').data(values).join('g').attr('transform', (_, i) => `translate(0,${i * rowHeight})`);
  rows.append('text').attr('class', 'bar-label').attr('x', 0).attr('y', 17).text(d => d[0]);
  rows.append('rect').attr('class', 'bar-track').attr('x', labelWidth).attr('y', 6).attr('rx', 3)
    .attr('width', barWidth).attr('height', 14);
  rows.append('rect').attr('x', labelWidth).attr('y', 6).attr('rx', 3)
    .attr('width', d => x(d[1])).attr('height', 14).attr('fill', d => ctx.color(d[0]));
  rows.append('text').attr('class', 'bar-value').attr('x', width - right).attr('y', 17)
    .attr('text-anchor', 'end').text(d => d[1]);
}

function achievements(riderId) {
  const link = r => `<a href="${hrefStage(r.year, r.code, { rider: riderId })}">${r.year} · stage ${esc(r.code)}</a>`;
  const wins = ctx.data.results.filter(r => r.winner?.id === riderId);
  const byType = winsByType(riderId);
  const jerseys = JERSEYS
    .map(([key, label]) => ({ key, label, days: ctx.data.results.filter(r => r[key]?.id === riderId).length }))
    .filter(j => j.days);
  return `
    <h3>Stage wins since 2022: ${wins.length}</h3>
    ${wins.length ? `<ul class="wins">${wins.map(r => `<li>${link(r)}</li>`).join('')}</ul>` : ''}
    ${byType.length ? `<h3>Stage wins by stage type</h3><div class="wins-by-type-chart"></div>` : ''}
    ${jerseys.length ? `<h3>Days in a jersey since 2022</h3>
      <dl class="details">${jerseys.map(j => `<div><dt><i class="jersey ${j.key}"></i>${j.label}</dt><dd>${j.days}</dd></div>`).join('')}</dl>` : ''}`;
}

function finishes(riderId) {
  const found = [...ctx.data.top10.values()]
    .flatMap(s => s.rows.filter(r => r.id === riderId).map(r => ({ ...s, rank: r.rank })))
    .sort((a, b) => b.year - a.year || a.code - b.code);
  const years = window.d3.group(found, d => d.year);
  return `
    <h3>Top 10 stage finishes since 2022: ${found.length}</h3>
    ${[...years].map(([year, list]) => `<div class="finishes"><b>${year}</b><ul>${list.map(f =>
      `<li><a class="${f.rank <= 3 ? 'podium' : ''}" href="${hrefStage(year, f.code, { rider: riderId })}" title="Stage ${f.code}: finished ${f.rank}">S${f.code}<span>${f.rank}</span></a></li>`).join('')}</ul></div>`).join('')}
    ${found.length ? `<p class="credit">Each box: stage, then position.</p>${credit('https://en.wikipedia.org/wiki/Tour_de_France')}` : ''}`;
}

const initials = name => name.split(/\s+/).filter((_, i, all) => i === 0 || i === all.length - 1).map(w => w[0]).join('').toUpperCase();

// The initials stay in place until (and unless) a photo is found.
async function showPhoto(figure, name) {
  const photo = await riderPhoto(name);
  if (!photo || !figure.isConnected) return;   // none, or the drawer moved on
  const img = new Image();
  img.alt = name;
  img.onload = () => {
    figure.querySelector('.photo').replaceChildren(img);
    figure.querySelector('figcaption').innerHTML =
      `Photo: <a href="${esc(photo.page)}" target="_blank" rel="noopener">${esc(photo.author)}, ${esc(photo.license)}</a>`;
  };
  img.src = photo.src;
}

export function initDrawer() {
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !drawer().hidden) setQuery({ rider: null, team: null });
  });
  drawer().addEventListener('click', event => {
    if (event.target.closest('.drawer-close')) setQuery({ rider: null, team: null });
  });
}

function riderBody(riderId, rider) {
  return `<figure class="rider-photo"><div class="photo"><span>${esc(initials(rider.name))}</span></div><figcaption></figcaption></figure>
    <dl class="details">
      <div><dt>Nationality</dt><dd>${esc(country(rider.nationality))}</dd></div>
      <div><dt>Team in ${rider.year}</dt><dd><a href="${hrefPanel({ team: rider.teamId })}">${esc(rider.teamName)}</a></dd></div>
    </dl>
    ${compareSection(rider.year, editionStats(rider.year).riders.length, 'riders')}
    <h3>Overall rank by year</h3>
    <div class="history"></div>
    ${achievements(riderId)}
    ${finishes(riderId)}`;
}

// Called on every route change with the URL's query.
export function syncDrawer({ rider: riderId, team: teamId }) {
  const el = drawer();
  if (!riderId && !teamId) {
    if (!el.hidden) {
      el.hidden = true;
      shown = null;
      state.selectedRiderId = null;
      returnFocus?.focus?.();
      returnFocus = null;
    }
    return;
  }
  if (el.hidden) returnFocus = document.activeElement;
  state.selectedRiderId = riderId ?? null;
  const rider = riderId ? ctx.data.index.rider(riderId, ctx.year) : null;
  const team = teamId ? ctx.data.index.team(teamId) : null;
  const title = riderId ? rider?.name ?? 'Unknown rider' : team ? `${team.name} · ${team.year}` : 'Unknown team';
  const body = riderId ? rider && riderBody(riderId, rider) : team && teamPanel(team);

  // The links depend on the page underneath, so redraw even if the same panel stays
  // open while that page changes; then keep the scroll position and the focus.
  const key = `${riderId ?? ''}/${teamId ?? ''}`;
  const scroll = key === shown ? el.scrollTop : 0;
  el.classList.toggle('is-team', !riderId);
  el.innerHTML = `
    <div class="drawer-head"><div>${riderId && team ? `<a class="drawer-back" href="${hrefPanel({ team: teamId })}">← ${esc(team.name)}</a>` : ''}<h2>${esc(title)}</h2></div><button class="drawer-close" type="button" aria-label="Close panel">✕</button></div>
    <div class="drawer-body">${body || ''}</div>`;
  el.hidden = false;   // before drawing: the strips measure their width
  if (riderId && rider) {
    drawCompare(el, editionStats(rider.year).riders, riderId, 'riders', id => setQuery({ rider: id, team: null }));
    showPhoto(el.querySelector('.rider-photo'), rider.name);
    drawHistory(el.querySelector('.history'), ctx.data.gc.get(riderId) ?? []);
    const winsChart = el.querySelector('.wins-by-type-chart');
    if (winsChart) drawWinsByType(winsChart, winsByType(riderId));
  } else if (team && !riderId) {
    drawCompare(el, editionStats(team.year).teams, team.id, 'teams', id => setQuery({ team: id }));
  }
  el.scrollTop = scroll;
  if (key !== shown) el.querySelector('.drawer-close').focus({ preventScroll: true });
  shown = key;
}
