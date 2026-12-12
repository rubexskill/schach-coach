// Mehr: Einstellungen, Daten, Info
import { h, clear, toast, fmtDay } from '../util.js';
import { db, getSettings, saveSettings, getMeta } from '../db.js';
import { loadOlder } from '../chesscom.js';
import { openLayoutTest } from './layouttest.js';
import { setSoundEnabled, playSound } from '../sound.js';
import { enqueue, pauseAnalysis, resumeAnalysis, progress } from '../queue.js';

export async function renderSettings(root) {
  const s = await getSettings();
  const games = await db.getAll('games'); const puzzles = await db.getAll('puzzles');
  const lastSync = await getMeta('lastSync', 0);
  const count = (st) => games.filter((g) => g.status === st).length;
  clear(root);
  root.append(h('div', { class: 'page-title' }, 'Mehr'));

  root.append(h('div', { class: 'card' }, h('h3', {}, 'Dein Konto'),
    h('label', { class: 'f', for: 'in-user' }, 'chess.com-Benutzername'),
    h('input', { type: 'text', id: 'in-user', value: s.user, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }),
    h('button', { class: 'btn primary block', id: 'btn-save-user', style: { marginTop: '10px' }, onclick: async () => {
      const v = document.getElementById('in-user').value.trim();
      if (!v) return;
      if (v.toLowerCase() !== s.user.toLowerCase()) {
        if (!confirm(`Auf „${v}“ wechseln? Die bisher gespeicherten Partien, Analysen und Rätsel von „${s.user}“ werden gelöscht.`)) return;
        await db.clearAll();
      }
      await saveSettings({ user: v });
      toast('Gespeichert. Lade Partien …');
      window.__syncAndAnalyze({ manual: true });
      renderSettings(root);
    } }, 'Speichern und laden')));

  root.append(h('label', { class: 'switch', id: 'sw-sound' },
    h('input', { type: 'checkbox', id: 'chk-sound', checked: s.sound !== false, onchange: async (e) => { setSoundEnabled(e.target.checked); await saveSettings({ sound: e.target.checked }); if (e.target.checked) playSound('good'); } }),
    h('span', { class: 'sw-ui' }), h('b', {}, 'Töne'), h('small', {}, 'Klänge bei Zügen und Rätseln')));
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Analyse'),
    h('label', { class: 'f', for: 'sel-depth' }, 'Genauigkeit der Analyse'),
    selectEl('sel-depth', [[10, 'Schnell (Tiefe 10) – schont den Akku'], [12, 'Normal (Tiefe 12) – empfohlen'], [15, 'Gründlich (Tiefe 15) – langsamer']], s.depth, async (v) => { await saveSettings({ depth: +v }); toast('Gilt für neue Analysen.'); }),
    h('label', { class: 'f', for: 'sel-letters' }, 'Figurenbuchstaben'),
    selectEl('sel-letters', [['de', 'Deutsch (S, L, T, D, K)'], ['en', 'Englisch (N, B, R, Q, K)']], s.german ? 'de' : 'en', async (v) => { await saveSettings({ german: v === 'de' }); toast('Gespeichert.'); }),
    (progress.running || progress.paused) && progress.queued > 0 ? h('button', { class: 'btn block', style: { marginTop: '12px' }, id: 'btn-stop', onclick: async () => { if (progress.paused) { await resumeAnalysis(); toast('Analyse läuft weiter.'); } else { await pauseAnalysis(); toast('Analyse pausiert.'); } renderSettings(root); } }, progress.paused ? 'Analyse fortsetzen' : 'Analyse pausieren') : null));

  root.append(h('div', { class: 'card' }, h('h3', {}, 'Partien'),
    h('p', { style: { margin: '0 0 10px', fontSize: '14px' } }, `${games.length} gespeichert · ${count('done')} analysiert · ${count('queued')} warten · ${count('skipped')} nicht analysiert · ${puzzles.length} Rätsel`),
    h('p', { class: 'muted', style: { margin: '0 0 10px', fontSize: '13px' } }, lastSync ? `Zuletzt geladen: ${fmtDay(lastSync / 1000)}, ${new Date(lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : 'Noch nicht geladen.'),
    h('div', { class: 'stack' },
      h('button', { class: 'btn block', id: 'btn-sync2', onclick: () => window.__syncAndAnalyze({ manual: true }) }, 'Jetzt neue Partien laden'),
      h('button', { class: 'btn block', id: 'btn-older', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { const r = await loadOlder(3); toast(r.added ? `${r.added} ältere Partien geladen (noch nicht analysiert).` : r.done ? 'Das waren alle Monate.' : 'Keine neuen Partien gefunden.'); } catch { toast('chess.com ist gerade nicht erreichbar.'); }
        renderSettings(root);
      } }, '3 weitere Monate laden'),
      count('skipped') + count('error') ? h('button', { class: 'btn block', id: 'btn-analyze-rest', onclick: async () => { const n = await enqueue(); toast(`${n} Partien werden analysiert.`); } }, 'Alle nicht analysierten Partien analysieren') : null)));

  root.append(h('div', { class: 'card' }, h('h3', {}, 'Daten'),
    h('p', { class: 'muted', style: { margin: '0 0 10px', fontSize: '14px' } }, 'Alles liegt nur auf diesem Gerät (im Speicher der App). Nichts wird an einen Server geschickt – außer dass die App deine öffentlichen Partien bei chess.com abfragt.'),
    h('button', { class: 'btn danger block', id: 'btn-wipe', onclick: async () => { if (confirm('Wirklich alle gespeicherten Partien, Analysen und Rätsel löschen?')) { await db.clearAll(); toast('Alles gelöscht.'); window.__syncAndAnalyze(); renderSettings(root); } } }, 'Alle Daten löschen')));

  const probe = h('div', { style: { position: 'fixed', left: 0, top: 0, visibility: 'hidden', paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' } });
  document.body.append(probe);
  const cs = getComputedStyle(probe);
  const info = `Anzeige: ${innerWidth}×${innerHeight} (Bildschirm ${screen.width}×${screen.height}), Safe-Area oben ${cs.paddingTop}, unten ${cs.paddingBottom}, ${navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'Home-Bildschirm-App' : 'im Browser'}`;
  probe.remove();
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Über die App'),
    h('p', { class: 'muted', id: 'display-info', style: { margin: '0 0 8px', fontSize: '12px', userSelect: 'text', webkitUserSelect: 'text' } }, info),
    h('button', { class: 'btn block', id: 'btn-layout-test', style: { marginBottom: '10px' }, onclick: openLayoutTest }, 'Layout-Testseite (Fehlersuche)'),
    h('p', { style: { margin: 0, fontSize: '14px' } }, 'Schach-Coach, Version 1. Analyse mit Stockfish 19 (WebAssembly, GPL-3.0), Regeln mit chess.js (BSD), Figuren von Colin M. Burnett (GPL-2.0+). Details in der README.')));
}

function selectEl(id, opts, value, onChange) {
  const el = h('select', { id }, ...opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
