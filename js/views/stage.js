// Stage page. The persistent map flies to the stage; this pane holds its details.
// Elevation profile (views/profile.js, linked to the map) first, then winner, jersey
// holders and top 10 (collected from Wikipedia). On tablets and up the whole page fits
// the window: the profile takes the height that is left.
import { ctx, ensureYear, esc } from '../shell.js';
import { updateMap, focusStage } from '../map.js';
import { state } from '../state.js';
import { hrefOverview, hrefStage, parseHash } from '../router.js';
import { drawProfile, profileStats } from './profile.js';
import { credit } from '../riders.js';
import { JERSEYS, jerseyIcon } from '../jersey.js';

let profile = null;

const d3 = window.d3;

export const id = 'stage';

function results(stage) {
  const r = stage.result;
  if (!r) return '';
  const rider = p => !p ? '—' : p.id ? `<a href="${hrefStage(stage.year, stage.code, { rider: p.id })}">${esc(p.name)}</a>` : esc(p.name);
  const team = t => !t ? '' : t.id ? `<a href="${hrefStage(stage.year, stage.code, { team: t.id })}">${esc(t.name)}</a>` : esc(t.name);
  const winner = r.winner ? `<strong>${rider(r.winner)}</strong><span>${team(r.team)}</span>` : `<strong>${team(r.team) || '—'}</strong>`;
  return `<section class="results" aria-label="Winner and jerseys">
    <div class="winner"><h2>Stage winner</h2>${winner}</div>
    <h2>Jerseys after the stage</h2>
    <dl class="jerseys">${JERSEYS.map(([key, label]) => `<div><dt>${jerseyIcon(key)}${label}</dt><dd>${rider(r[key])}</dd></div>`).join('')}</dl>
  </section>`;
}

function topTen(stage) {
  const top = ctx.data.top10.get(`${stage.year}-${stage.code}`);
  if (!top?.rows.length) return '';
  const name = r => r.id ? `<a href="${hrefStage(stage.year, stage.code, { rider: r.id })}">${esc(r.name)}</a>` : esc(r.name);
  return `<section class="results" aria-labelledby="top-title">
    <h2 id="top-title">Top 10</h2>
    <ol class="top-ten">${top.rows.map(r => `<li><b>${r.rank}</b><span>${name(r)}</span><time>${esc(r.time)}</time></li>`).join('')}</ol>
    ${credit(top.url)}
  </section>`;
}

export async function mount(pane, { year, code }, isCurrent) {
  state.selectedStageId = null;
  state.hoveredStageId = null;
  state.stageType = 'All';
  pane.innerHTML = '';

  const stages = await ensureYear(year);
  if (!stages || !isCurrent()) return;

  const index = stages.findIndex(d => String(d.code) === String(code));
  const stage = stages[index];
  ctx.refresh = () => updateMap(state, ctx.color, ctx.stages);
  if (!stage) {
    pane.innerHTML = `<a class="back-link" href="${hrefOverview(year)}">← Back to overview</a><h1 tabindex="-1">Stage ${esc(code)} not found</h1>`;
    ctx.refresh();
    focusStage(null);
    return;
  }

  state.selectedStageId = stage.id;
  const prev = stages[index - 1];
  const next = stages[index + 1];
  const stats = profileStats(stage);
  const fmt = d3.format(',.0f');
  const link = (s, label, rel) => `<a href="${hrefStage(year, s.code)}" rel="${rel}" data-code="${esc(s.code)}">${label}</a>`;
  const sameType = stages.some(s => s !== stage && s.type === stage.type);
  const facts = [
    `Stage ${esc(stage.code)}`,
    stage.distance === null ? '' : `${stage.distance.toFixed(1)} km`,
    stage.type === 'Unknown' ? '' : esc(stage.type),
    stats ? `${fmt(stats.min)} to ${fmt(stats.max)} m` : ''
  ].filter(Boolean);
  pane.innerHTML = `
    <div class="stage-head">
      <h1 tabindex="-1">${esc(stage.start)} → ${esc(stage.finish)}</h1>
      <nav class="stage-nav" aria-label="Other stages">${prev ? link(prev, `← Stage ${prev.code}`, 'prev') : ''}<a href="${hrefOverview(year)}">All stages</a>${next ? link(next, `Stage ${next.code} →`, 'next') : ''}</nav>
      <p class="stage-facts">${facts.map(f => `<span>${f}</span>`).join('')}</p>
    </div>

    <section class="profile-card" aria-labelledby="profile-title">
      <div class="panel-heading"><h2 id="profile-title">Elevation profile</h2><p id="profile-readout" class="profile-readout" role="status"></p><button id="profile-compare" class="filter" type="button">Compare stages</button></div>
      <div id="stage-profile"></div>
      <div class="profile-key" style="--type: ${ctx.color(stage.type)}"><span><i class="this"></i>Stage ${esc(stage.code)}</span>${sameType ? `<span><i class="same"></i>Other ${esc(stage.type)} stages</span>` : ''}<span><i></i>${sameType ? 'Other types' : 'Other stages'}</span></div>
      ${stage.missingElevation ? `<p class="note">${stage.missingElevation} elevation samples are missing and shown as gaps.</p>` : ''}
    </section>

    <div class="stage-results">${results(stage)}${topTen(stage)}</div>`;
  profile = drawProfile(pane.querySelector('#stage-profile'), stage, pane.querySelector('#profile-readout'), ctx.color(stage.type),
    stages, pane.querySelector('#profile-compare'));
  // Moving to another stage, or back to all of them, keeps the side panel open.
  pane.querySelector('.stage-nav').addEventListener('click', event => {
    const a = event.target.closest('a');
    if (a) a.href = a.dataset.code ? hrefStage(year, a.dataset.code, parseHash().query) : hrefOverview(year, parseHash().query);
  });
  document.addEventListener('keydown', onKey);
  ctx.refresh();
  focusStage(stage);
}

// Left and right arrows move between stages, except where they already do something:
// form fields, the profile's cursor and the map.
function onKey(event) {
  const rel = { ArrowLeft: 'prev', ArrowRight: 'next' }[event.key];
  if (!rel || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (event.target.closest?.('input, select, textarea, .pf, #route-map')) return;
  document.querySelector(`.stage-nav a[rel=${rel}]`)?.click();
}

export function unmount() {
  document.removeEventListener('keydown', onKey);
  ctx.refresh = () => {};
  profile?.destroy();
  profile = null;
}
