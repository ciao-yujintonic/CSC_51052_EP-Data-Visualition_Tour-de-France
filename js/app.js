// App entry: loads data, owns the shell (persistent map, pane, drawer, breadcrumb)
// and dispatches routes to pane views. Views live in js/views/.
import { loadData } from './data.js';
import { initMap, resetMap, focusStage } from './map.js';
import { ctx, esc, hideTooltip } from './shell.js';
import { state } from './state.js';
import { startRouter, parseHash, toHash } from './router.js';
import { initDrawer, syncDrawer } from './drawer.js';
import * as overview from './views/overview.js';
import * as stage from './views/stage.js';

const d3 = window.d3;
let current = null;
let currentKey = null;
let navToken = 0;

function renderCrumbs(items) {
  d3.select('#crumbs').html(`<ol>${items.map((item, i) => i === items.length - 1
    ? `<li><span aria-current="page">${esc(item.label)}</span></li>`
    : `<li><a href="${item.href}">${esc(item.label)}</a></li>`).join('')}</ol>`);
}

function resolve({ segments }) {
  const [name, ...rest] = segments;
  const years = ctx.data.years;
  const defaultYear = years.includes(2025) ? 2025 : years.at(-1);
  if (name === 'stage' && rest.length >= 2) return { view: stage, params: { year: +rest[0], code: rest[1] } };
  return { view: overview, params: { year: years.includes(+rest[0]) ? +rest[0] : defaultYear } };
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
    history.replaceState(null, '', toHash(['overview', params.year], route.query));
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
    renderCrumbs(view.crumbs(params));
    const pane = document.getElementById('pane');
    try {
      await view.mount(pane, params, () => token === navToken);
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
