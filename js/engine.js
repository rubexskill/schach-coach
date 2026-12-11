// Stockfish (WebAssembly) im Web-Worker – läuft komplett lokal auf dem Gerät.
const ENGINE_URL = 'vendor/stockfish-19-lite-single.js';

export class Engine {
  constructor() {
    this.worker = null;
    this.listeners = new Set();
    this.chain = Promise.resolve();
    this.ready = null;
  }

  _start() {
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : e.data?.data;
      if (typeof line === 'string') this.listeners.forEach((fn) => fn(line));
    };
    this.worker.onerror = (e) => console.error('Engine-Fehler', e.message || e);
    this.ready = (async () => {
      this._send('uci');
      await this._until((l) => l === 'uciok', 20000);
      this._send('setoption name Hash value 32');
      this._send('isready');
      await this._until((l) => l === 'readyok', 20000);
    })();
    return this.ready;
  }

  _send(cmd) { this.worker.postMessage(cmd); }

  _until(test, timeout = 60000, onLine) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listeners.delete(fn); reject(new Error('Engine antwortet nicht')); }, timeout);
      const fn = (line) => {
        onLine?.(line);
        if (test(line)) { clearTimeout(timer); this.listeners.delete(fn); resolve(line); }
      };
      this.listeners.add(fn);
    });
  }

  async init() { if (!this.worker) await this._start(); else await this.ready; }

  restart() {
    try { this.worker?.terminate(); } catch {}
    this.worker = null; this.listeners.clear(); this.chain = Promise.resolve();
  }

  /** @returns {Promise<{cp:number|null, mate:number|null, pv:string[]}[]>} Linien (Sicht des Anziehenden) */
  analyze(fen, { depth = 12, multipv = 1 } = {}) {
    const run = async () => {
      await this.init();
      const lines = {};
      this._send(`setoption name MultiPV value ${multipv}`);
      this._send(`position fen ${fen}`);
      this._send(`go depth ${depth}`);
      try {
        await this._until((l) => l.startsWith('bestmove'), 60000, (l) => {
          const m = l.match(/^info .*?depth (\d+).*? multipv (\d+) score (cp|mate) (-?\d+)(?: (?:lower|upper)bound)?.*? pv (.*)$/);
          if (m) lines[m[2]] = { [m[3]]: +m[4], pv: m[5].split(' ') };
        });
      } catch (e) { this.restart(); throw e; }
      return Object.keys(lines).sort().map((k) => ({ cp: lines[k].cp ?? null, mate: lines[k].mate ?? null, pv: lines[k].pv }));
    };
    const r = this.chain.then(run);
    this.chain = r.catch(() => {});
    return r;
  }
}

export const engine = new Engine();
