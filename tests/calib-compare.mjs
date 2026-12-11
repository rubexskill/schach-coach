// Vergleicht berechnete Genauigkeit mit den Werten, die chess.com selbst mitliefert
import fs from 'node:fs';
import { parseGame } from '../js/chesscom.js';
import { gameAccuracy, winPct } from '../js/analysis.js';
const data = JSON.parse(fs.readFileSync(process.argv[2]));
const mine = (u) => u.toLowerCase() === 'rmhz70';
// alte Formel: einfacher Durchschnitt mit Verlust 0 bei bestem Zug (nur zum Vergleich)
function oldAcc(evals, parsed) {
  const s = { w: [], b: [] };
  parsed.moves.forEach((m, i) => {
    const wb = winPct(evals[i].s), wa = winPct(evals[i + 1].s);
    const c = m.color; const bef = c === 'w' ? wb : 100 - wb, aft = c === 'w' ? wa : 100 - wa;
    const loss = m.uci === evals[i].b ? 0 : Math.max(0, bef - aft);
    s[c].push(Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669)));
  });
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return { w: avg(s.w), b: avg(s.b) };
}
const rows = [];
for (const g of data) {
  const parsed = parseGame(g.pgn);
  const nw = gameAccuracy(g.evals); const ow = oldAcc(g.evals, parsed);
  for (const c of ['w', 'b']) rows.push({ real: g.accuracies[c === 'w' ? 'white' : 'black'], neu: nw[c], alt: ow[c], me: mine(c === 'w' ? g.white : g.black), n: parsed.moves.length });
}
const stat = (key, rs) => { const e = rs.map((r) => r[key] - r.real); return { fehler: (e.reduce((a, b) => a + Math.abs(b), 0) / e.length).toFixed(1), bias: (e.reduce((a, b) => a + b, 0) / e.length).toFixed(1) }; };
console.log('Werte:', rows.length, '| Ø chess.com:', (rows.reduce((a, r) => a + r.real, 0) / rows.length).toFixed(1), '| Ø alt:', (rows.reduce((a, r) => a + r.alt, 0) / rows.length).toFixed(1), '| Ø neu:', (rows.reduce((a, r) => a + r.neu, 0) / rows.length).toFixed(1));
console.log('alt  (mittl. Abweichung / Verzerrung):', JSON.stringify(stat('alt', rows)));
console.log('neu  (Lichess-Methode):               ', JSON.stringify(stat('neu', rows)));
console.log('nur meine Seite, neu:', JSON.stringify(stat('neu', rows.filter((r) => r.me))), 'alt:', JSON.stringify(stat('alt', rows.filter((r) => r.me))));
const corr = (k) => { const xs = rows.map((r) => r.real), ys = rows.map((r) => r[k]); const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length; const c = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0); return (c / Math.sqrt(xs.reduce((a, x) => a + (x - mx) ** 2, 0) * ys.reduce((a, y) => a + (y - my) ** 2, 0))).toFixed(2); };
console.log('Korrelation mit chess.com: alt', corr('alt'), '| neu', corr('neu'));
rows.slice(0, 10).forEach((r) => console.log(`  chess.com ${r.real.toFixed(0).padStart(3)} | alt ${r.alt.toFixed(0).padStart(3)} | neu ${r.neu.toFixed(0).padStart(3)} ${r.me ? '(ich)' : ''}`));
