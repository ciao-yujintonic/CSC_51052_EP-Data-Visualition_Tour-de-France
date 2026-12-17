// Canonical rider and team ids. The stage CSV only has name strings; the ids are the
// slugs from pcs_startlists.csv (rider_url "rider/tadej-pogacar" -> "tadej-pogacar").
// Names are matched within the same year, and anything ambiguous or unknown stays
// unmatched (id: null) rather than guessed. See docs/data-notes.md.

const FOLD = { 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ß': 'ss', 'æ': 'ae' };

const words = text => String(text || '')
  .toLowerCase()
  .replace(/[øłđßæ]/g, c => FOLD[c])
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .match(/[a-z0-9]+/g) || [];

const teamKey = name => words(String(name).replace(/\((WT|PRT)\)/gi, '')).join('');
const slug = url => String(url || '').split('/').pop();
const contains = (all, some) => some.every(w => all.includes(w));

// "VAN DER POEL Mathieu" -> "Mathieu Van Der Poel" (surnames are the all-capital words).
function displayName(raw) {
  const parts = String(raw).trim().split(/\s+/);
  const isSurname = w => w === w.toUpperCase();
  const title = w => w.toLowerCase().replace(/(^|[-'’])\p{L}/gu, c => c.toUpperCase());
  return [...parts.filter(w => !isSurname(w)), ...parts.filter(isSurname).map(title)].join(' ');
}

export function buildIndex(startlists) {
  const riderInfo = new Map(); // id -> Map(year -> details)
  const teamInfo = new Map();  // team id (includes the year) -> name and roster
  const riders = new Map();   // year -> [{ words, id }]
  const teams = new Map();    // year -> Map(teamKey -> id)
  for (const row of startlists) {
    const year = +row.year;
    if (!riders.has(year)) { riders.set(year, []); teams.set(year, new Map()); }
    riders.get(year).push({ words: words(row.rider_name), id: slug(row.rider_url) });
    teams.get(year).set(teamKey(row.team_name), slug(row.team_url));

    const id = slug(row.rider_url), teamId = slug(row.team_url);
    const name = displayName(row.rider_name);
    const teamName = row.team_name.replace(/\s*\((WT|PRT)\)\s*$/i, '');
    if (!riderInfo.has(id)) riderInfo.set(id, new Map());
    riderInfo.get(id).set(year, { id, year, name, nationality: row.nationality, teamId, teamName });
    if (!teamInfo.has(teamId)) teamInfo.set(teamId, { id: teamId, year, name: teamName, riders: [] });
    teamInfo.get(teamId).riders.push({ id, name, number: +row.rider_number });
  }

  return {
    // The rider's entry for that edition, else their latest one.
    rider(id, year) {
      const byYear = riderInfo.get(id);
      return byYear ? byYear.get(+year) || byYear.get(Math.max(...byYear.keys())) : null;
    },
    team: id => teamInfo.get(id) || null,
    ridersIn: year => [...riderInfo.values()].map(byYear => byYear.get(+year)).filter(Boolean),
    teamsIn: year => [...teamInfo.values()].filter(t => t.year === +year),
    // "Jonas Vingegaard Hansen" matches the startlist's "VINGEGAARD Jonas": same words,
    // or one name's words all inside the other's, and only one rider that year fits.
    riderId(name, year) {
      const wanted = words(name);
      if (!wanted.length) return null;
      const list = riders.get(+year) || [];
      let found = list.filter(r => r.words.length === wanted.length && contains(r.words, wanted));
      if (!found.length) found = list.filter(r => contains(wanted, r.words) || contains(r.words, wanted));
      const ids = new Set(found.map(r => r.id));
      return ids.size === 1 ? [...ids][0] : null;
    },
    teamId: (name, year) => teams.get(+year)?.get(teamKey(name)) || null
  };
}

// Winner and jersey holders of one stage CSV row.
export function stageResult(row, year, index) {
  const person = name => name?.trim() ? { name: name.trim(), id: index.riderId(name, year) } : null;
  // "Tim Merlier  (Soudal Quick-Step)", or a bare team name for a team time trial.
  const [, who = '', team] = /^(.*?)\s*(?:\((.*)\))?\s*$/.exec(row['Winner of stage'] || '') || [];
  const teamName = team || (index.teamId(who, year) ? who : null);
  return {
    winner: team || !teamName ? person(who) : null,
    team: teamName ? { name: teamName, id: index.teamId(teamName, year) } : null,
    yellow: person(row['Yellow Jersey']),
    green: person(row['Green jersey']),
    polka: person(row['Polka-dot jersey']),
    white: person(row['White jersey'])
  };
}

// Wikipedia's licence requires this credit wherever the top 10 results appear.
export const credit = url => `<p class="credit">Results: <a href="${url}" target="_blank" rel="noopener">Wikipedia</a>, CC BY-SA 4.0</p>`;

// One entry per stage for the editions we have startlists for (2022 on), used to
// collect a rider's wins and jerseys. Duplicate rows are handled as in loadStages.
export function allResults(metadata, index, stageTypes = new Map()) {
  const seen = new Map();
  for (const row of metadata) {
    const year = +row.Year, code = row.Stages;
    const key = `${year}-${code}`;
    if (year < 2022 || row.Start === 'Transfert' || seen.has(key)) continue;
    seen.set(key, { year, code, type: stageTypes.get(key) || 'Unknown', ...stageResult(row, year, index) });
  }
  return [...seen.values()].sort((a, b) => a.year - b.year || a.code - b.code);
}
