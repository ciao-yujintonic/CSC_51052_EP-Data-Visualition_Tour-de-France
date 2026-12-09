// Stage page. The persistent map flies to the stage; this pane holds its details.
// Done: facts, elevation profile (views/profile.js, linked to the map).
// To do (Stage Detail work package):
//   - Stage winner and jersey holders (yellow, green, polka-dot, white) after this
//     stage, from TDF_Stages_History.csv. Winners and holders link to the rider drawer
//     (?rider=<id>) and the team page, which needs the canonical rider id first.
//   - Stage results (top 5 with times) are NOT in the data; only the winner is.
import { ctx, ensureYear, esc } from '../shell.js';
import { updateMap, focusStage } from '../map.js';
import { state } from '../state.js';
import { hrefOverview, hrefStage } from '../router.js';
import { drawProfile, profileStats } from './profile.js';

let profile = null;

const d3 = window.d3;

export const id = 'stage';
export const mode = 'map';
export const crumbs = ({ year, code }) => [
  { label: `Overview ${year}`, href: hrefOverview(year) },
  { label: `Stage ${code}` }
];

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

    <section class="profile-card" aria-labelledby="profile-title">
      <h2 id="profile-title">Elevation profile</h2>
      <p id="profile-readout" class="profile-readout" role="status"></p>
      <div id="stage-profile"></div>
      ${stage.missingElevation ? `<p class="note">${stage.missingElevation} elevation samples are missing and shown as gaps.</p>` : ''}
    </section>`;
  profile = drawProfile(pane.querySelector('#stage-profile'), stage, pane.querySelector('#profile-readout'), ctx.color(stage.type));
  ctx.refresh();
  focusStage(stage);
}

export function unmount() {
  ctx.refresh = () => {};
  profile?.destroy();
  profile = null;
}
