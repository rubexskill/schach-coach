// Stockfish (WebAssembly) im Web-Worker – läuft komplett lokal auf dem Gerät.
import { normFen } from './analysis.js';
const ENGINE_URL = 'vendor/stockfish-19-lite-single.js';

export class EngineError extends Error { constructor(m) { super(m); this.name = 'EngineError'; } }

export class Engine {
  constructor() {
    this.worker = null;
    this.listeners = new Set();
    this.chain = Promise.resolve();
    this.ready = null;
    this.errHandlers = new Set();
    this.timeout = 60000; // so lange darf eine Stellung höchstens dauern (Tests verkürzen das)
  }

  _start() {
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : e.data?.data;
      if (typeof line === 'string') this.listeners.forEach((fn) => fn(line));
    };
    this.worker.onerror = (e) => { console.error('Engine-Fehler', e.message || e); this.errHandlers.forEach((fn) => fn(new EngineError('Engine abgestürzt'))); };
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
      const done = () => { clearTimeout(timer); this.listeners.delete(fn); this.errHandlers.delete(onErr); };
      const timer = setTimeout(() => { done(); reject(new EngineError('Engine antwortet nicht')); }, timeout);
      const onErr = (e) => { done(); reject(e); };
      const fn = (line) => {
        onLine?.(line);
        if (test(line)) { done(); resolve(line); }
      };
      this.listeners.add(fn);
      this.errHandlers.add(onErr);
    });
  }

  async init() { if (!this.worker) await this._start(); else await this.ready; }

  restart() {
    try { this.worker?.terminate(); } catch {}
    this.worker = null; this.listeners.clear(); this.errHandlers.clear(); this.chain = Promise.resolve(); this.ready = null;
  }

  /** @returns {Promise<{cp:number|null, mate:number|null, pv:string[]}[]>} Linien (Sicht des Anziehenden) */
  analyze(fen, { depth = 12, multipv = 1 } = {}) {
    const attempt = async () => {
      await this.init();
      const lines = {};
      this._send(`setoption name MultiPV value ${multipv}`);
      this._send(`position fen ${normFen(fen)}`); // Halbzugzähler 0: keine 50-Züge-Remisbewertung
      this._send(`go depth ${depth}`);
      await this._until((l) => l.startsWith('bestmove'), this.timeout, (l) => {
        const m = l.match(/^info .*?depth (\d+).*? multipv (\d+) score (cp|mate) (-?\d+)( (?:lower|upper)bound)?.*? pv (.*)$/);
        if (m && (!m[5] || !lines[m[2]])) lines[m[2]] = { [m[3]]: +m[4], pv: m[6].split(' ') }; // Grenzwert-Zeilen nur, wenn es noch keine genaue gibt
      });
      return Object.keys(lines).sort().map((k) => ({ cp: lines[k].cp ?? null, mate: lines[k].mate ?? null, pv: lines[k].pv }));
    };
    // Bei Abbruch/Timeout (z. B. nach Hintergrund oder Speichermangel): Engine neu starten, einmal wiederholen
    const run = async () => {
      try { return await attempt(); } catch (e1) {
        this.restart();
        try { return await attempt(); } catch (e2) { this.restart(); throw e2 instanceof EngineError ? e2 : new EngineError(String(e2.message || e2)); }
      }
    };
    const r = this.chain.then(run);
    this.chain = r.catch(() => {});
    return r;
  }
}

export const engine = new Engine();
