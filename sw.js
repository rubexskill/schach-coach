// Service Worker: legt die App offline ab (die chess.com-Abfragen laufen nie über den Cache).
const VERSION = 'v16-ruckeln';
const CACHE = 'schach-coach-' + VERSION;
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/util.js', 'js/db.js', 'js/chesscom.js', 'js/analysis.js', 'js/engine.js', 'js/queue.js', 'js/board.js', 'js/share.js', 'js/icons.js', 'js/sound.js', 'js/perf.js', 'js/ui.js', 'js/explain.js', 'js/daily.js', 'js/viewportfix.js',
  'js/views/games.js', 'js/views/game.js', 'js/views/puzzles.js', 'js/views/progress.js', 'js/views/trophies.js', 'js/views/settings.js', 'js/views/layouttest.js', 'js/views/openings.js', 'js/openings/book.js', 'js/openings/tree.js', 'js/openings/recommend.js', 'js/openings/repertoire.js', 'js/openings/records.js',
  'vendor/chess.js', 'vendor/stockfish-19-lite-single.js', 'vendor/stockfish-19-lite-single.wasm',
  ...['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'].map((p) => `vendor/pieces/${p}.svg`),
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('schach-coach-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Cache zuerst (konsistente Version + offline). Neue Version = VERSION oben erhöhen.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) c.put(e.request, r.clone());
    return r;
  }));
});
