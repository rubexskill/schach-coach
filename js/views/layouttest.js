// Layout-Testseite: farbige Ränder am echten Bildschirmrand + gemessene Werte (für Screenshots bei Layout-Problemen)
import { h } from '../util.js';
import { viewportInfo, fixViewport } from '../viewportfix.js';
import { longTasks, onLongTask, clearLongTasks, perfSource } from '../perf.js';

export function openLayoutTest() {
  const probe = (css) => { const e = h('div', { style: { position: 'fixed', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none', ...css } }); document.body.append(e); const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const v = { w: r.width, h: r.height, pt: cs.paddingTop, pb: cs.paddingBottom }; e.remove(); return v; };
  const px = (v) => Math.round(v * 10) / 10;
  const env = (side) => probe({ [`padding${side}`]: `env(safe-area-inset-${side.toLowerCase()}, 0px)` })[side === 'Top' ? 'pt' : 'pb'];
  const heightOf = (unit) => { try { return px(probe({ height: `100${unit}` }).h) + ' px'; } catch { return '?'; } };
  const rows = () => {
    const vv = window.visualViewport;
    return [
      ['innerWidth × innerHeight', `${innerWidth} × ${innerHeight}`],
      ['outerHeight', outerHeight],
      ['screen (Breite × Höhe)', `${screen.width} × ${screen.height}`],
      ['visualViewport', vv ? `${px(vv.width)} × ${px(vv.height)} (oben ${px(vv.offsetTop)})` : 'nicht vorhanden'],
      ['documentElement.clientHeight', document.documentElement.clientHeight],
      ['100vh / 100dvh', `${heightOf('vh')} / ${heightOf('dvh')}`],
      ['100svh / 100lvh', `${heightOf('svh')} / ${heightOf('lvh')}`],
      ['Safe-Area oben / unten', `${env('Top')} / ${env('Bottom')}`],
      ['Viewport-Meta', document.querySelector('meta[name=viewport]')?.content || 'fehlt'],
      ['iOS-Version (aus User-Agent)', (navigator.userAgent.match(/OS (\d+[_\d]*) like Mac/) || [, 'unbekannt'])[1].replace(/_/g, '.')],
      ['Statusleisten-Meta', document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.content || 'fehlt'],
      ['Fenster-Versatz (screenY)', `${window.screenY} / ${window.screenTop ?? '?'}`],
      ['Gerüst', 'fest an Fenster (position: fixed), Höhe = Fenster'],
      ['#app Höhe / Leiste endet bei', (() => { const a = document.querySelector('#app').getBoundingClientRect(); const t = document.querySelector('#tabs').getBoundingClientRect(); return `${px(a.height)} / ${px(t.bottom)}`; })()],
      ['Fenster-Reparatur (iOS-Tastaturfehler)', (() => { const v = viewportInfo(); return `größte Höhe ${v.maxH}, ${v.fixes}× repariert`; })()],
      ['Test volle Höhe', document.documentElement.classList.contains('full-test') ? 'AN' : 'aus'],
      ['Modus', navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'Home-Bildschirm-App (Standalone)' : 'Browser'],
      ['Fixed-Box unten (rot)', (() => { const b = box.querySelector('.lt-bottom').getBoundingClientRect(); return `endet bei ${px(b.bottom)} (Fenster ${innerHeight})`; })()],
    ];
  };
  const table = h('div', { class: 'lt-table' });
  const lt = h('div', { class: 'lt-table', id: 'lt-long' });
  const fillLong = () => {
    const list = longTasks().slice().reverse();
    lt.replaceChildren(h('div', { class: 'lt-row' }, h('span', {}, 'Messung: ' + perfSource()), h('b', {}, `${list.length} von max. 20`)),
      ...(list.length ? list.map((t) => h('div', { class: 'lt-task' },
        h('b', {}, `${t.dur} ms · ${new Date(t.at).toLocaleTimeString('de-DE')}`),
        h('div', {}, 'Ursache: ' + (t.cause.length ? t.cause.join('; ') : 'unbekannt (kein markierter Abschnitt)')),
        h('div', {}, 'Ort: ' + Object.entries(t.where).map(([k, v]) => `${k} ${v}`).join(' · ')),
        t.ev ? h('div', {}, 'Auslöser: ' + t.ev) : null)) : [h('div', { class: 'lt-row' }, h('span', {}, 'Noch keine Aufgabe über 50 ms.'))]));
  };
  const offLong = onLongTask(fillLong);
  const box = h('div', { class: 'lt-root', id: 'layout-test' },
    h('i', { class: 'lt lt-top' }), h('i', { class: 'lt lt-bottom' }), h('i', { class: 'lt lt-left' }), h('i', { class: 'lt lt-right' }),
    h('div', { class: 'lt-card' },
      h('h3', {}, 'Layout-Testseite'),
      h('p', {}, 'Rot = unterer Rand, blau = oberer Rand, grün = links, gelb = rechts. Mach einen Screenshot und schick ihn mir. Sieht man unten einen dunklen Streifen unter dem roten Balken, liegt es an iOS und nicht an der Tab-Leiste.'),
      table,
      h('h3', { style: { marginTop: '14px' } }, 'Lange Aufgaben (> 50 ms)'),
      h('p', { class: 'muted small' }, 'Übe kurz im Training oder klick eine Partie durch, dann öffne diese Seite und zeig mir einen Screenshot.'),
      lt,
      h('button', { class: 'btn block', id: 'lt-clear', onclick: () => clearLongTasks() }, 'Liste leeren'),
      h('button', { class: 'btn block', id: 'lt-full', onclick: () => {
        // Test: Gerüst nicht fest ans (zu kurze) Fenster hängen, sondern an 100lvh, ohne Abschneiden durch html/body
        const on = !document.documentElement.classList.contains('full-test');
        document.documentElement.classList.toggle('full-test', on);
        try { localStorage.setItem('fullTest', on ? '1' : ''); } catch {}
        setTimeout(fill, 200);
      } }, 'Test: volle Höhe an/aus'),
      h('button', { class: 'btn block', id: 'lt-fix', onclick: () => { fixViewport('Knopf'); setTimeout(fill, 200); } }, 'Fenster jetzt reparieren'),
      h('button', { class: 'btn primary block', id: 'lt-close', onclick: () => box.remove() }, 'Schließen')));
  document.body.append(box);
  const fill = () => { table.replaceChildren(...rows().map(([k, v]) => h('div', { class: 'lt-row' }, h('span', {}, k), h('b', {}, String(v))))); };
  fill(); fillLong();
  addEventListener('resize', fill);
  const obs = new MutationObserver(() => { if (!box.isConnected) { offLong(); removeEventListener('resize', fill); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
}
