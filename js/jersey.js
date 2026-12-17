// Small shirt icon for the four leader jerseys: yellow, green, polka, white.
const SHIRT = 'M8 2.5 3.2 5 1.2 11l4 1.4.8-1.6V21.5h12V10.8l.8 1.6 4-1.4-2-6L16 2.5c-1 2.4-7 2.4-8 0Z';
const DOTS = [[9, 9], [15, 9], [12, 12.6], [9, 16.2], [15, 16.2], [12, 19.4], [4.4, 8.6], [19.6, 8.6]];

export const JERSEYS = [['yellow', 'Yellow'], ['green', 'Green'], ['polka', 'Polka-dot'], ['white', 'White']];

export const jerseyIcon = key => `<svg class="jersey ${key}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SHIRT}"/>${
  key === 'polka' ? DOTS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5"/>`).join('') : ''}</svg>`;
