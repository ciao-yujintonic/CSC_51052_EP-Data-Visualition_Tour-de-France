// Team panel: the side panel's content for ?team=<id> (drawer.js shows it).
// Comparison with the edition's other teams, roster from pcs_startlists.csv and a rider-by-stage matrix of top 10 finishes
// (collected from Wikipedia). Team ids include the year.
import { ctx, esc } from './shell.js';
import { hrefPanel, hrefStage } from './router.js';
import { credit } from './riders.js';
import { editionStats } from './stats.js';
import { compareSection } from './compare.js';

function matrix(teamId, year, riders) {
  const stages = [...ctx.data.top10.values()].filter(s => s.year === year).sort((a, b) => a.code - b.code);
  const rank = (stage, rider) => stage.rows.find(r => r.id === rider.id)?.rank;
  const rows = riders.map(r => ({ ...r, ranks: stages.map(s => rank(s, r)) })).filter(r => r.ranks.some(Boolean));
  const all = rows.flatMap(r => r.ranks).filter(Boolean);
  if (!rows.length) return `<h3>Top 10 stage finishes: 0</h3>`;
  // A cell opens the stage and keeps this panel.
  const cell = (r, s, value) => !value ? '<td></td>'
    : `<td class="${value <= 3 ? 'podium' : 'ten'}"><a href="${hrefStage(year, s.code, { team: teamId })}" title="${esc(r.name)}, stage ${s.code}: finished ${value}">${value}</a></td>`;
  return `<h3>Top 10 stage finishes: ${all.length}, of which ${all.filter(v => v <= 3).length} top 3</h3>
    <div class="matrix"><table>
      <thead><tr><th scope="col">Stage</th>${stages.map(s => `<th scope="col">${s.code}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row"><a href="${hrefPanel({ team: teamId, rider: r.id })}">${esc(r.name)}</a></th>${stages.map((s, i) => cell(r, s, r.ranks[i])).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${credit(`https://en.wikipedia.org/wiki/${year}_Tour_de_France`)}`;
}

export function teamPanel(team) {
  const riders = [...team.riders].sort((a, b) => a.number - b.number);
  return `${compareSection(team.year, editionStats(team.year).teams.length, 'teams')}
    ${matrix(team.id, team.year, riders)}
    <h3>Riders</h3>
    <ul class="roster">${riders.map(r => `<li><span>${r.number}</span><a href="${hrefPanel({ team: team.id, rider: r.id })}">${esc(r.name)}</a></li>`).join('')}</ul>`;
}
