const d3 = window.d3;
const width = 760;
const height = 640;
let root, projection, routeGroups, transfers, cityLabels, zoom;

export function drawMap(countries, stages, color, interact) {
  const svg = d3.select('#route-map');
  svg.selectAll('*').remove();
  svg.append('defs').append('marker').attr('id', 'transfer-arrow')
    .attr('viewBox', '0 0 8 8').attr('refX', 7).attr('refY', 4)
    .attr('markerWidth', 5).attr('markerHeight', 5).attr('orient', 'auto')
    .append('path').attr('d', 'M0,0 L8,4 L0,8').attr('fill', '#9aa2a8');
  root = svg.append('g');
  const available = stages.filter(d => d.route);
  // Fit metropolitan France and route coordinates, not French overseas territories.
  const france = countries.features.find(d => d.properties.ADMIN === 'France');
  const mainland = france?.geometry.type === 'MultiPolygon'
    ? france.geometry.coordinates.filter(p => p[0].every(c => c[0] > -10 && c[0] < 15 && c[1] > 40 && c[1] < 55)) : [];
  const fitFeatures = available.map(d => d.route);
  if (mainland.length) fitFeatures.push({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: mainland } });
  if (!fitFeatures.length) fitFeatures.push({ type: 'Feature', geometry: { type: 'MultiPoint', coordinates: [[-5, 42], [9, 51]] } });
  projection = d3.geoMercator().fitExtent([[44, 35], [width-44, height-35]], { type: 'FeatureCollection', features: fitFeatures })
    .clipExtent([[0, 0], [width, height]]);
  const path = d3.geoPath().projection(projection);
  root.append('g').attr('id', 'countries').selectAll('path').data(countries.features).enter().append('path')
    .attr('class', 'country').attr('d', path);
  const countryNames = countries.features.filter(d => ['France','Spain','Italy','Switzerland','Germany','Belgium','Luxembourg','Andorra','United Kingdom','Denmark'].includes(d.properties.ADMIN));
  root.append('g').selectAll('text').data(countryNames).enter().append('text').attr('class', 'country-label')
    .attr('transform', d => `translate(${projection([d.properties.LABEL_X, d.properties.LABEL_Y])})`)
    .text(d => d.properties.NAME_EN || d.properties.NAME);
  const connections = [];
  stages.forEach((stage, i) => {
    const next = stages[i+1];
    if (stage.last && next?.first && +next.code === +stage.code + 1) connections.push({ source: stage, target: next });
  });
  transfers = root.append('g').selectAll('path').data(connections).enter().append('path')
    .attr('class', 'transfer').attr('marker-end', 'url(#transfer-arrow)')
    .attr('d', d => `M${projection(d.source.last)}L${projection(d.target.first)}`);
  routeGroups = root.append('g').attr('id', 'routes').selectAll('g').data(available, d => d.id).enter().append('g');
  routeGroups.append('path').attr('class', 'route').attr('d', d => path(d.route)).attr('stroke', d => color(d.type));
  routeGroups.append('path').attr('class', 'route-hit').attr('d', d => path(d.route))
    .attr('tabindex', 0).attr('role', 'button').attr('aria-label', d => `Stage ${d.code}: ${d.start} to ${d.finish}`)
    .on('pointerenter', (event,d) => interact('hover', d, event))
    .on('pointermove', (event,d) => interact('move', d, event))
    .on('pointerleave', (event,d) => interact('leave', d, event))
    .on('focus', (event,d) => interact('hover', d, event))
    .on('blur', (event,d) => interact('leave', d, event))
    .on('click', (event,d) => interact('select', d, event))
    .on('keydown', (event,d) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); interact('select', d, event); } });
  routeGroups.append('circle').attr('class', 'endpoint').attr('r', 3).attr('fill', d => color(d.type))
    .attr('cx', d => projection(d.first)[0]).attr('cy', d => projection(d.first)[1]);
  routeGroups.append('rect').attr('class', 'endpoint').attr('width', 6).attr('height', 6).attr('fill', d => color(d.type))
    .attr('x', d => projection(d.last)[0]-3).attr('y', d => projection(d.last)[1]-3);
  cityLabels = root.append('g').attr('id', 'city-labels');
  zoom = d3.zoom().scaleExtent([1, 10]).on('zoom', event => root.attr('transform', event.transform));
  svg.call(zoom).call(zoom.transform, d3.zoomIdentity);
  d3.select('#map-empty').property('hidden', available.length > 0);
}

export function updateMap(state, color, stages) {
  if (!routeGroups) return;
  const matches = d => state.stageType === 'All' || d.type === state.stageType;
  const active = state.hoveredStageId || state.selectedStageId;
  routeGroups.style('display', d => matches(d) ? null : 'none')
    .style('opacity', d => active && d.id !== active && d.id !== state.selectedStageId ? .32 : 1);
  routeGroups.select('.route').attr('stroke', d => d.id === state.selectedStageId ? '#efc916' : color(d.type))
    .style('stroke-width', d => d.id === active || d.id === state.selectedStageId ? 4 : 2);
  routeGroups.selectAll('.endpoint').attr('fill', d => d.id === state.selectedStageId ? '#e5bd04' : color(d.type));
  routeGroups.select('.route-hit').attr('aria-pressed', d => d.id === state.selectedStageId);
  routeGroups.filter(d => d.id === active || d.id === state.selectedStageId).raise();
  transfers.style('display', d => matches(d.source) && matches(d.target) ? null : 'none');
  const selected = stages.find(d => d.id === active && matches(d) && d.route);
  const available = stages.filter(d => d.route && matches(d));
  const labels = selected ? [
    { point: selected.first, name: selected.start, offset: -9 },
    { point: selected.last, name: selected.finish, offset: 16 }
  ] : available.length ? [
    { point: available[0].first, name: available[0].start, offset: -9 },
    { point: available.at(-1).last, name: available.at(-1).finish, offset: 16 }
  ] : [];
  cityLabels.selectAll('text').data(labels.filter(d => d.name !== 'Location unavailable')).join('text')
    .attr('class', 'city-label').attr('x', d => projection(d.point)[0]+7)
    .attr('y', d => projection(d.point)[1]+d.offset).text(d => d.name);
}

export function resetMap() { d3.select('#route-map').call(zoom.transform, d3.zoomIdentity); }
