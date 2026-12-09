// Team page (skeleton). Full-width page: the shell hides the map (mode "page").
// Reached by clicking a team name (stage winner, GC table), so it only makes sense
// once those links exist. Planned content (Team work package):
//   - details and roster: pcs_startlists.csv (team_url is the id, e.g. uae-team-emirates-xrg-2025)
//   - stage wins and jerseys: stage winner strings in TDF_Stages_History.csv include the team
//   - team vs individual success: stage wins against best GC rank (TDF_Riders_History.csv)
//   Not buildable from current data: top-3/top-10 matrix, points treemap, team classification.
import { esc } from '../shell.js';
import { state } from '../state.js';
import { hrefOverview } from '../router.js';

export const id = 'team';
export const mode = 'page';
export const crumbs = () => [
  { label: 'Overview', href: hrefOverview(state.year) },
  { label: 'Team' }
];

export async function mount(pane, { id: teamId }) {
  state.selectedStageId = null;
  state.hoveredStageId = null;
  pane.innerHTML = `
    <a class="back-link" href="${hrefOverview(state.year)}">← Back to overview</a>
    <h1 tabindex="-1">${esc(teamId)}</h1>`;
}

export function unmount() {}
