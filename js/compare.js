// Comparison chart for the side panel: how one number is distributed over all riders
// or teams of the edition, and where this one lands. Right is always better.
// The curve is a smoothed (kernel density) shape; the ticks under it are the real
// values, so nothing is hidden by the smoothing. Yellow dot: this rider or team.
import { esc } from './shell.js';

const d3 = window.d3;
const HEIGHT = 112, TOP = 34, BASE = 84, SIDE = 10;

export function gapText(seconds) {
  if (!seconds) return 'winner';
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = Math.round(seconds % 60);
  return h ? `+${h}h ${String(m).padStart(2, '0')}m` : `+${m}m ${String(s).padStart(2, '0')}s`;
}

// low: the lowest value is the best. average: how the mean is written.
const count = { text: v => String(v), average: v => v.toFixed(1) };
const MEASURES = {
  topTens: { label: 'Top 10s', ...count },
  stageWins: { label: 'Stage wins', ...count },
  jerseyLeads: { label: 'Jersey days', ...count },
  gcGap: { label: 'Time gap', low: true, text: gapText, average: gapText },
  bestGcRank: { label: 'Best rank', low: true, text: v => `#${v}`, average: v => `#${v.toFixed(1)}` }
};
const SHOWN = { riders: ['topTens', 'stageWins', 'jerseyLeads', 'gcGap'], teams: ['topTens', 'stageWins', 'jerseyLeads', 'bestGcRank'] };
const chosen = { riders: 'topTens', teams: 'topTens' };   // kept from one panel to the next

// "74% of", or "1 of 140" when the share would round down to 0%.
export const share = (part, total) => part / total < .01 ? `${part} of ${total}` : `${Math.floor(part / total * 100)}% of`;

// Where `value` stands, in words. `noun` is "riders" or "teams".
function standing(value, values, low, noun) {
  const worse = values.filter(v => low ? v > value : v < value).length;
  const same = values.filter(v => v === value).length;
  const better = values.length - worse - same;
  const who = low && noun === 'riders' ? 'riders who finished' : noun;
  if (!better) return same === 1 ? `Best of ${values.length} ${who}` : `Best, shared by ${same} ${noun}`;
  if (!worse) return same === 1 ? `Lowest of ${values.length} ${who}` : `Same as ${same - 1} other ${noun}`;
  return `Better than ${share(worse, values.length)} ${who}`;
}

export const compareSection = (year, total, noun) => `<h3>${year} Tour against all ${total} ${esc(noun)}</h3>
  <div class="compare-tabs">${SHOWN[noun].map(key => `<button type="button" class="filter" data-key="${key}">${MEASURES[key].label}</button>`).join('')}</div>
  <div class="compare-chart"></div>`;

// Fills compareSection. `open(id)` is called when the value of a single rider or team is clicked.
export function drawCompare(root, all, id, noun, open) {
  const self = all.find(d => d.id === id);
  const node = root.querySelector('.compare-chart');
  if (!self || !node) return;
  const buttons = [...root.querySelectorAll('.compare-tabs button')];
  const choose = key => {
    chosen[noun] = key;
    buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.key === key));
    drawCurve(node, all, self, noun, key, open);
  };
  buttons.forEach(b => { b.onclick = () => choose(b.dataset.key); });
  choose(chosen[noun]);
}

