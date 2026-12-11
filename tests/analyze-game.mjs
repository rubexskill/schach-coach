// Test: analysiert eine echte Partie von chess.com (aus Datei) mit der echten Engine.
import fs from 'node:fs';
import { NodeEngine } from './node-engine.mjs';
import { parseGame } from '../js/chesscom.js';
import { analyzeGame, buildPuzzles, CLASS_LABEL } from '../js/analysis.js';

const file = process.argv[2]; const idx = +(process.argv[3] || 0); const depth = +(process.argv[4] || 12);
const games = JSON.parse(fs.readFileSync(file)).games.filter((g) => g.time_class !== 'rapid');
const raw = games[idx];
const parsed = parseGame(raw.pgn);
const eng = new NodeEngine(); await eng.init();
const t0 = Date.now();
const game = { id: 't', color: raw.white.username.toLowerCase() === 'rmhz70' ? 'w' : 'b', end: raw.end_time, opp: 'x' };
const an = await analyzeGame(parsed, eng, { depth });
console.log(`Partie ${idx}: ${parsed.moves.length} Halbzüge in ${((Date.now() - t0) / 1000).toFixed(1)}s, Tiefe ${depth}, ich=${game.color}`);
console.log('Genauigkeit', an.acc, 'Zähler me', an.counts[game.color]);
parsed.moves.forEach((m, i) => { const a = an.moves[i]; if (['mistake', 'blunder', 'brilliant'].includes(a.cls)) console.log(Math.floor(i / 2) + 1 + (i % 2 ? '...' : '.'), m.san, CLASS_LABEL[a.cls], a.loss); });
const pz = await buildPuzzles(game, parsed, an, eng, { depth });
console.log('Rätsel:', pz.map((p) => `${p.ply}:${p.type}:${p.best}(${p.accepted.join('/')}) meins=${p.myMove} threat=${p.threat?.san || '-'}`));
console.log(`gesamt ${((Date.now() - t0) / 1000).toFixed(1)}s`);
eng.close();
