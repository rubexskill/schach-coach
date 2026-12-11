// Engine-Adapter für Node (nur Tests): spricht UCI mit der gleichen Stockfish-Datei wie die App.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normFen } from '../js/analysis.js';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../vendor/stockfish-19-lite-single.js');

export class NodeEngine {
  constructor() {
    this.p = spawn(process.execPath, [FILE], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.buf = ''; this.waiters = [];
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        this.waiters = this.waiters.filter((w) => !w(line));
      }
    });
    this.chain = Promise.resolve();
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  until(test, onLine) { return new Promise((res) => { this.waiters.push((l) => { onLine?.(l); if (test(l)) { res(l); return true; } return false; }); }); }
  async init() { this.send('uci'); await this.until((l) => l === 'uciok'); this.send('isready'); await this.until((l) => l === 'readyok'); }
  analyze(fen, { depth = 12, multipv = 1 } = {}) {
    const run = async () => {
      const lines = {};
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${normFen(fen)}`);
      this.send(`go depth ${depth}`);
      await this.until((l) => l.startsWith('bestmove'), (l) => {
        const m = l.match(/^info .*?depth (\d+).*? multipv (\d+) score (cp|mate) (-?\d+)( (?:lower|upper)bound)?.*? pv (.*)$/);
        if (m && (!m[5] || !lines[m[2]])) lines[m[2]] = { [m[3]]: +m[4], pv: m[6].split(' ') };
      });
      return Object.keys(lines).sort().map((k) => ({ cp: lines[k].cp ?? null, mate: lines[k].mate ?? null, pv: lines[k].pv }));
    };
    const r = this.chain.then(run); this.chain = r.catch(() => {}); return r;
  }
  close() { this.p.kill(); }
}
