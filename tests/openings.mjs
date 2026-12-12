// Tests für Eröffnungsbaum, Statistik, Probleme, Einschätzung, Empfehlung und Repertoire (Node, echte Stockfish-Engine)
import fs from 'node:fs';
import { NodeEngine } from './node-engine.mjs';
import { normalizeGame } from '../js/chesscom.js';
import { Chess } from '../vendor/chess.js';
import { openingMoves, makeRecord, buildTree, children, findProblems, systemOf, systemTable, assess, scoreOf, pathText, MAX_PLY } from '../js/openings/tree.js';
import { getBook, bookMove, bookReplies, BOOK_LINES } from '../js/openings/book.js';
import { recommend, fitScore, explainRec } from '../js/openings/recommend.js';
import { buildRepertoire, rankLines, status, counts } from '../js/openings/repertoire.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const SCRATCH = process.env.SCRATCH || '/tmp/claude-0/s/932980305989/scratchpad';

console.log('Buch');
const book = getBook();
ok(book.lines.length === BOOK_LINES.london.length + BOOK_LINES.caro.length, `alle ${book.lines.length} Buch-Linien sind regelkonform spielbar`);
ok(bookMove(new Chess().fen(), 'w')?.san === 'd4', 'Weiß-Buchzug in der Grundstellung: d4');
const afterE4 = new Chess(); afterE4.move('e4');
ok(bookMove(afterE4.fen(), 'b')?.san === 'c6', 'Schwarz-Buchzug gegen 1.e4: c6');
ok(bookReplies(new Chess().fen(), 'b').includes('e2e4'), 'Buch kennt 1.e4 als Gegnerzug (für Schwarz)');
ok(book.lines.every((l) => Object.keys(l.notes).length >= 3), 'jede Linie hat Erklärungen zu deinen Zügen');

