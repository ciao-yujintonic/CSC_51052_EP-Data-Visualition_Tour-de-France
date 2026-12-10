// Rider drawer. Non-modal: the map and the page behind it stay usable.
// Opened by clicking a rider name (stage winner, jersey holder), which sets
// ?rider=<id>. Shows nationality and team; still to do (no photos in the repo,
// age/height/weight are empty):
//   - GC history by year (TDF_Riders_History.csv, rider_tdf_history.csv)
//   - jerseys and stage wins (TDF_Stages_History.csv; needs the canonical rider id)
import { state } from './state.js';
import { setQuery } from './router.js';
import { ctx, esc } from './shell.js';
import { hrefTeam } from './router.js';

const drawer = () => document.getElementById('drawer');
let returnFocus = null;

const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const country = code => /^[A-Z]{2}$/.test(code) ? countries.of(code) : code;

export function initDrawer() {
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !drawer().hidden) setQuery({ rider: null });
  });
  drawer().addEventListener('click', event => {
    if (event.target.closest('.drawer-close')) setQuery({ rider: null });
  });
}

// Called on every route change with the ?rider= value (or undefined).
export function syncDrawer(riderId) {
  const el = drawer();
  if (!riderId) {
    if (!el.hidden) {
      el.hidden = true;
      state.selectedRiderId = null;
      returnFocus?.focus?.();
      returnFocus = null;
    }
    return;
  }
  if (el.hidden) returnFocus = document.activeElement;
  state.selectedRiderId = riderId;
  const rider = ctx.data.index.rider(riderId, ctx.year);
  el.innerHTML = `
    <div class="drawer-head"><h2>${esc(rider?.name ?? 'Unknown rider')}</h2><button class="drawer-close" type="button" aria-label="Close rider panel">✕</button></div>
    <div class="drawer-body">${rider ? `<dl class="details">
      <div><dt>Nationality</dt><dd>${esc(country(rider.nationality))}</dd></div>
      <div><dt>Team in ${rider.year}</dt><dd><a href="${hrefTeam(rider.teamId)}">${esc(rider.teamName)}</a></dd></div>
    </dl>` : ''}</div>`;
  el.hidden = false;
  el.querySelector('.drawer-close').focus();
}
