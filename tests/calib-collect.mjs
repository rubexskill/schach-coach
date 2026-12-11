// Sammelt Engine-Bewertungen für Partien, zu denen chess.com eine eigene Genauigkeit mitliefert (zum Eichen der Formel)
import fs from 'node:fs';
import { NodeEngine } from './node-engine.mjs';
import { parseGame } from '../js/chesscom.js';
import { evaluatePositions } from '../js/analysis.js';
const [,, inFile, outFile, depth = '12'] = process.argv;
const games = JSON.parse(fs.readFileSync(inFile)).games;
const eng = new NodeEngine(); await eng.init();
const out = [];
for (const raw of games) {
  const parsed = parseGame(raw.pgn);
  const evals = await evaluatePositions(parsed, eng, { depth: +depth });
  out.push({ url: raw.url, pgn: raw.pgn, accuracies: raw.accuracies, white: raw.white.username, black: raw.black.username, evals });
}
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('fertig', out.length);
eng.close();