console.log('PGN-Einlesen');
const pgn = '[Event "x"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:00:59.9]} c6 {[%clk 0:00:59.8]} 2. d4 {[%clk 0:00:59.5]} d5 3. Nc3 dxe4 4. Nxe4 Bf5 1-0';
const om = openingMoves(pgn);
ok(om.ok && om.sans.join(' ') === 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5', 'Züge ohne Uhr-Kommentare gelesen');
ok(openingMoves(pgn, 4).ucis.length === 4, 'Begrenzung auf n Halbzüge');
ok(!openingMoves('[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n\n1. Kb1 *').ok, 'Partien mit eigener Startstellung werden übersprungen');

console.log('Baum und Statistik (synthetisch)');
const mk = (id, color, sans, result, extra = {}) => ({ id, ok: true, color, mode: 'blitz3', result, end: 1, opp: 'x', ucis: sans.map((s) => s), sans, an: true, oacc: 80, firstErr: -1, ...extra });
// Weiß: 1.d4 d5 2.Bf4 (6×: 2 Siege, 4 Niederlagen gegen …c5), dazu …Nf6 (4×: 3 Siege)
const recs = [];
let id = 0;
const add = (sans, res, ex) => recs.push(mk('g' + ++id, 'w', sans, res, ex));
for (let i = 0; i < 4; i++) add(['d4', 'd5', 'Bf4', 'c5', 'e3', 'Qb6'], 'loss', { firstErr: 4, oacc: 60 });
for (let i = 0; i < 2; i++) add(['d4', 'd5', 'Bf4', 'c5', 'e3', 'Nc6'], 'win', { oacc: 90 });
for (let i = 0; i < 3; i++) add(['d4', 'Nf6', 'Bf4', 'e6'], 'win', { oacc: 85 });
add(['d4', 'Nf6', 'Bf4', 'e6'], 'draw');
add(['e4', 'e5'], 'loss', { an: false, oacc: null });
const tree = buildTree(recs, { color: 'w' });
ok(tree.n === 11, 'Wurzel zählt alle Weiß-Partien (11)');
const d4 = tree.ch.get('d4');
ok(d4.n === 10 && d4.w === 5 && d4.l === 4 && d4.d === 1, `1.d4: 10 Partien, 5/1/4 (ist ${d4.w}/${d4.d}/${d4.l})`);
ok(children(tree)[0].san === 'd4', 'häufigster Zug zuerst');
const c5 = d4.ch.get('d5').ch.get('Bf4').ch.get('c5');
ok(c5.n === 6 && Math.abs(scoreOf(c5) - 2 / 6) < 1e-9, 'Stellung nach …c5: 6 Partien, Punkte 33 %');
ok(Math.abs(c5.accSum / c5.accN - 70) < 1e-9, 'Ø Genauigkeit in der Eröffnung = Mittel der Partien (60,60,60,60,90,90 = 70)');
ok(c5.errN === 4 && c5.errs.e3 === 4, 'erster Fehler in dieser Stellung bei 4 Partien: 3.e3 (der Zug, den ich hier gespielt habe)');
const probs = findProblems(tree, 'w');
ok(probs.length >= 1, 'Probleme gefunden');
ok(probs[0].node.n >= 3 && (probs[0].kind === 'loss' || probs[0].kind === 'err'), 'häufigstes Problem hat ≥ 3 Partien');
ok(pathText(['e4', 'c6', 'd4']) === '1.e4 c6 2.d4', 'Zugfolge als Text');
ok(!probs.some((p) => p.node.n < 3), 'keine Probleme mit zu wenig Partien');
const mkB = (sans, res) => mk('b' + ++id, 'b', sans, res);
ok(systemOf(mkB(['e4', 'c6', 'd4', 'd5'], 'win')).id === 'caro', 'Schwarz: 1.e4 c6 = Caro-Kann');
ok(systemOf(mk('y', 'w', ['d4', 'Nf6', 'c4'], 'win')).id === 'd4' && systemOf(mk('x', 'w', ['d4', 'd5', 'Bf4', 'Nf6', 'e3'], 'win')).id === 'london', 'Weiß: d4+Lf4 = London, nur d4 = andere d4');
const t = systemTable([...recs, ...Array.from({ length: 10 }, (_, i) => mk('lo' + i, 'w', ['d4', 'd5', 'Bf4', 'Nf6'], i < 3 ? 'win' : 'loss')), ...Array.from({ length: 9 }, (_, i) => mk('e' + i, 'w', ['e4', 'e5'], i < 7 ? 'win' : 'loss'))], { color: 'w' });
const a = assess(t, 'london', 'London-System');
ok(a.better?.id === 'e4', `Einschätzung findet das bessere System (1.e4: ${Math.round((a.better?.score || 0) * 100)} %)`);
ok(/Zufall/.test(assess(systemTable(recs.slice(0, 5), { color: 'w' }), 'london', 'London-System').text), 'bei wenig Partien wird auf Zufall hingewiesen');

console.log('Echte Partien (Fixture) und Datensätze');
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games.map((g) => normalizeGame(g, 'Rmhz70')).filter(Boolean);
const real = games.map((g) => makeRecord(g));
ok(real.length === games.length && real.every((r) => r.ok && r.ucis.length >= 4), `${real.length} Datensätze, alle mit Zügen`);
ok(real.every((r) => r.ucis.length <= MAX_PLY), 'höchstens 24 Halbzüge je Datensatz');
const big = Array.from({ length: 1000 }, (_, i) => ({ ...real[i % real.length], id: 'big' + i }));
let t0 = Date.now(); const bt = buildTree(big, { color: 'w' }); const dt = Date.now() - t0;
ok(dt < 400 && bt.n > 0, `Baum aus 1000 Datensätzen in ${dt} ms`);
t0 = Date.now(); const bigRecs = games.concat(...Array.from({ length: 90 }, (_, i) => games.map((g) => ({ ...g, id: 'x' + i + g.id })))).slice(0, 1000).map((g) => makeRecord(g)); const dr = Date.now() - t0;
ok(dr < 4000, `1000 Datensätze aus PGN in ${dr} ms`);

console.log('Empfehlung (Stockfish)');
const eng = new NodeEngine(); await eng.init();
const opts = { engine: eng, cache: false };
const r1 = await recommend(new Chess().fen(), { ...opts, systemId: 'london' });
ok(r1.pick.san === 'd4' && r1.pick.source === 'book', 'Grundstellung: Buchzug d4');
ok(r1.cands.length >= 2 && r1.pick.win > 40 && r1.pick.win < 65, `Bewertung ausgeglichen (${r1.pick.win.toFixed(0)} %)`);
ok(/London|Mitte/.test(explainRec(new Chess().fen(), r1)), 'Erklärung nennt die Idee');
// Stellung nach 1.d4 d5: London-Zug Lf4 bevorzugt
const c = new Chess(); c.move('d4'); c.move('d5');
const r2 = await recommend(c.fen(), { ...opts, systemId: 'london', ply: 2 });
ok(r2.pick.san === 'Bf4', `1.d4 d5 → ${r2.pick.san} (Buch)`);
// Stellung außerhalb des Buchs: Engine/Fit entscheidet, mit Begründung
const c2 = new Chess(); for (const m of ['d4', 'd5', 'Bf4', 'c5', 'e3', 'Qb6', 'Nc3']) c2.move(m);
const r3 = await recommend(c2.fen(), { ...opts, systemId: 'london', ply: 8 });
ok(r3 && r3.pick.san && r3.pick.win >= r3.best.win - 7, `außerhalb des Buchs: ${r3.pick.san} (${r3.pick.source}), höchstens 7 Punkte schlechter als der beste (${r3.best.san})`);
ok(explainRec(c2.fen(), r3).length > 40, 'Erklärung nicht leer');
ok(fitScore('Bf4', 2, 'london') > fitScore('Qh5', 2, 'london'), 'London-Zug passt besser als früher Damenzug');
// ohne System: reiner Engine-Zug
const r4 = await recommend(c.fen(), { ...opts, systemId: null, ply: 2 });
ok(r4.pick.uci === r4.best.uci || r4.best.win - r4.pick.win <= 4, 'ohne System: bester oder fast gleich guter Zug');

console.log('Repertoire');
const rep = await buildRepertoire({ color: 'w', systemId: 'london', records: real, engine: eng, cache: false, save: false });
ok(rep.lines.length >= 5, `Repertoire Weiß: ${rep.lines.length} Linien`);
ok(rep.lines.every((l) => (l.ucis.length - 1) % 2 === 0), 'jede Linie endet mit meinem Zug');
const chk = rep.lines.every((l) => { const cc = new Chess(); try { l.ucis.forEach((u) => cc.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); return true; } catch { return false; } });
ok(chk, 'alle Linien sind regelkonform');
ok(rep.lines.every((l) => Object.keys(l.notes).length >= 1), 'jede Linie hat Erklärungen');
ok(rep.lines.some((l) => l.n > 0), 'Linien aus meinen Partien enthalten (n > 0)');
ok(new Set(rep.lines.map((l) => l.id)).size === rep.lines.length, 'keine doppelten Linien');
const repB = await buildRepertoire({ color: 'b', systemId: 'caro', records: real, engine: eng, cache: false, save: false });
ok(repB.lines.length >= 5 && repB.lines.every((l) => (l.ucis.length - 1) % 2 === 1), `Repertoire Schwarz: ${repB.lines.length} Linien, enden mit meinem Zug`);
ok(repB.lines.some((l) => l.sans[1] === 'c6'), 'Schwarz spielt gegen 1.e4 c6 (Caro-Kann)');
const srs = {};
const ranked = rankLines(rep.lines, srs);
ok(ranked.length === rep.lines.length && ranked[0].n >= ranked[ranked.length - 1].n, 'neue Linien: häufige zuerst');
srs[ranked[1].id] = { attempts: 2, streak: 0, due: Date.now() - 1 };
ok(rankLines(rep.lines, srs)[0].id === ranked[1].id, 'falsch gespielte Linie kommt zuerst');
srs[ranked[2].id] = { attempts: 4, streak: 3, due: Date.now() + 864e5 * 5 };
ok(!rankLines(rep.lines, srs).some((l) => l.id === ranked[2].id) && status(srs[ranked[2].id]) === 'mastered', 'sichere Linie ist nicht fällig');
ok(counts(rep.lines, srs).mastered === 1 && counts(rep.lines, srs).learning === 1, 'Zähler neu/gelernt/sicher');

eng.close();
console.log(fails ? `\n${fails} FEHLER` : '\nERÖFFNUNGS-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
