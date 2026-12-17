// App entry: loads data, owns the shell (persistent map, pane, drawer, nav bar)
// and dispatches routes to pane views. Views live in js/views/.
import { loadData } from './data.js';
import { initMap, resetMap, focusStage } from './map.js';
import { ctx, esc, hideTooltip } from './shell.js';
import { state } from './state.js';
import { startRouter, parseHash, toHash, hrefOverview, hrefTeams, hrefStage } from './router.js';
import { initDrawer, syncDrawer } from './drawer.js';
import * as overview from './views/overview.js';
import * as stage from './views/stage.js';

const d3 = window.d3;
let current = null;
let currentKey = null;
let navToken = 0;

// Stages or Teams, the edition, and (under Stages) one stage or all of them. A rider's
// panel stays open along the way; a team's only within its own edition.
function renderNav({ year, code, tab }) {
  const nav = document.getElementById('site-nav');
  const keep = other => { const { rider, team } = parseHash().query; return other === year ? { rider, team } : { rider }; };
  const teams = tab === 'teams';
  const stages = ctx.year === year ? ctx.stages : [];
  const option = (value, label, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
  nav.innerHTML = `
    <a data-page="stages" href="${hrefOverview(year)}"${teams ? '' : ' aria-current="page"'}>Stages</a>
    <a data-page="teams" href="${hrefTeams(year)}"${teams ? ' aria-current="page"' : ''}>Teams</a>
    <select id="year-select" aria-label="Edition">${ctx.data.years.map(y => option(y, y, y === year)).join('')}</select>
    ${teams ? '' : `<select id="stage-select" aria-label="Stage">${option('', 'All stages', !code)}${
      stages.length ? stages.map(s => option(s.code, `S${s.code} · ${s.start} → ${s.finish}`, String(s.code) === String(code))).join('')
        : code ? option(code, `S${code}`, true) : ''}</select>`}`;
  nav.onclick = event => {
    const link = event.target.closest('a');
    if (link) link.href = (link.dataset.page === 'teams' ? hrefTeams : hrefOverview)(year, keep(year));
  };
  nav.onchange = ({ target }) => {
    if (target.id === 'year-select') location.hash = (teams ? hrefTeams : hrefOverview)(+target.value, keep(+target.value));
    else location.hash = target.value ? hrefStage(year, target.value, keep(year)) : hrefOverview(year, keep(year));
  };
}

function resolve({ segments }) {
  const [name, ...rest] = segments;
  const years = ctx.data.years;
  const defaultYear = years.includes(2025) ? 2025 : years.at(-1);
  if (name === 'stage' && rest.length >= 2) return { view: stage, params: { year: +rest[0], code: rest[1] } };
  return { view: overview, params: { year: years.includes(+rest[0]) ? +rest[0] : defaultYear, tab: name === 'teams' ? 'teams' : 'stages' } };
}

async function dispatch(route) {
  // Teams used to be a page: send old links to the team's edition with its panel open.
  if (route.segments[0] === 'team') {
    const [, id] = route.segments;
    history.replaceState(null, '', toHash(['overview', ctx.data.index.team(id)?.year], { ...route.query, team: id }));
    route = parseHash();
  }
  const { view, params } = resolve(route);
  // Rewrite an unknown edition (or an empty hash) to a canonical URL.
  if (view === overview && +route.segments[1] !== params.year) {
    history.replaceState(null, '', toHash([params.tab === 'teams' ? 'teams' : 'overview', params.year], route.query));
  }
  const key = `${view.id}/${JSON.stringify(params)}`;
  // A query-only change (opening a side panel) must not remount the page.
  if (key !== currentKey) {
    const token = ++navToken;
    current?.unmount?.();
    current = view;
    currentKey = key;
    hideTooltip();
    document.getElementById('shell').dataset.view = view.id;
    renderNav(params);
    const pane = document.getElementById('pane');
    try {
      await view.mount(pane, params, () => token === navToken);
      if (token === navToken) renderNav(params);   // now with the stage names
      if (token === navToken) pane.querySelector('h1')?.focus({ preventScroll: true });
    } catch (error) {
      if (token === navToken) showError(error);
    }
    if (token !== navToken) return;   // a newer navigation owns the panel
  }
  syncDrawer(route.query);
}

function showError(error) {
  console.error(error);
  document.getElementById('pane').innerHTML =
    `<p id="status" class="error">Unable to load visualization: ${esc(error.message)}. Run this project through a local HTTP server.</p>`;
}

async function createApp() {
  ctx.data = await loadData();
  if (!ctx.data.years.length) throw new Error('No editions found in route-files.json');
  document.getElementById('map-stage').dataset.engine = await initMap();
  initDrawer();
  d3.select('#reset-map').on('click', () => {
    const selected = ctx.stages.find(d => d.id === state.selectedStageId);
    if (selected) focusStage(selected); else resetMap();
  });
  await startRouter(dispatch);
}

createApp().catch(showError);
