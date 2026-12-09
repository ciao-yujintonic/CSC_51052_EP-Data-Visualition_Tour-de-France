// Rider drawer. Non-modal: the map and the page behind it stay usable.
// Opened by clicking a rider name (stage winner, jersey holder, GC table), which
// sets ?rider=<id>; those links do not exist yet. Planned content (Rider work package):
//   - details: photo, nationality, team (rider_profiles.json; age/height/weight are empty)
//   - GC history by year (TDF_Riders_History.csv, rider_tdf_history.csv)
//   - jerseys and stage wins (TDF_Stages_History.csv; needs the canonical rider id)
import { state } from './state.js';
import { setQuery } from './router.js';
import { esc } from './shell.js';

const drawer = () => document.getElementById('drawer');
let returnFocus = null;

const prettify = id => id.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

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
  el.innerHTML = `
    <div class="drawer-head"><h2>${esc(prettify(riderId))}</h2><button class="drawer-close" type="button" aria-label="Close rider panel">✕</button></div>
    <div class="drawer-body"></div>`;
  el.hidden = false;
  el.querySelector('.drawer-close').focus();
}
