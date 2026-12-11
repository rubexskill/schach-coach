// Schnelle Tests der Analyse-Logik (ohne Engine, mit erfundenen Bewertungen)
import { parseGame } from '../js/chesscom.js';
import { summarize, winPct, material, swapTurn, findTrophies, findSacrifice } from '../js/analysis.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const ev = (s, b, pv = []) => ({ s, m: null, b, pv: pv.length ? pv : b ? [b] : [] });

console.log('Gewinnchance');
ok(Math.abs(winPct(0) - 50) < 1e-9, '0 cp = 50 %');
ok(winPct(100) > 58 && winPct(100) < 60, '+1 Bauer ≈ 59 %');
ok(winPct(10000) > 99.9 && winPct(-10000) < 0.1, 'Matt ≈ 100 % / 0 %');

console.log('Material / Anzug');
ok(JSON.stringify(material('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')) === '{"w":39,"b":39}', 'Grundstellung 39:39');
ok(swapTurn('8/8/8/8/8/8/8/K6k w - e3 0 1') === '8/8/8/8/8/8/8/K6k b - - 0 1', 'Anzug tauschen, en passant löschen');

console.log('Zugbewertung (Damenopfer 5. Sxe5 im Légal-Muster)');
const pgn = '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5#';
const parsed = parseGame(pgn);
const n = parsed.moves.length;
// Bewertungen: bis zum 6. Zug ausgeglichen, Nxf7 ist bester Zug, danach leichter Vorteil für Weiß
const evals = Array.from({ length: n + 1 }, () => ev(20, 'a1a2'));
evals[8] = ev(30, 'f3e5', ['f3e5', 'g4d1', 'c4f7', 'e8e7']);
evals[9] = ev(150, 'g4d1', ['g4d1', 'c4f7', 'e8e7', 'c3d5']);
evals[10] = ev(160, 'c4f7', ['c4f7']);
let r = summarize(parsed, evals);
ok(r.moves[8].cls === 'brilliant', `Sxe5 (Opfer, bester Zug, steht danach gut) = brillant (war: ${r.moves[8].cls})`);

// gleicher Zug, aber Weiß stand vorher schon klar gewonnen -> nicht brillant
const ev2 = evals.map((e) => ({ ...e })); ev2[8] = ev(900, 'f3e5', ['f3e5', 'g4d1', 'c4f7', 'e8e7']); ev2[9] = ev(950, 'g4d1', ['g4d1', 'c4f7', 'e8e7', 'c3d5']);
r = summarize(parsed, ev2);
ok(r.moves[8].cls === 'best', 'Schon gewonnene Stellung: nur „Bester Zug“, nicht brillant');

// Patzer: Bewertung fällt von +3 auf -3
const ev3 = evals.map((e) => ({ ...e })); ev3[0] = ev(30, 'd2d4'); ev3[1] = ev(-300, 'e7e5');
r = summarize(parsed, ev3);
ok(r.moves[0].cls === 'blunder' && r.moves[0].loss > 20, 'Absturz von +0,3 auf −3 = Patzer');

// Genauigkeit und Zähler
const ev4 = evals.map((e) => ({ ...e }));
ok(summarize(parsed, ev4).acc.w > 85, 'Fast perfekte Partie = hohe Genauigkeit');
ok(summarize(parsed, ev3).counts.w.blunder === 1, 'Zähler zählt den Patzer');

// Stufen
const mk = (lossCp) => { const e = evals.map((x) => ({ ...x })); e[0] = ev(0, 'e2e4'); e[1] = ev(-lossCp, 'e7e5'); parsed.moves[0].uci = 'a2a3'; const x = summarize(parsed, e).moves[0]; parsed.moves[0].uci = 'e2e4'; return x.cls; };
ok(mk(30) === 'good' && mk(80) === 'inaccuracy' && mk(150) === 'mistake' && mk(400) === 'blunder', 'Stufen Gut / Ungenauigkeit / Fehler / Patzer nach Gewinnchance-Verlust');

console.log('Trophäen');
const aBr = { moves: summarize(parsed, evals).moves, evals };
let tr = findTrophies(aBr, 'w');
ok(tr.some((t) => t.ply === 9 && t.type === 'brilliant'), 'Brillanter Zug (Halbzug 9) wird als Trophäe gefunden');
ok(findTrophies(aBr, 'b').every((t) => t.ply % 2 === 0), 'Trophäen werden nur dem richtigen Spieler zugeordnet');
// großartig: bester Zug, vorher 50 %, danach klar besser
const evG = evals.map((e) => ({ ...e })); evG[4] = ev(0, 'c2c3'); evG[5] = ev(150, 'g8f6'); 
const aG = { moves: summarize(parsed, evG).moves, evals: evG };
ok(findTrophies(aG, 'w').some((t) => t.ply === 5 && t.type === 'great'), 'Großartig: bester Zug, danach deutlich besser');
const evN = evals.map((e) => ({ ...e })); evN[4] = ev(400, 'c2c3'); evN[5] = ev(600, 'g8f6');
ok(!findTrophies({ moves: summarize(parsed, evN).moves, evals: evN }, 'w').some((t) => t.ply === 5), 'Schon klar gewonnene Stellung gibt keine Trophäe „Großartig“');

console.log('Opfer erkennen (auch stehen gelassene Figuren)');
{
  const f0 = '4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1'; const f1 = '4k3/8/8/3p4/4N3/8/8/3K4 b - - 1 1';
  const sac = findSacrifice([f0, f1], [{ color: 'w' }], 0);
  ok(sac && sac.piece === 'n' && sac.sq === 'e4' && sac.d === 3, 'Springer bleibt auf e4 stehen und kann geschlagen werden = Opfer (netto 3 Punkte)');
  const g0 = '4k3/8/8/3p4/4N3/3P4/8/4K3 w - - 0 1'; const g1 = '4k3/8/8/3p4/4N3/3P4/8/3K4 b - - 1 1';
  const exch = findSacrifice([g0, g1], [{ color: 'w' }], 0);
  ok(!exch || exch.d !== 3, 'Gedeckte Figur: Verlust nur noch netto ' + (exch ? exch.d : 0));
  const nothing = findSacrifice(['4k3/8/8/8/8/8/8/R3K3 w - - 0 1', '4k3/8/8/8/8/8/8/R2K4 b - - 1 1'], [{ color: 'w' }], 0);
  ok(nothing === null, 'Kein Opfer, wenn nichts geschlagen werden kann');
}

console.log(fails ? `\n${fails} FEHLER` : '\nALLE UNIT-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
