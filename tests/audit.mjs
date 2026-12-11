// Layout- und Touch-Audit: Tab-Leiste unten, nichts verdeckt, Tippflächen groß genug, kein Seitwärts-Überlauf.
import { launch, BASE, shot } from './e2e-lib.mjs';
import { devices } from './pw.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const SAFE_B = 34, SAFE_T = 47; // iPhone mit Home-Leiste und Notch/Dynamic Island

async function setup(viewport) {
  const L = await launch();
  if (viewport) await L.page.setViewportSize(viewport);
  await L.page.goto(BASE);
  // Safe-Areas wie auf dem iPhone simulieren (Chromium kennt env() hier nicht)
  await L.page.addStyleTag({ content: `:root{--safe-b:${SAFE_B}px !important;--safe-t:${SAFE_T}px !important}` });
  await L.page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 11, null, { timeout: 240000 });
  return L;
}

const interactive = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const out = [];
  document.querySelectorAll('button, a[href], select, input:not([type=checkbox]), label.switch, [role=button]').forEach((e) => {
    if (!vis(e)) return;
    // Elemente in versteckten/verdeckten Containern ignorieren
    const r = e.getBoundingClientRect();
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2; const topEl = document.elementFromPoint(cx, cy);
    const covered = cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight && !(topEl && (topEl === e || e.contains(topEl) || topEl.contains(e)));
    out.push({ covered, name: (e.getAttribute('aria-label') || e.textContent || e.id || e.className).trim().slice(0, 28), cls: e.className, w: Math.round(r.width), h: Math.round(r.height) });
  });
  return out;
});

