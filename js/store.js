import { collections, parseBackup } from './domain/backup.js';
import { reconcile } from './domain/inventory.js';

export function newId(prefix) {
  const suffix = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
  return prefix + '_' + Date.now() + '_' + suffix;
}

const defaults = [
  ['V60', 'pour-over'], ['Chemex', 'pour-over'], ['爱乐压', 'immersion'],
  ['法压壶', 'immersion'], ['意式', 'espresso'], ['冷萃', 'cold-brew'],
].map(([name, type], index) => ({ id: 'p_default_' + index, name, type, isArchived: false }));

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// localForage 各版本建表顺序不同，先按当前版本打开。仅在缺表时升级。
async function connect(name, version) {
  const open = indexedDB.open(name, version);
  open.onupgradeneeded = () => {
    const db = open.result;
    for (const key of collections) if (!db.objectStoreNames.contains(key)) db.createObjectStore(key);
  };
  open.onblocked = () => window.dispatchEvent(new Event('journalblocked'));
  const db = await request(open);
  if (collections.some(key => !db.objectStoreNames.contains(key))) {
    db.close();
    return connect(name, db.version + 1);
  }
  return db;
}

export function createStore(name = 'coffee-journal') {
  let connection;

  // work 只等待本事务中的 IDB 请求。对外 Promise 必须等到事务提交才成功。
  async function transaction(keys, mode, work) {
    connection ??= connect(name).then(db => {
      db.onversionchange = () => { db.close(); connection = null; };
      return db;
    }).catch(error => { connection = null; throw error; });
    const db = await connection;
    const tx = db.transaction(keys, mode);
    const stores = Object.fromEntries(keys.map(key => [key, tx.objectStore(key)]));
    const committed = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('事务已取消'));
    });
    try {
      const value = await work(stores);
      await committed;
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* IDB 可能已回滚 */ }
      await committed.catch(() => {});
      throw error;
    }
  }

  function collection(key) {
    const run = (mode, op) => transaction([key], mode, db => request(op(db[key])));
    return {
      get: id => run('readonly', table => table.get(id)),
      getAll: () => run('readonly', table => table.getAll()),
      put: row => run('readwrite', table => table.put(row, row.id)),
      remove: id => run('readwrite', table => table.delete(id)),
    };
  }

  function writeEntry(id, next) {
    return transaction(['beans', 'entries'], 'readwrite', async ({ beans, entries }) => {
      const previous = await request(entries.get(id));
      const ids = [...new Set([previous?.beanId, next?.beanId].filter(Boolean))];
      const stock = new Map(await Promise.all(ids.map(async key => [key, await request(beans.get(key))])));
      for (const item of reconcile(previous, next, stock)) beans.put(item, item.id);
      if (next) entries.put(next, id);
      else entries.delete(id);
    });
  }

  function snapshot() {
    return transaction(collections, 'readonly', async db => {
      const data = { version: 1, exportedAt: new Date().toISOString() };
      await Promise.all(collections.map(async key => { data[key] = await request(db[key].getAll()); }));
      return data;
    });
  }

  async function restore(data) {
    const backup = parseBackup(data);
    await transaction(collections, 'readwrite', db => {
      for (const key of collections) {
        db[key].clear();
        for (const item of backup[key]) db[key].add(item, item.id);
      }
    });
  }

  return {
    ...Object.fromEntries(collections.map(key => [key, collection(key)])),
    entries: {
      ...collection('entries'),
      put: row => writeEntry(row.id, structuredClone(row)),
      remove: id => writeEntry(id, null),
    },
    seed: () => transaction(['preparations'], 'readwrite', async ({ preparations }) => {
      if (!await request(preparations.count())) {
        for (const row of defaults) preparations.add(row, row.id);
      }
    }),
    snapshot, restore,
    reset: () => restore({ preparations: defaults, beans: [], entries: [], mills: [], visits: [] }),
  };
}

export const Store = createStore();
