import { buildIndex, stageResult, allResults } from './riders.js';

const d3 = window.d3;

export function numberOrNull(value) {
  return value == null || String(value).trim() === '' || !Number.isFinite(+value) ? null : +value;
}

// Stage types are loaded from the processed classification file. Keep unknown values explicit.
export function normalizeType(value) {
  const types = { flat: 'Flat', hilly: 'Hilly', mountain: 'Mountain', mountainous: 'Mountain', itt: 'ITT', 'individual time trial': 'ITT', 'mountain time trial': 'ITT', ttt: 'TTT', 'team time trial': 'TTT' };
  return types[String(value || '').trim().toLowerCase()] || 'Unknown';
}

export async function loadData() {
  const errors = [];
  const [metadata, files, countries, startlists, history, collected, typeRows, gcGaps] = await Promise.all([
    d3.csv('data/raw/TDF_Stages_History.csv').catch(() => { errors.push('Stage metadata could not be loaded.'); return []; }),
    d3.json('js/route-files.json'),
    d3.json('data/geography/countries.geojson').catch(() => { errors.push('Country map could not be loaded.'); return { features: [] }; }),
    d3.csv('data/riders/pcs_startlists.csv').catch(() => { errors.push('Rider list could not be loaded.'); return []; }),
    d3.csv('data/riders/rider_tdf_history.csv').catch(() => { errors.push('Rider history could not be loaded.'); return []; }),
    d3.json('data/processed/stage_results.json').catch(() => { errors.push('Stage results could not be loaded.'); return { stages: [] }; }),
    d3.csv('data/processed/stage_types.csv').catch(() => []),
    d3.json('data/processed/gc_gaps.json').catch(() => { errors.push('Final time gaps could not be loaded.'); return {}; })
  ]);
  const stageTypes = new Map(typeRows.map(d => [`${d.Year}-${d.Stage}`, normalizeType(d.StageType)]));
  for (const stage of collected.stages || []) {
    if (stage.stage_type) stageTypes.set(`${stage.year}-${stage.stage}`, normalizeType(stage.stage_type));
  }
  const index = buildIndex(startlists);
  // GC history per rider id, oldest first. rank and gap (seconds behind
  // the winner) are null when there is no final GC row.
  const gc = d3.group(history.map(d => ({ id: d.rider_url.split('/').pop(), year: +d.year, rank: numberOrNull(d.gc_rank), gap: numberOrNull(d.gc_gap_seconds) }))
    .sort((a, b) => a.year - b.year), d => d.id);
  // Top 10 per stage (scripts/build_results.py), keyed "year-stage". Team time trials have no riders.
  const top10 = new Map(collected.stages.map(s => [`${s.year}-${s.stage}`, {
    year: s.year, code: String(s.stage), url: s.url,
    rows: s.results.filter(r => r.name).map(r => ({ ...r, id: index.riderId(r.name, s.year) }))
  }]));
  return { metadata, files, countries, index, gc, gcGaps, top10, stageTypes, results: allResults(metadata, index, stageTypes), errors, years: Object.keys(files).map(Number).sort(d3.ascending) };
}

export async function loadStages(data, year) {
  const groups = d3.group(data.metadata.filter(d => +d.Year === year), d => d.Stages);
  const files = data.files[year] || {};
  const codes = [...new Set([...groups.keys(), ...Object.keys(files)])].sort((a,b) => a.localeCompare(b, undefined, { numeric: true }));
  return Promise.all(codes.map(async code => {
    // 2022 stage 1 has four rows: two are labelled "Transfert", and the second real one
    // repeats stage 2's jerseys. Drop the former and read results from the first.
    const rows = (groups.get(code) || []).filter(d => d.Start !== 'Transfert');
    const starts = [...new Set(rows.map(d => d.Start).filter(Boolean))];
    const finishes = [...new Set(rows.map(d => d.End).filter(Boolean))];
    const stage = { id: `tdf-${year}-${code}`, code, year, type: data.stageTypes.get(`${year}-${code}`) || 'Unknown',
      start: starts.length === 1 ? starts[0] : 'Location unavailable',
      finish: finishes.length === 1 ? finishes[0] : 'Location unavailable',
      metadataConflict: starts.length > 1 || finishes.length > 1,
      result: rows.length ? stageResult(rows[0], year, data.index) : null,
      route: null, profile: [], distance: null, missingElevation: 0, routeStatus: 'missing' };
    if (!files[code]) return stage;
    try {
      let segments;
      if (/\.(geojson|json)$/i.test(files[code])) {
        const source = await d3.json(files[code]);
        const features = source.type === 'FeatureCollection' ? source.features : [source];
        segments = features.flatMap(f => {
          const geometry = f.geometry || f;
          return geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
        });
        const types = [...new Set(features.map(f => normalizeType(f.properties?.stage_type)).filter(t => t !== 'Unknown'))];
        if (types.length === 1) stage.type = types[0];
      } else {
        const xml = new DOMParser().parseFromString(await d3.text(files[code]), 'application/xml');
        if (xml.querySelector('parsererror')) throw new Error('Invalid GPX XML');
        segments = [...xml.getElementsByTagNameNS('*', 'trkseg')].map(segment =>
          [...segment.getElementsByTagNameNS('*', 'trkpt')].map(point => [
            numberOrNull(point.getAttribute('lon')), numberOrNull(point.getAttribute('lat')),
            numberOrNull(point.getElementsByTagNameNS('*', 'ele')[0]?.textContent)
          ])
        );
      }
      segments = segments.filter(segment => segment.length >= 2);
      if (!segments.length) throw new Error('No track segments');
      let distance = 0;
      segments.forEach((segment, segmentIndex) => {
        // Never join separate track segments with an invented cycling segment.
        if (segmentIndex) stage.profile.push({ distance, elevation: null, coord: null });
        segment.forEach((point, i) => {
          if (point[0] === null || point[1] === null || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) throw new Error('Invalid route coordinate');
          if (i) distance += d3.geoDistance(segment[i-1], point) * 6371.0088;
          const elevation = numberOrNull(point[2]);
          if (elevation === null) stage.missingElevation++;
          stage.profile.push({ distance, elevation, coord: [point[0], point[1]] });
        });
      });
      stage.route = { type: 'Feature', properties: { stageId: stage.id }, geometry: { type: 'MultiLineString', coordinates: segments.map(segment => segment.map(point => point.slice(0, 2))) } };
      stage.distance = distance;
      stage.first = segments[0][0].slice(0, 2);
      stage.last = segments.at(-1).at(-1).slice(0, 2);
      stage.routeStatus = 'ready';
    } catch (error) {
      stage.route = null;
      stage.profile = [];
      stage.routeStatus = 'error';
      console.warn(stage.id, error);
    }
    return stage;
  }));
}
