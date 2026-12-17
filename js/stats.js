// One edition's numbers for every rider and every team on the startlist, so a single
// rider or team can be compared with all the others. Nobody is left out: a rider
// without a win counts as 0. bestGcRank is null when there is no final ranking.
//   gcGap is seconds behind the winner (riders only).
//   jerseyLeads counts each of the four jerseys after each stage.
import { ctx } from './shell.js';

const JERSEYS = ['yellow', 'green', 'polka', 'white'];
const cache = new Map();   // year -> { riders, teams }

function compute(year) {
  const { index, results, top10, gc } = ctx.data;
  const blank = ({ id, name }) => ({ id, name, stageWins: 0, topTens: 0, jerseyLeads: 0, bestGcRank: null, gcGap: null });
  const riders = new Map(index.ridersIn(year).map(r => [r.id, { ...blank(r), teamId: r.teamId }]));
  const teams = new Map(index.teamsIn(year).map(t => [t.id, blank(t)]));
  const both = id => { const rider = riders.get(id); return rider ? [rider, teams.get(rider.teamId)] : []; };

  for (const result of results) {
    if (result.year !== year) continue;
    if (riders.has(result.winner?.id)) riders.get(result.winner.id).stageWins++;
    // From the stage file's team name, so a team time trial counts for the team.
    if (teams.has(result.team?.id)) teams.get(result.team.id).stageWins++;
    JERSEYS.forEach(key => both(result[key]?.id).forEach(d => { d.jerseyLeads++; }));
  }
  for (const stage of top10.values()) {
    if (stage.year === year) stage.rows.forEach(row => both(row.id).forEach(d => { d.topTens++; }));
  }
  for (const id of riders.keys()) {
    const { rank = null, gap = null } = gc.get(id)?.find(d => d.year === year) ?? {};
    riders.get(id).gcGap = gap;
    if (rank !== null) both(id).forEach(d => { d.bestGcRank = Math.min(d.bestGcRank ?? Infinity, rank); });
  }
  return { riders: [...riders.values()], teams: [...teams.values()] };
}

export function editionStats(year) {
  if (!cache.has(year)) cache.set(year, compute(year));
  return cache.get(year);
}