function drawCurve(node, all, self, noun, key, open) {
  const { label, low, text, average } = MEASURES[key];
  const known = all.filter(d => d[key] !== null);
  const values = known.map(d => d[key]);
  const value = self[key];
  const mean = d3.mean(values);
  const words = value === null ? 'No final ranking' : standing(value, values, low, noun);
  const width = node.clientWidth;
  const min = low ? d3.min(values) : 0, max = d3.max(values) || 1;
  const x = d3.scaleLinear(low ? [max, min] : [min, max], [SIDE, width - SIDE]);

  // Values are whole numbers for the counts, so never smooth by less than 0.4 there.
  const band = low ? (max - min) * .05 : Math.max(.4, max * .045);
  const groups = d3.groups(known, d => d[key]).map(([v, members]) => ({ v, members }));
  const density = t => d3.sum(groups, g => g.members.length * Math.exp(-.5 * ((t - g.v) / band) ** 2));
  const points = d3.range(161).map(i => min + (max - min) * i / 160).map(t => [t, density(t)]);
  const y = d3.scaleLinear([0, d3.max(points, p => p[1])], [BASE, TOP]);

  node.replaceChildren();
  const svg = d3.select(node).append('svg').attr('viewBox', `0 0 ${width} ${HEIGHT}`).attr('role', 'img')
    .attr('aria-label', `${label}: ${value === null ? '' : `${text(value)}. `}${words}. Average ${average(mean)}.`);
  svg.append('path').attr('class', 'compare-area').attr('d', d3.area(p => x(p[0]), BASE, p => y(p[1]))(points));
  svg.append('path').attr('class', 'compare-line').attr('d', d3.line(p => x(p[0]), p => y(p[1]))(points));
  svg.append('line').attr('class', 'compare-base').attr('x1', SIDE).attr('x2', width - SIDE).attr('y1', BASE).attr('y2', BASE);
  const ticks = svg.selectAll('line.compare-tick').data(groups).join('line').attr('class', 'compare-tick')
    .attr('x1', d => x(d.v)).attr('x2', d => x(d.v)).attr('y1', BASE + 3).attr('y2', BASE + 10);

  const write = (at, top, content, name) => svg.append('text').attr('class', name).attr('y', top)
    .attr('x', Math.max(0, Math.min(width, at))).text(content)
    .attr('text-anchor', at < 45 ? 'start' : at > width - 45 ? 'end' : 'middle');
  write(0, HEIGHT - 3, text(low ? max : min));
  write(width, HEIGHT - 3, text(low ? min : max));
  svg.append('line').attr('class', 'compare-average').attr('x1', x(mean)).attr('x2', x(mean)).attr('y1', 14).attr('y2', BASE);
  write(x(mean), 10, `average ${average(mean)}`);
  const guide = svg.append('line').attr('class', 'compare-guide').attr('y1', TOP - 6).attr('y2', BASE + 10).attr('visibility', 'hidden');
  if (value === null) write(width, 10, words, 'compare-value');
  else {
    const top = y(density(value));
    svg.append('circle').attr('class', 'compare-self').attr('cx', x(value)).attr('cy', top).attr('r', 5.5);
    write(x(value) < 45 ? x(value) - 4 : x(value) > width - 45 ? x(value) + 6 : x(value), top - 10, text(value), 'compare-value');
  }

  // The whole chart reacts, picking the nearest real value.
  const tooltip = d3.select('#tooltip');
  const nearest = event => d3.least(groups, d => Math.abs(x(d.v) - d3.pointer(event, svg.node())[0]));
  const lone = d => d.members.length === 1 && d.members[0] !== self ? d.members[0] : null;
  svg.on('pointermove', event => {
    const group = nearest(event);
    ticks.classed('is-hovered', d => d === group);
    guide.attr('x1', x(group.v)).attr('x2', x(group.v)).attr('visibility', 'visible');
    svg.style('cursor', lone(group) ? 'pointer' : null);
    const mine = group.members.includes(self);
    const names = (mine ? [self, ...group.members.filter(d => d !== self)] : group.members).slice(0, 6).map(d => d.name);
    if (group.members.length > 6) names.push(`and ${group.members.length - 6} more`);
    tooltip.text([`${label}: ${text(group.v)}`, ...(mine ? [words] : []), ...names].join('\n')).property('hidden', false);
    const box = tooltip.node().getBoundingClientRect();
    tooltip.style('left', `${Math.max(8, Math.min(event.clientX + 15, innerWidth - box.width - 8))}px`)
      .style('top', `${Math.max(8, Math.min(event.clientY + 15, innerHeight - box.height - 8))}px`);
  }).on('pointerleave', () => {
    ticks.classed('is-hovered', false);
    guide.attr('visibility', 'hidden');
    tooltip.property('hidden', true);
  }).on('click', event => {
    const target = lone(nearest(event));
    if (target) { tooltip.property('hidden', true); open(target.id); }
  });
}
