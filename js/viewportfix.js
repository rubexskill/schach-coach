// iOS-Fehler in Home-Bildschirm-Apps: Nach dem Öffnen der Tastatur (oder einer Auswahlliste) bleibt das Fenster
// um ~59 px zu kurz – unten erscheint ein schwarzer Streifen, die Tab-Leiste rutscht hoch und Tipps landen daneben.
// Das bleibt so, bis die App beendet wird. Abhilfe: Wird das Fenster kleiner als die größte bisher gesehene Höhe,
// das App-Gerüst kurz aus- und wieder einblenden. Dadurch rechnet WebKit die Fenstergröße neu.
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let maxH = 0;
let fixes = 0;

function measure() { maxH = Math.max(maxH, window.innerHeight); }

export function fixViewport(reason = '') {
  if (!standalone()) return false;
  const app = document.getElementById('app');
  if (!app) return false;
  const target = maxH; // nur echte, schon gesehene Höhe (outerHeight ist bei iOS unzuverlässig)
  if (window.innerHeight >= target - 4) return false;
  const view = document.getElementById('view');
  const ov = document.getElementById('overlay');
  const keep = [view, ov?.querySelector('.ov-body, .scroll, main') || ov].filter(Boolean).map((el) => [el, el.scrollTop]);
  const prev = app.style.display;
  app.style.display = 'none';
  void app.offsetHeight; // erzwingt Neuberechnung
  app.style.display = prev;
  void app.offsetHeight;
  keep.forEach(([el, top]) => { el.scrollTop = top; });
  fixes++;
  window.__viewportFix = { fixes, reason, inner: window.innerHeight, target };
  measure();
  return true;
}

const later = (reason, ms) => setTimeout(() => fixViewport(reason), ms);

export function installViewportFix() {
  measure();
  window.addEventListener('resize', () => { measure(); });
  // Tastatur/Auswahlliste geschlossen
  document.addEventListener('focusout', (e) => {
    if (!e.target.matches?.('input, select, textarea')) return;
    later('Tastatur', 150); later('Tastatur', 500);
  });
  document.addEventListener('change', (e) => { if (e.target.matches?.('select')) later('Auswahl', 300); });
  window.addEventListener('pageshow', () => later('Start', 50));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later('zurück', 120); });
  later('Start', 300); later('Start', 1200);
}
export const viewportInfo = () => ({ maxH, fixes, last: window.__viewportFix || null });
