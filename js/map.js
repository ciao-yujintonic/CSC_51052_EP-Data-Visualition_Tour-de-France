// Map facade. Views and the shell talk to this file only; it picks the engine:
//   Mapbox GL  when js/config.local.js exports a valid public token (pk.…)
//   Leaflet    otherwise, or if Mapbox fails to load (bad token, offline CDN)
// Both backends export the same interface: init, drawMap, updateMap, focusStage, resetMap.
import * as leaflet from './map-leaflet.js';

let backend = leaflet;

async function readToken() {
  try {
    const { MAPBOX_TOKEN } = await import('./config.local.js');
    return typeof MAPBOX_TOKEN === 'string' && MAPBOX_TOKEN.startsWith('pk.') && !MAPBOX_TOKEN.includes('PASTE') ? MAPBOX_TOKEN : '';
  } catch {
    return '';   // no config file: fine, use Leaflet
  }
}

// Returns the engine in use: 'mapbox' or 'leaflet'.
export async function initMap() {
  const token = await readToken();
  if (token && window.mapboxgl) {
    try {
      const mapbox = await import('./map-mapbox.js');
      try {
        await mapbox.init(token);
        backend = mapbox;
        return 'mapbox';
      } catch (error) {
        mapbox.dispose();
        console.warn(`Mapbox unavailable (${error.message}); falling back to Leaflet.`);
      }
    } catch (error) {
      console.warn(`Mapbox module failed (${error.message}); falling back to Leaflet.`);
    }
  } else if (!token) {
    console.info('No Mapbox token in js/config.local.js; using Leaflet.');
  }
  backend = leaflet;
  leaflet.init();
  return 'leaflet';
}

export const drawMap = (...args) => backend.drawMap(...args);
export const updateMap = (...args) => backend.updateMap(...args);
export const focusStage = (...args) => backend.focusStage(...args);
export const resetMap = (...args) => backend.resetMap(...args);
// Show (or with null, hide) a marker at [lon, lat], e.g. the elevation-profile cursor.
export const onRouteCursor = (...args) => backend.onRouteCursor(...args);
export const setProfileMarker = (...args) => backend.setProfileMarker(...args);
