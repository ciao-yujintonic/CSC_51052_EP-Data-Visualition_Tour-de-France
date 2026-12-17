// Team panel: the side panel's content for ?team=<id> (drawer.js shows it).
// Comparison with the edition's other teams, every rider's top 10 finishes by stage
// (collected from Wikipedia) and final rank, top 10s by stage type against the average
// team, and the jerseys its riders held. Team ids include the year.
import { ctx, esc } from './shell.js';
import { hrefPanel, hrefStage } from './router.js';
import { credit } from './riders.js';
import { editionStats } from './stats.js';
import { compareSection } from './compare.js';
import { JERSEYS, jerseyIcon } from './jersey.js';

const typeOf = stage => ctx.data.stageTypes.get(`${stage.year}-${stage.code}`) ?? 'Unknown';

function matrix(team, stages, riders) {
  const finals = new Map(editionStats(team.year).riders.map(d => [d.id, d.bestGcRank]));
  const wonByTeam = s => ctx.data.results.some(r => r.year === s.year && String(r.code) === s.code && !r.winner && r.team?.id === team.id);
  // A cell opens the stage and keeps this panel.
  const href = s => hrefStage(team.year, s.code, { team: team.id });
  const cell = (rider, row) => s => {
    if (wonByTeam(s)) return row ? '' : `<td class="podium team-win" rowspan="${riders.length}"><a href="${href(s)}" title="Stage ${s.code}: team time trial won">team win</a></td>`;
    const rank = s.rows.find(r => r.id === rider.id)?.rank;
    return !rank ? '<td></td>'
      : `<td class="${rank <= 3 ? 'podium' : 'ten'}"><a href="${href(s)}" title="${esc(rider.name)}, stage ${s.code}: finished ${rank}">${rank}</a></td>`;
  };
  return `<div class="matrix"><table>
      <thead><tr><th scope="col">Stage</th>${stages.map(s => `<th scope="col" title="${esc(typeOf(s))}">${s.code}<i style="background:${ctx.color(typeOf(s))}"></i></th>`).join('')}<th scope="col" class="final">Final rank</th></tr></thead>
      <tbody>${riders.map((r, i) => `<tr><th scope="row"><a href="${hrefPanel({ team: team.id, rider: r.id })}">${esc(r.name)}</a></th>${stages.map(cell(r, i)).join('')}<td class="final">${finals.get(r.id) ?? '–'}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

// One bar per stage type: this team's top 10s, with a line at the average team's.
// The scale ends at the edition's highest bar, so teams can be compared.
function byType(team, stages) {
  const teams = editionStats(team.year).teams.length;
  const ids = new Set(team.riders.map(r => r.id));
  const rows = ['Flat', 'Hilly', 'Mountain', 'ITT'].map(type => {
    const list = stages.filter(s => typeOf(s) === type);
    const finishes = list.flatMap(s => s.rows);
    const perTeam = window.d3.rollup(finishes.filter(r => r.id), v => v.length, r => ctx.data.index.rider(r.id, team.year)?.teamId);
    return { type, stages: list.length, best: Math.max(0, ...perTeam.values()), mine: finishes.filter(r => ids.has(r.id)).length, average: finishes.length / teams };
  }).filter(d => d.stages);
  if (!rows.length) return '';
  const max = Math.max(...rows.map(d => d.best));
  const share = v => `${(v / max * 100).toFixed(1)}%`;
  return `<h3 class="history-title">Top 10s by stage type <span>average team</span></h3>
    <div class="type-bars">${rows.map(d => `<div title="${d.mine} top 10s, average team ${d.average.toFixed(1)}">
      <span>${d.type} <small>${d.stages} stage${d.stages > 1 ? 's' : ''}</small></span>
      <div><i style="width:${share(d.mine)};background:${ctx.color(d.type)}"></i><em style="left:${share(d.average)}"></em></div><b>${d.mine}</b></div>`).join('')}</div>`;
}

function jerseysHeld(team) {
  const ids = new Map(team.riders.map(r => [r.id, r.name]));
  const held = JERSEYS.map(([key, label]) => {
    const days = window.d3.rollups(ctx.data.results.filter(r => r.year === team.year && ids.has(r[key]?.id)), v => v.length, r => r[key].id);
    return { key, label, days: days.sort((a, b) => b[1] - a[1]) };
  }).filter(d => d.days.length);
  if (!held.length) return '';
  return `<h3>Days in a jersey</h3>
    <dl class="details team-jerseys">${held.map(d => `<div><dt>${jerseyIcon(d.key)}${d.label}</dt><dd>${d.days.map(([id, n]) =>
      `<a href="${hrefPanel({ team: team.id, rider: id })}">${esc(ids.get(id))}</a> ${n}`).join(', ')}</dd></div>`).join('')}</dl>`;
}

export function teamPanel(team) {
  const riders = [...team.riders].sort((a, b) => a.number - b.number);
  const stages = [...ctx.data.top10.values()].filter(s => s.year === team.year).sort((a, b) => a.code - b.code);
  return `${compareSection(team.year, editionStats(team.year).teams.length, 'teams')}
    <h3>Riders and their top 10 finishes</h3>
    ${matrix(team, stages, riders)}
    ${byType(team, stages)}
    ${jerseysHeld(team)}
    ${credit(`https://en.wikipedia.org/wiki/${team.year}_Tour_de_France`)}`;
}