for (const vp of [null, { width: 320, height: 568 }]) {
  const label = vp ? 'iPhone SE (320 breit)' : 'iPhone 13 (390 breit)';
  console.log(`\n=== ${label} ===`);
  const { browser, page, logs } = await setup(vp);
  // Trophäen aus echten Partien erzeugen (brillant + großartig), damit die Trophäen-Seite gefüllt ist
  await page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction('games', 'readwrite'); const st = t.objectStore('games'); const q = st.getAll(); q.onsuccess = () => { q.result.filter((g) => g.status === 'done').slice(0, 6).forEach((g, i) => { g.trophies = [{ ply: 10 + (i % 3) * 2 + (g.color === 'w' ? 1 : 2), type: i % 2 ? 'great' : 'brilliant' }, { ply: 20 + (g.color === 'w' ? 1 : 2), type: 'brilliant' }]; st.put(g); }); }; t.oncomplete = res; t.onerror = rej; }; }));
  const W = (await page.viewportSize()).width, H = (await page.viewportSize()).height;
  const screens = [
    ['Partien', async () => page.locator('#tabs button[data-tab=games]').click()],
    ['Rätsel', async () => page.locator('#tabs button[data-tab=puzzles]').click()],
    ['Trophäen', async () => page.locator('#tabs button[data-tab=trophies]').click()],
    ['Fortschritt', async () => page.locator('#tabs button[data-tab=progress]').click()],
    ['Mehr', async () => page.locator('#tabs button[data-tab=more]').click()],
  ];
  for (const [name, go] of screens) {
    await go(); await page.waitForTimeout(500);
    if (name === 'Trophäen') { const nT = await page.locator('.trophy').count(); ok(nT >= 4, `Trophäen: ${nT} Karten zum Prüfen vorhanden`); await shot(page, vp ? 'audit-se-trophaeen' : 'audit-13-trophaeen'); }
    const g = await page.evaluate(() => {
      const t = document.querySelector('#tabs').getBoundingClientRect(); const v = document.querySelector('#view');
      const vr = v.getBoundingClientRect();
      return { tabBottom: t.bottom, tabH: t.height, viewBottom: vr.bottom, tabTop: t.top, overflowX: document.documentElement.scrollWidth > innerWidth || v.scrollWidth > v.clientWidth + 1, innerH: innerHeight,
        tabPos: getComputedStyle(document.querySelector('#tabs')).position,
        labels: [...document.querySelectorAll('#tabs button')].map((b) => { const sp = b.querySelector('span:not(.dot)'); const r = sp.getBoundingClientRect(); const bb = b.getBoundingClientRect(); return { t: sp.textContent, h: r.height, visible: getComputedStyle(sp).visibility !== 'hidden' && getComputedStyle(sp).display !== 'none' && sp.scrollWidth <= sp.clientWidth + 1, inside: r.top >= bb.top - 0.5 && r.bottom <= bb.bottom + 0.5 }; }),
        bodyOx: getComputedStyle(document.body).overflowX, viewOx: getComputedStyle(v).overflowX,
        noPageScroll: document.scrollingElement.scrollWidth <= innerWidth && document.scrollingElement.scrollLeft === 0,
        wide: [...v.querySelectorAll('*')].filter((e) => { if (e.closest('.chips, .movelist, .line-moves')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((e) => (e.className && e.className.baseVal === undefined ? e.className : e.tagName).toString().slice(0, 24)).slice(0, 5) };
    });
    ok(Math.abs(g.tabBottom - H) < 0.5, `${name}: Tab-Leiste endet exakt am unteren Bildschirmrand (${g.tabBottom} von ${H})`);
    ok(Math.abs(g.tabH - (49 + SAFE_B + 1)) < 1.5, `${name}: Leistenhöhe = 49 + Safe-Area ${SAFE_B} (+1 Linie) = ${g.tabH}`);
    ok(g.tabPos === 'fixed' || g.tabPos === 'absolute', `${name}: Tab-Leiste am unteren Rand verankert (${g.tabPos})`);
    ok(g.labels.every((l) => l.h > 8 && l.visible && l.inside), `${name}: alle 5 Beschriftungen der Tab-Leiste sichtbar (${g.labels.map((l) => l.t).join(', ')})`);
    ok(g.noPageScroll && g.bodyOx === 'hidden' && g.viewOx === 'hidden', `${name}: Seite nicht seitlich/als Ganzes verschiebbar (overflow-x hidden)`);
    ok(g.wide.length === 0, `${name}: kein Element ragt über den Bildschirmrand` + (g.wide.length ? ': ' + g.wide.join(', ') : ''));
    ok(!g.overflowX, `${name}: kein seitliches Überlaufen`);
    // Ende der Seite: letztes Element nicht von der Leiste verdeckt
    const last = await page.evaluate(async () => {
      const v = document.querySelector('#view'); v.scrollTop = v.scrollHeight; await new Promise((r) => setTimeout(r, 100));
      const kids = [...v.querySelectorAll('.tabview > *')].filter((e) => e.getBoundingClientRect().height > 0); const el = kids[kids.length - 1];
      return { bottom: el.getBoundingClientRect().bottom, tabTop: document.querySelector('#tabs').getBoundingClientRect().top };
    });
    ok(last.bottom <= last.tabTop + 0.5, `${name}: letztes Element am Seitenende vollständig sichtbar`);
    const items = await interactive(page);
    const small = items.filter((i) => i.h < 44 || i.w < 44).filter((i) => !(i.cls.includes('hbar')));
    const cov = items.filter((i) => i.covered);
    ok(cov.length === 0, `${name}: kein Element wird von einem anderen überdeckt` + (cov.length ? ': ' + cov.map((c) => c.name).join(', ') : ''));
    ok(small.length === 0, `${name}: alle ${items.length} Tippflächen ≥ 44×44 px` + (small.length ? ' – zu klein: ' + small.map((s) => `${s.name} ${s.w}×${s.h}`).join(', ') : ''));
  }
  await shot(page, vp ? 'audit-se-mehr' : 'audit-13-mehr');

  // Partie-Ansicht und Rätsel (Vollbild über der Leiste)
  await page.locator('#tabs button[data-tab=games]').click(); await page.waitForTimeout(300);
  await page.locator('.game').nth(1).click(); await page.waitForSelector('#overlay .movelist');
  const gi = await interactive(page);
  const gsmall = gi.filter((i) => i.h < 44 || i.w < 44);
  ok(gsmall.length === 0, `Partie-Ansicht: alle ${gi.length} Tippflächen ≥ 44×44 px` + (gsmall.length ? ' – zu klein: ' + [...new Set(gsmall.map((s) => `${s.name} ${s.w}×${s.h}`))].slice(0, 8).join(', ') : ''));
  const ov = await page.evaluate(() => { const p = document.querySelector('#overlay .page'); p.scrollTop = p.scrollHeight; const last = p.lastElementChild.getBoundingClientRect(); const pr = p.getBoundingClientRect(); return { lastBottom: last.bottom, pageBottom: pr.bottom, innerH: innerHeight, ox: p.scrollWidth > p.clientWidth + 1 }; });
  ok(ov.lastBottom <= ov.pageBottom - 20, 'Partie-Ansicht: unten genug Abstand zur Home-Leiste');
  ok(!ov.ox, 'Partie-Ansicht: kein seitliches Überlaufen');
  await page.locator('#btn-back').click();
  await page.locator('#tabs button[data-tab=puzzles]').click(); await page.locator('#btn-practice').click(); await page.waitForSelector('.board[data-puzzle]');
  const pi = await interactive(page); const psmall = pi.filter((i) => i.h < 44 || i.w < 44);
  ok(psmall.length === 0, `Rätsel: alle ${pi.length} Tippflächen ≥ 44×44 px` + (psmall.length ? ' – zu klein: ' + psmall.map((s) => `${s.name} ${s.w}×${s.h}`).join(', ') : ''));
  const bd = await page.evaluate(() => { const p = document.querySelector('#overlay .page'); const b = document.querySelector('.board').getBoundingClientRect(); return { bw: b.width, bh: b.height, vw: innerWidth, ox: p.scrollWidth > p.clientWidth + 1 }; });
  ok(bd.bw <= bd.vw && Math.abs(bd.bw - bd.bh) < 1 && !bd.ox, `Rätsel: Brett quadratisch (${Math.round(bd.bw)} px) und passt in die Breite`);
  ok(logs.filter((l) => !l.includes('Service Worker')).length === 0, 'keine Konsolenfehler');
  await browser.close();
}
console.log(fails ? `\n${fails} FEHLER` : '\nAUDIT BESTANDEN');
process.exit(fails ? 1 : 0);
