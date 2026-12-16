// Shared context for the shell and every view: loaded data, the active year's
// stages, the colour scale, and the map interaction handler.
import { loadStages } from './data.js';
import { drawMap } from './map.js';
import { state } from './state.js';
import { hrefStage } from './router.js';

const d3 = window.d3;

export const ctx = {
  data: null,
  year: null,
  stages: [],
  cache: new Map(),
  request: 0,
  // The active view sets this; it is called whenever hover state changes.
  refresh: () => {},
  types: ['All', 'Flat', 'Hilly', 'Mountain', 'ITT', 'TTT', 'Unknown'],
  color: d3.scaleOrdinal().domain(['Flat', 'Hilly', 'Mountain', 'ITT', 'TTT', 'Unknown'])
    .range(['#519c8b', '#c18e50', '#946a97', '#558aad', '#aa6d4f', '#617887'])
};

export const esc = value => String(value ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function stageDescription(stage) {
  return `Stage ${stage.code} · ${stage.start} → ${stage.finish}\n${stage.distance === null ? 'Distance unavailable' : stage.distance.toFixed(1) + ' km (route-derived)'} · Type: ${stage.type}`
    + (stage.metadataConflict ? '\nConflicting location records in source data.' : '')
    + (stage.routeStatus !== 'ready' ? '\nRoute unavailable.' : '')
    + (stage.missingElevation ? `\n${stage.missingElevation} elevation samples missing; gaps are not interpolated.` : '');
}

// Load one edition and draw it on the persistent map. Returns the stages, or
// null if a newer request superseded this one (callers should then stop).
export async function ensureYear(year) {
  if (ctx.year === year && ctx.stages.length) return ctx.stages;
  const request = ++ctx.request;
  if (!ctx.cache.has(year)) {
    ctx.cache.set(year, loadStages(ctx.data, year).catch(error => { ctx.cache.delete(year); throw error; }));
  }
  const stages = await ctx.cache.get(year);
  if (request !== ctx.request) return null;
  ctx.year = year;
  ctx.stages = stages;
  state.year = year;
  drawMap(ctx.data.countries, stages, ctx.color, interact);
  return stages;
}

export function hideTooltip() {
  d3.select('#tooltip').property('hidden', true);
}

// Called by map routes and fingerprint cards. Hover links the views; a click
// opens the stage page.
export function interact(action, stage, event) {
  const tooltip = d3.select('#tooltip');
  if (action === 'hover') state.hoveredStageId = stage.id;
  if (action === 'leave') { state.hoveredStageId = null; tooltip.property('hidden', true); }
  if (action === 'select') {
    tooltip.property('hidden', true);
    location.hash = hrefStage(stage.year, stage.code);
    return;
  }
  // On a stage's own page the tooltip only repeats the page, so skip it there.
  if ((action === 'hover' || action === 'move') && stage.id !== state.selectedStageId) {
    tooltip.text(stageDescription(stage)).property('hidden', false);
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || bounds.x + bounds.width / 2;
    const y = event.clientY || bounds.y;
    const box = tooltip.node().getBoundingClientRect();
    tooltip.style('left', `${Math.max(8, Math.min(x + 15, window.innerWidth - box.width - 8))}px`)
      .style('top', `${Math.max(8, Math.min(y + 15, window.innerHeight - box.height - 8))}px`);
  }
  if (action !== 'move') ctx.refresh();
}
