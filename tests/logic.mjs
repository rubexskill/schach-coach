// Logik-Tests mit echter Stockfish-Engine an konkreten Stellungen (Node)
import { NodeEngine } from './node-engine.mjs';
import { parseGame } from '../js/chesscom.js';
import { analyzeGame, winPct, findTrophies, buildPuzzles, normFen } from '../js/analysis.js';
import { explainBrilliant } from '../js/explain.js';
import { Chess } from '../vendor/chess.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const eng = new NodeEngine(); await eng.init();
const run = async (pgn, depth = 12) => { const parsed = parseGame(pgn); return { parsed, an: await analyzeGame(parsed, eng, { depth }) }; };
const show = (an, i) => `${an.moves[i].cls} (Verlust ${an.moves[i].loss}, ${winPct(an.evals[i].s).toFixed(0)} → ${winPct(an.evals[i + 1].s).toFixed(0)} % Weiß)`;

console.log('\n1. Te2+ (Turm ungedeckt neben den König, Kxe2 = Remis) bei hohem Halbzugzähler');
{
  // K+T gegen K, Halbzugzähler 98: Stockfish würde ohne Korrektur überall „Remis“ sehen
  const fen = '8/8/8/8/8/6K1/R7/4k3 w - - 98 100';
  const raw = (await eng.analyze(fen, { depth: 12 }))[0];
  ok(normFen(fen).endsWith(' 0 1'), 'Halbzugzähler wird für die Engine auf 0 gesetzt');
  const rawScore = raw.mate != null ? 10000 : raw.cp;
  ok(winPct(rawScore) > 80, `K+T gegen K wird als klar gewonnen erkannt (${raw.mate != null ? 'Matt in ' + raw.mate : raw.cp + ' cp'}) – trotz Zähler 98`);
  const { an } = await run(`[SetUp "1"]\n[FEN "${fen}"]\n\n1. Re2+ Kxe2 1/2-1/2`);
  console.log('   ', show(an, 0));
  ok(an.moves[0].cls === 'blunder', `Te2+ ist ein Patzer, nicht brillant (war: ${an.moves[0].cls})`);
  ok(winPct(an.evals[0].s) > 80 && Math.abs(winPct(an.evals[1].s) - 50) < 3 && winPct(an.evals[2].s) === 50, 'vorher klar gewonnen, nachher ≈ 50 % (Remis)');
  ok(an.moves[0].missed === true, 'als „verpasster Gewinn“ markiert');
}

console.log('\n2. Echtes Damenopfer mit Matt (Opernpartie, 16. Db8+!! Sxb8 17. Td8#)');
{
  const { parsed, an } = await run('1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#');
  console.log('   ', show(an, 30), '| Matt nach 16. Db8+:', an.evals[31].m);
  ok(an.moves[30].cls === 'brilliant', `16. Db8+ = brillant (war: ${an.moves[30].cls})`);
  ok(an.evals[31].m != null && an.evals[31].m > 0, 'Matt für Weiß erkannt (Vorzeichen stimmt)');
  ok(winPct(an.evals[31].s) > 99, 'Matt für mich ≈ 100 % Gewinnchance');
  const ex = explainBrilliant({ fens: parsed.fens, moves: parsed.moves, analysis: an, i: 30 });
  console.log('    Text:', ex.text);
  ok(/Dame/.test(ex.text) && /Matt in/.test(ex.text) && !/von 100 % auf 100 %/.test(ex.text), 'Erklärung nennt die Dame und das Matt, kein „100 % → 100 %“-Widerspruch');
  ok(findTrophies(an, 'w').some((t) => t.ply === 31 && t.type === 'brilliant'), 'Trophäe wird vergeben');
}

console.log('\n3. Normaler Patzer (Dame schlägt gedeckten Bauern und geht verloren)');
{
  const { an } = await run('1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5');
  console.log('   ', show(an, 4));
  ok(an.moves[4].cls === 'blunder', `3. Dxe5+?? = ${an.moves[4].cls}`);
  ok(an.moves[4].cls !== 'brilliant', 'ein Damenverlust ist nie brillant');
}

