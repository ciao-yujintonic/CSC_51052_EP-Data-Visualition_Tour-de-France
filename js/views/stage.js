// Stage page. The persistent map flies to the stage; this pane holds its details.
// Facts, winner and jersey holders, top 10 (collected from Wikipedia), elevation
// profile (views/profile.js, linked to the map).
import { ctx, ensureYear, esc } from '../shell.js';
import { updateMap, focusStage } from '../map.js';
import { state } from '../state.js';
import { hrefOverview, hrefStage, hrefTeam } from '../router.js';
import { drawProfile, profileStats } from './profile.js';
import { credit } from '../riders.js';

let profile = null;

const d3 = window.d3;

export const id = 'stage';
export const mode = 'map';
export const crumbs = ({ year, code }) => [
  { label: `Overview ${year}`, href: hrefOverview(year) },
  { label: `Stage ${code}` }
];

const JERSEYS = [['yellow', 'Yellow'], ['green', 'Green'], ['polka', 'Polka-dot'], ['white', 'White']];

function results(stage) {
  const r = stage.result;
  if (!r) return '';
  const rider = p => !p ? '—' : p.id ? `<a href="${hrefStage(stage.year, stage.code, { rider: p.id })}">${esc(p.name)}</a>` : esc(p.name);
  const team = t => !t ? '' : t.id ? `<a href="${hrefTeam(t.id)}">${esc(t.name)}</a>` : esc(t.name);
  const winner = r.winner ? `<strong>${rider(r.winner)}</strong><span>${team(r.team)}</span>` : `<strong>${team(r.team) || '—'}</strong>`;
  return `<section class="results" aria-label="Winner and jerseys">
    <div class="winner"><h2>Stage winner</h2>${winner}</div>
    <h2>Jerseys after the stage</h2>
    <dl class="jerseys">${JERSEYS.map(([key, label]) => `<div><dt><i class="jersey ${key}"></i>${label}</dt><dd>${rider(r[key])}</dd></div>`).join('')}</dl>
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
  const link = (s, label) => s ? `<a href="${hrefStage(year, s.code)}">${label}</a>` : `<span class="disabled">${label}</span>`;
  // The type is only worth a fact tile once stages are classified.
  const type = stage.type !== 'Unknown' ? `<div><dt>Type</dt><dd>${esc(stage.type)}</dd></div>` : '';
  pane.innerHTML = `
    <a class="back-link" href="${hrefOverview(year)}">← Back to overview</a>
    <h1 tabindex="-1">${esc(stage.start)} → ${esc(stage.finish)}</h1>
    <dl class="facts">
      <div><dt>Route distance</dt><dd>${stage.distance === null ? 'n/a' : stage.distance.toFixed(1) + ' km'}</dd></div>
      ${type}
      <div><dt>Highest point</dt><dd>${stats ? fmt(stats.max) + ' m' : 'n/a'}</dd></div>
      <div><dt>Lowest point</dt><dd>${stats ? fmt(stats.min) + ' m' : 'n/a'}</dd></div>
    </dl>
    <nav class="stage-nav" aria-label="Neighbouring stages">${link(prev, `← Stage ${prev?.code ?? ''}`)}${link(next, `Stage ${next?.code ?? ''} →`)}</nav>

    ${results(stage)}
    ${topTen(stage)}

    <section class="profile-card" aria-labelledby="profile-title">
      <div class="panel-heading"><h2 id="profile-title">Elevation profile</h2><button id="profile-compare" class="filter" type="button">Compare stages</button></div>
      <p id="profile-readout" class="profile-readout" role="status"></p>
      <div id="stage-profile"></div>
      <div class="profile-key" style="--type: ${ctx.color(stage.type)}"><span><i class="this"></i>Stage ${esc(stage.code)}</span>${stages.some(s => s !== stage && s.type === stage.type) ? `<span><i class="same"></i>Other ${esc(stage.type)} stages</span>` : ''}<span><i></i>${stages.some(s => s !== stage && s.type === stage.type) ? 'Other types' : 'Other stages'}</span></div>
      ${stage.missingElevation ? `<p class="note">${stage.missingElevation} elevation samples are missing and shown as gaps.</p>` : ''}
    </section>`;
  profile = drawProfile(pane.querySelector('#stage-profile'), stage, pane.querySelector('#profile-readout'), ctx.color(stage.type),
    stages, pane.querySelector('#profile-compare'));
  ctx.refresh();
  focusStage(stage);
}

export function unmount() {
  ctx.refresh = () => {};
  profile?.destroy();
  profile = null;
}
