// Team page (skeleton). Full-width page: the shell hides the map (mode "page").
// Reached by clicking a team name. Shows the roster from pcs_startlists.csv.
// Still to do:
//   - stage wins and jerseys: stage winner strings in TDF_Stages_History.csv include the team
//   - team vs individual success: stage wins against best GC rank (TDF_Riders_History.csv)
//   Not buildable from current data: top-3/top-10 matrix, points treemap, team classification.
import { ctx, esc } from '../shell.js';
import { state } from '../state.js';
import { hrefOverview, hrefTeam } from '../router.js';

export const id = 'team';
export const mode = 'page';
export const crumbs = () => [
  { label: 'Overview', href: hrefOverview(state.year) },
  { label: 'Team' }
];

export async function mount(pane, { id: teamId }) {
  state.selectedStageId = null;
  state.hoveredStageId = null;
  const team = ctx.data.index.team(teamId);
  const riders = [...(team?.riders ?? [])].sort((a, b) => a.number - b.number);
  pane.innerHTML = `
    <a class="back-link" href="${hrefOverview(state.year)}">← Back to overview</a>
    <h1 tabindex="-1">${esc(team ? `${team.name} · ${team.year}` : 'Team not found')}</h1>
    <ul class="roster">${riders.map(r => `<li><span>${r.number}</span><a href="${hrefTeam(teamId, { rider: r.id })}">${esc(r.name)}</a></li>`).join('')}</ul>`;
}

export function unmount() {}