console.log('\n4. Matt in 1 verpasst (Weiß) / Matt zugelassen (Schwarz, als Schwarz gespielt)');
{
  const { an } = await run('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qh3 d6');
  console.log('    3...Sf6:', show(an, 5), '| 4. Dh3:', show(an, 6));
  ok(an.evals[6].m === 1, 'Matt in 1 für Weiß erkannt (Schwarz war am Zug – Vorzeichen richtig)');
  ok(an.moves[5].cls === 'blunder', `3...Sf6?? (Schwarz lässt Matt in 1 zu) = ${an.moves[5].cls}`);
  ok(an.moves[6].cls === 'blunder' && an.moves[6].missed, `4. Dh3 (statt Dxf7#) = ${an.moves[6].cls}, verpasster Gewinn: ${!!an.moves[6].missed}`);
  ok(an.counts.b.blunder >= 1 && an.counts.w.blunder >= 1, 'beide Seiten bekommen ihren Fehler in der Statistik');
  ok(an.acc.b != null && an.acc.w != null, `Genauigkeit Schwarz ${an.acc.b} % / Weiß ${an.acc.w} %`);
}

console.log('\n5. Erzwungener Zug wird nicht bewertet');
{
  // Weiß steht im Schach, einziger legaler Zug: Kxe2?? nein – Kf1: König g1, Turm e1 schlägt? Einfache Stellung mit genau einem Zug
  const fen = '7k/8/8/8/8/8/5q2/7K w - - 0 1'; // Weiß: Kh1, Schwarz: Dame f2 -> Kh1 steht nicht im Schach, Züge: Kg1? Kh2?
  const probe = new Chess('k7/8/8/8/8/8/r7/K6r w - - 0 1');
  const onlyMove = probe.moves().length === 1; // Ka1: a2 und h1 Türme -> Schach, einziger Zug Kxa2
  ok(onlyMove, 'Teststellung hat genau einen legalen Zug (' + probe.moves().join(',') + ')');
  const { an } = await run('[SetUp "1"]\n[FEN "k7/8/8/8/8/8/r7/K6r w - - 0 1"]\n\n1. Kxa2 Rh2+ 0-1');
  ok(an.moves[0].cls === 'forced', `Einziger Zug = „erzwungen“ (war: ${an.moves[0].cls})`);
  ok(an.counts.w.best + an.counts.w.good + an.counts.w.blunder + an.counts.w.mistake === 0, 'Erzwungene Züge zählen in keiner Kategorie');
}

console.log('\n6. Trophäen und Rätsel nur aus korrekt klassifizierten Zügen');
{
  const { parsed, an } = await run('[SetUp "1"]\n[FEN "8/8/8/8/8/6K1/R7/4k3 w - - 98 100"]\n\n1. Re2+ Kxe2 1/2-1/2');
  ok(findTrophies(an, 'w').length === 0, 'Te2+ gibt keine Trophäe');
  const game = { id: 'x', color: 'w', end: 0, opp: 'x' };
  const pz = await buildPuzzles(game, parsed, an, eng, { depth: 12 });
  ok(pz.length === 1 && pz[0].side === 'w' && pz[0].fen === parsed.fens[0] && pz[0].best !== 'a2e2', 'Rätsel: Ausgangsstellung korrekt (Weiß am Zug), Lösung ist nicht Te2+');
  if (pz[0]) {
    const c = new Chess(pz[0].fen); const first = pz[0].line[0];
    ok(!!c.move(first), `Lösung „${first}“ ist ein legaler Zug des besten Stockfish-Weges`);
    ok(!pz[0].accepted.includes('a2e2'), 'Te2+ wird nicht als richtige Lösung akzeptiert');
  }
}

eng.close();
console.log(fails ? `\n${fails} FEHLER` : '\nLOGIK-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
