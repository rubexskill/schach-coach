// Eröffnungs-Datensätze je Partie pflegen: nur NEUE oder neu analysierte Partien werden nachgerechnet (Zwischenspeicher im Store „openings“).
import { db } from '../db.js';
import { bus, sleep } from '../util.js';
import { ACCURACY_VERSION } from '../analysis.js';
import { makeRecord, REC_VERSION } from './tree.js';
import { waitFree } from '../queue.js';
import { timed } from '../perf.js';

let running = null;
export const isSyncing = () => !!running;

/** Ruhe für den Hauptthread: nächster Leerlauf (iOS kennt requestIdleCallback nicht → kurzer Timer) */
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 1500 }) : setTimeout(r, 60)));

async function todoList() {
  const [games, recs] = await Promise.all([db.getAll('games'), db.getAll('openings')]);
  const have = new Map(recs.map((r) => [r.id, r]));
  const todo = games.filter((g) => {
    const r = have.get(g.id);
    return !r || r.v !== REC_VERSION || (g.status === 'done' && (!r.an || r.av !== ACCURACY_VERSION));
  });
  return { have, todo, ids: new Set(games.map((g) => g.id)) };
}

/** Rechnet höchstens `budget` Partien sofort (der Rest läuft im Hintergrund weiter) und liefert alle vorhandenen Datensätze */
export async function syncOpeningRecords({ budget = 80 } = {}) {
  const { have, todo, ids } = await todoList();
  const stale = [...have.keys()].filter((id) => !ids.has(id));
  // `urgent`: der Nutzer wartet darauf (Anzeige). Hintergrund: kleine Häppchen, nur im Leerlauf, nie während Training/Partie/Rätsel.
  const work = async (list, urgent) => {
    const CHUNK = urgent ? 25 : 4;
    for (let i = 0; i < list.length; i += CHUNK) {
      if (!urgent) { await waitFree(); await idle(); await waitFree(); }
      const out = [];
      for (const g of list.slice(i, i + CHUNK)) {
        const analysis = g.status === 'done' ? await db.get('analyses', g.id) : null;
        const rec = timed('Eröffnungs-Datensatz', () => makeRecord(g, analysis));
        out.push(rec); have.set(rec.id, rec);
      }
      await db.putMany('openings', out);
      await sleep(urgent ? 0 : 30); // Hauptthread atmen lassen
    }
  };
  for (const id of stale) { await db.delete('openings', id); have.delete(id); }
  const now = todo.slice(0, budget);
  await work(now, true);
  const rest = todo.slice(budget);
  if (rest.length && !running) {
    running = work(rest, false).then(() => bus.emit('openings-changed')).catch((e) => console.warn('Eröffnungs-Auswertung', e)).finally(() => { running = null; });
  }
  return { records: [...have.values()], pending: rest.length };
}
