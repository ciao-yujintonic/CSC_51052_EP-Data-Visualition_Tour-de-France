// Ranking history for the rider panel: time behind the winner at each Tour, over the
// whole field. Each year has a smoothed shape of all finishers' gaps (wider where more
// riders finished); dots are this rider, labelled with the final rank; the dashed line
// is the rider's own average, written in `caption`. Higher is better.
import { ctx } from './shell.js';
import { gapText, share } from './compare.js';
import { toHash } from './router.js';

const d3 = window.d3;
const HEIGHT = 210, M = { top: 22, right: 4, bottom: 34, left: 44 };
const BAND = 900;   // smoothing, in seconds

// Editions we have pages for open on click, with this rider still in the panel.
export function drawHistory(node, caption, rows) {
  const ranked = rows.filter(d => d.rank !== null && d.gap !== null);
  if (!ranked.length) { node.textContent = 'No final ranking on record.'; return; }
  const width = node.clientWidth;
  const years = d3.range(d3.min(rows, d => d.year), d3.max(rows, d => d.year) + 1);
  const field = new Map(years.map(year => [year, ctx.data.gcGaps[year] ?? []]));
  const x = d3.scaleBand(years, [M.left, width - M.right]);
  const y = d3.scaleLinear([0, d3.max([...field.values()].flat().concat(ranked.map(d => d.gap)))], [M.top, HEIGHT - M.bottom]);
  const middle = year => x(year) + x.bandwidth() / 2;
  const byYear = new Map(rows.map(d => [d.year, d]));
  const finished = year => ranked.includes(byYear.get(year));

  const mean = d3.mean(ranked, d => d.gap);
  const standing = d => {
    const all = field.get(d.year);
    const slower = all.filter(gap => gap > d.gap).length;
    if (d.rank === 1) return `Best of ${all.length} finishers`;
    return slower ? `Better than ${share(slower, all.length)} finishers` : `Last of ${all.length} finishers`;
  };

  node.replaceChildren();
  const svg = d3.select(node).append('svg').attr('viewBox', `0 0 ${width} ${HEIGHT}`).attr('role', 'img')
    .attr('aria-label', 'Final overall ranking by year: ' + ranked.map(d => `${d.year}, ${d.rank}, ${gapText(d.gap)}`).join('; '));
  const axis = svg.append('g').attr('class', 'history-axis');
  const hours = d3.range(0, Math.floor(y.domain()[1] / 3600) + 1);
  axis.selectAll('line').data(hours).join('line').attr('x1', M.left).attr('x2', width - M.right).attr('y1', h => y(h * 3600)).attr('y2', h => y(h * 3600));
  axis.selectAll('text.gap').data(hours).join('text').attr('class', 'gap').attr('x', M.left - 6).attr('y', h => y(h * 3600) + 4)
    .attr('text-anchor', 'end').text(h => h ? `+${h}h` : 'winner');
  const step = Math.ceil(years.length / 14);
  const open = year => ctx.data.years.includes(year) ? toHash(['overview', year], { rider: rows[0].id }) : null;
  axis.selectAll('a').data(years.filter(t => (years.at(-1) - t) % step === 0)).join('a').attr('href', open)
    .append('text').attr('class', t => `year${t === ctx.year ? ' is-current' : ''}`)
    .attr('x', middle).attr('y', HEIGHT - 4).attr('text-anchor', 'middle').text(t => years.length > 8 ? `’${String(t).slice(2)}` : t);

  const shapes = years.map(year => {
    const gaps = field.get(year);
    const high = d3.max(gaps) ?? 0;
    return { year, points: d3.range(61).map(i => high * i / 60).map(t => [t, d3.sum(gaps, g => Math.exp(-.5 * ((t - g) / BAND) ** 2))]) };
  });
  const spread = d3.scaleLinear([0, d3.max(shapes, s => d3.max(s.points, p => p[1]))], [0, Math.min(x.bandwidth() / 2 - 1, 34)]);
  const fields = svg.selectAll('path.history-field').data(shapes).join('path')
    .attr('class', s => finished(s.year) ? 'history-field' : 'history-field is-away')
    .attr('d', s => d3.area().x0(p => middle(s.year) - spread(p[1])).x1(p => middle(s.year) + spread(p[1])).y(p => y(p[0]))(s.points));

  if (ranked.length > 1) {
    caption.textContent = `average ${gapText(mean)}`;
    svg.append('line').attr('class', 'compare-average').attr('x1', M.left).attr('x2', width - M.right).attr('y1', y(mean)).attr('y2', y(mean));
  }
  svg.append('path').attr('class', 'history-line')
    .attr('d', d3.line().defined(finished).x(middle).y(t => y(byYear.get(t).gap))(years));
  const point = svg.selectAll('g.point').data(ranked).join('g').attr('class', 'point').attr('transform', d => `translate(${middle(d.year)},${y(d.gap)})`);
  point.append('circle').attr('r', 4.5);
  point.append('text').attr('y', -9).attr('text-anchor', 'middle').text(d => d.rank);
  // On the startlist but without a final ranking.
  svg.selectAll('text.history-none').data(rows.filter(d => !ranked.includes(d))).join('text').attr('class', 'history-none')
    .attr('x', d => middle(d.year)).attr('y', HEIGHT - 20).attr('text-anchor', 'middle').text('–');

  const tooltip = d3.select('#tooltip');
  svg.on('pointermove', event => {
    const at = d3.pointer(event, svg.node())[0];
    const year = d3.least(years, t => Math.abs(middle(t) - at));
    const d = byYear.get(year);
    fields.classed('is-hovered', s => s.year === year);
    svg.style('cursor', open(year) ? 'pointer' : null);
    tooltip.text(finished(year) ? `${year}: ranked ${d.rank}\n${d.gap ? `${gapText(d.gap)} behind the winner` : 'Winner'}\n${standing(d)}`
      : d ? `${year}: on the startlist, no final ranking` : `${year}: no ranking on record`).property('hidden', false);
    const box = tooltip.node().getBoundingClientRect();
    tooltip.style('left', `${Math.max(8, Math.min(event.clientX + 15, innerWidth - box.width - 8))}px`)
      .style('top', `${Math.max(8, Math.min(event.clientY + 15, innerHeight - box.height - 8))}px`);
  }).on('pointerleave', () => { fields.classed('is-hovered', false); tooltip.property('hidden', true); })
    .on('click', event => {
      if (event.target.closest('a[href]')) { tooltip.property('hidden', true); return; }   // the link does it
      const at = d3.pointer(event, svg.node())[0];
      const href = open(d3.least(years, t => Math.abs(middle(t) - at)));
      if (!href) return;
      event.preventDefault();
      tooltip.property('hidden', true);
      location.hash = href;
    });
}
