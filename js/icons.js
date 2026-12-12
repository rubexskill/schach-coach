// Eigene kleine Symbole (SVG-Pfade, 24x24)
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON = {
  games: svg('<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z" opacity=".95"/>'),
  puzzle: svg('<path d="M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zM9 20h6v1.5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5z"/>'),
  book: svg('<path d="M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1zm1 2v12.2A3 3 0 0 1 7 17h10V5zM7 19h10v-0.9H7z"/>'),
  chart: svg('<path d="M4 20V10h4v10zM10 20V4h4v16zM16 20v-7h4v7z"/>'),
  more: svg('<path d="M19.4 13a7.7 7.7 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.4h-4L10.6 6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.7 7.7 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/>'),
  trophy: svg('<path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v2H8v-2h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3zM6 7v1a2 2 0 0 0 1.2 1.8A8 8 0 0 1 7 8V7zm12 0h-1v1a8 8 0 0 1-.2 1.8A2 2 0 0 0 18 8z"/>'),
  back: svg('<path d="M15.5 4.5 8 12l7.5 7.5 1.5-1.5L11 12l6-6z"/>'),
  first: svg('<path d="M6 5h2v14H6zM19 5.5v13L9.5 12z"/>'),
  prev: svg('<path d="M17 5.5v13L7.5 12z"/>'),
  next: svg('<path d="M7 5.5v13L16.5 12z"/>'),
  last: svg('<path d="M16 5h2v14h-2zM5 5.5v13L14.5 12z"/>'),
  flip: svg('<path d="M7 4 3 8l4 4V9h9V7H7zM17 20l4-4-4-4v3H8v2h9z"/>'),
  copy: svg('<path d="M8 3h11a2 2 0 0 1 2 2v12h-2V5H8zM5 7h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z"/>'),
  refresh: svg('<path d="M17.7 6.3A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.3L13 11h8V3z"/>'),
  play: svg('<path d="M8 5v14l11-7z"/>'),
  bulb: svg('<path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2zM9 19h6v2H9z"/>'),
  x: svg('<path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/>'),
};
