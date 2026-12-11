// Team page (skeleton). Full-width page: the shell hides the map (mode "page").
// Reached by clicking a team name. Shows the roster from pcs_startlists.csv and a
// rider-by-stage matrix of top 10 finishes (collected from Wikipedia).
// Still to do:
//   - stage wins and jerseys: stage winner strings in TDF_Stages_History.csv include the team
//   - team vs individual success: stage wins against best GC rank (TDF_Riders_History.csv)
//   Not collected: points treemap, team classification.
import { ctx, esc } from '../shell.js';
import { state } from '../state.js';
import { hrefOverview, hrefTeam, hrefStage } from '../router.js';
import { credit } from '../riders.js';

export const id = 'team';
export const mode = 'page';
export const crumbs = () => [
  { label: 'Overview', href: hrefOverview(state.year) },
  { label: 'Team' }
];

function matrix(teamId, year, riders) {
  const stages = [...ctx.data.top10.values()].filter(s => s.year === year).sort((a, b) => a.code - b.code);
  const rank = (stage, rider) => stage.rows.find(r => r.id === rider.id)?.rank;
  const rows = riders.map(r => ({ ...r, ranks: stages.map(s => rank(s, r)) })).filter(r => r.ranks.some(Boolean));
  const all = rows.flatMap(r => r.ranks).filter(Boolean);
  if (!rows.length) return `<h2>Top 10 stage finishes</h2><p>None in ${year}.</p>`;
  const cell = (r, s, value) => !value ? '<td></td>'
    : `<td class="${value <= 3 ? 'podium' : 'ten'}"><a href="${hrefStage(year, s.code, { rider: r.id })}" aria-label="${esc(r.name)}, stage ${s.code}: ${value}">${value}</a></td>`;
  return `<h2>Top 10 stage finishes</h2>
    <p><b>${all.filter(v => v <= 3).length}</b> top 3 · <b>${all.length}</b> top 10</p>
    <div class="matrix"><table>
      <thead><tr><th scope="col">Rider / stage</th>${stages.map(s => `<th scope="col">${s.code}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row"><a href="${hrefTeam(teamId, { rider: r.id })}">${esc(r.name)}</a></th>${stages.map((s, i) => cell(r, s, r.ranks[i])).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${credit(`https://en.wikipedia.org/wiki/${year}_Tour_de_France`)}`;
}

export async function mount(pane, { id: teamId }) {
  state.selectedStageId = null;
  state.hoveredStageId = null;
  const team = ctx.data.index.team(teamId);
  const riders = [...(team?.riders ?? [])].sort((a, b) => a.number - b.number);
  pane.innerHTML = `
    <a class="back-link" href="${hrefOverview(state.year)}">← Back to overview</a>
    <h1 tabindex="-1">${esc(team ? `${team.name} · ${team.year}` : 'Team not found')}</h1>
    ${team ? matrix(teamId, team.year, riders) : ''}
    <h2>Riders</h2>
    <ul class="roster">${riders.map(r => `<li><span>${r.number}</span><a href="${hrefTeam(teamId, { rider: r.id })}">${esc(r.name)}</a></li>`).join('')}</ul>`;
}

export function unmount() {}
