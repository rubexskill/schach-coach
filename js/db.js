// Lokale Datenbank (IndexedDB). Alles bleibt auf dem Gerät.
const NAME = 'schach-coach';
const VERSION = 2; // 2: neuer Speicher „openings“ (Eröffnungs-Kurzdaten je Partie)
const STORES = { games: 'id', analyses: 'id', puzzles: 'id', cache: 'k', meta: 'k', openings: 'id' };

let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, key] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: key });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function tx(store, mode, fn) {
  const db = await open();
  const t = db.transaction(store, mode);
  const s = t.objectStore(store);
  const result = await fn(s);
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  return result;
}

export const db = {
  get: (store, key) => tx(store, 'readonly', (s) => wrap(s.get(key))),
  getAll: (store) => tx(store, 'readonly', (s) => wrap(s.getAll())),
  put: (store, value) => tx(store, 'readwrite', (s) => wrap(s.put(value))),
  putMany: (store, values) => tx(store, 'readwrite', async (s) => { for (const v of values) s.put(v); }),
  delete: (store, key) => tx(store, 'readwrite', (s) => wrap(s.delete(key))),
  clear: (store) => tx(store, 'readwrite', (s) => wrap(s.clear())),
  /** Mehrere Stores in EINER Transaktion speichern: entweder alles oder nichts (kein halber Stand bei Abbruch). */
  async multiPut(ops, dels = {}) {
    const d = await open();
    const names = [...new Set([...Object.keys(ops), ...Object.keys(dels)])];
    const t = d.transaction(names, 'readwrite');
    for (const n of names) for (const v of ops[n] || []) t.objectStore(n).put(v);
    for (const n of Object.keys(dels)) for (const k of dels[n]) t.objectStore(n).delete(k);
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  },
  async clearAll() { for (const s of Object.keys(STORES)) await this.clear(s); },
};

// Einstellungen (in 'meta')
export const DEFAULTS = {
  user: 'Rmhz70',
  depth: 12,
  german: true,
  autoLimit: 30, // so viele Partien werden beim allerersten Laden automatisch analysiert
};
let settingsCache;
export async function getSettings() {
  if (!settingsCache) {
    const row = await db.get('meta', 'settings');
    settingsCache = { ...DEFAULTS, ...(row?.v || {}) };
  }
  return settingsCache;
}
export async function saveSettings(patch) {
  const cur = await getSettings();
  settingsCache = { ...cur, ...patch };
  await db.put('meta', { k: 'settings', v: settingsCache });
  return settingsCache;
}
export const getMeta = async (k, d = null) => (await db.get('meta', k))?.v ?? d;
export const setMeta = (k, v) => db.put('meta', { k, v });

/** Engine-Cache: gleiche Stellung nicht zweimal rechnen */
export const evalCache = {
  get: async (k) => (await db.get('cache', k))?.v,
  put: (k, v) => db.put('cache', { k, v }),
};
