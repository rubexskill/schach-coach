import fs from 'node:fs';
import { NodeEngine } from './node-engine.mjs';
import { parseGame } from '../js/chesscom.js';
import { analyzeGame, buildPuzzles } from '../js/analysis.js';
const games = JSON.parse(fs.readFileSync(process.argv[2])).games.filter((g) => g.time_class !== 'rapid').slice(0, +process.argv[3] || 10);
const eng = new NodeEngine(); await eng.init();
const tally = {}; let n = 0; const t0 = Date.now(); const cl = {};
for (const raw of games) {
  const parsed = parseGame(raw.pgn);
  const color = raw.white.username.toLowerCase() === 'rmhz70' ? 'w' : 'b';
  const game = { id: raw.url, color, end: raw.end_time, opp: 'x' };
  const an = await analyzeGame(parsed, eng, { depth: 12 });
  for (const k in an.counts[color]) cl[k] = (cl[k] || 0) + an.counts[color][k];
  const pz = await buildPuzzles(game, parsed, an, eng, { depth: 12 });
  for (const p of pz) { tally[p.type] = (tally[p.type] || 0) + 1; n++; if (n <= 14) console.log(p.type, p.mateIn ? 'M' + p.mateIn : '', p.myMove, '->', p.line.slice(0, 3).join(' '), p.threat ? 'droht ' + p.threat.san : ''); }
}
console.log(tally, cl, `${((Date.now() - t0) / 1000).toFixed(0)}s für ${games.length} Partien`);
eng.close();
