// Layout-Testseite: farbige Ränder am echten Bildschirmrand + gemessene Werte (für Screenshots bei Layout-Problemen)
import { h } from '../util.js';

export function openLayoutTest() {
  const probe = (css) => { const e = h('div', { style: { position: 'fixed', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none', ...css } }); document.body.append(e); const r = e.getBoundingClientRect(); const v = { w: r.width, h: r.height, cs: getComputedStyle(e) }; e.remove(); return v; };
  const px = (v) => Math.round(v * 10) / 10;
  const env = (side) => probe({ [`padding${side}`]: `env(safe-area-inset-${side.toLowerCase()}, 0px)` }).cs[`padding${side}`];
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
      ['Statusleisten-Meta', document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.content || 'fehlt'],
      ['Fenster-Versatz (screenY)', `${window.screenY} / ${window.screenTop ?? '?'}`],
      ['Modus', navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'Home-Bildschirm-App (Standalone)' : 'Browser'],
      ['Fixed-Box unten (rot)', (() => { const b = box.querySelector('.lt-bottom').getBoundingClientRect(); return `endet bei ${px(b.bottom)} (Fenster ${innerHeight})`; })()],
    ];
  };
  const table = h('div', { class: 'lt-table' });
  const box = h('div', { class: 'lt-root', id: 'layout-test' },
    h('i', { class: 'lt lt-top' }), h('i', { class: 'lt lt-bottom' }), h('i', { class: 'lt lt-left' }), h('i', { class: 'lt lt-right' }),
    h('div', { class: 'lt-card' },
      h('h3', {}, 'Layout-Testseite'),
      h('p', {}, 'Rot = unterer Rand, blau = oberer Rand, grün = links, gelb = rechts. Mach einen Screenshot und schick ihn mir. Sieht man unten einen dunklen Streifen unter dem roten Balken, liegt es an iOS und nicht an der Tab-Leiste.'),
      table,
      h('button', { class: 'btn primary block', id: 'lt-close', onclick: () => box.remove() }, 'Schließen')));
  document.body.append(box);
  const fill = () => { table.replaceChildren(...rows().map(([k, v]) => h('div', { class: 'lt-row' }, h('span', {}, k), h('b', {}, String(v))))); };
  fill();
  addEventListener('resize', fill);
  const obs = new MutationObserver(() => { if (!box.isConnected) { removeEventListener('resize', fill); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
}
