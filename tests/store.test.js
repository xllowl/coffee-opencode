import 'fake-indexeddb/auto';
import localforage from 'localforage';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { parseBackup } from '../js/domain/backup.js';

const bean = (id, remainingWeight = 100) => ({ id, name: '豆子', remainingWeight, status: 'active' });
const entry = (id, beanId, dose) => ({ id, beanId, date: '2026-12-14', brew: { dose } });
const legacy = { beans: [bean('a')], entries: [], preparations: [], mills: [] };

test('reads existing localForage stores without reseeding user equipment', async () => {
  const name = 'migration';
  for (const [storeName, row] of Object.entries({
    beans: bean('a'), entries: entry('e', 'a', 12), preparations: { id: 'p', name: 'Kono' },
    visits: { id:'v', date: '2026-01-01', shopName: '店' }, mills: { id: 'm', name: '手摇' },
  })) {
    const db = localforage.createInstance({ name, storeName, driver: localforage.INDEXEDDB });
    await db.setItem(row.id, row);
  }
  const store = createStore(name);
  await store.seed();
  const snapshot = await store.snapshot();
  assert.deepEqual(snapshot.preparations, [{ id: 'p', name: 'Kono' }]);
  assert.equal(snapshot.visits[0].shopName, '店');
  assert.equal(snapshot.mills[0].name, '手摇');
  await store.entries.remove('e');
  assert.equal((await store.beans.get('a')).remainingWeight, 112);
});

test('seed and concurrent brews are serialized, including cross-bean edits', async () => {
  const store = createStore('concurrent');
  await Promise.all([store.seed(), store.seed()]);
  assert.equal((await store.preparations.getAll()).length, 6);
  await store.beans.put(bean('a'));
  await store.beans.put(bean('b', 5));
  await Promise.all([store.entries.put(entry('one','a',15.1)), store.entries.put(entry('two','a',12.2))]);
  assert.equal((await store.beans.get('a')).remainingWeight, 72.7);
  await store.entries.put(entry('one','b',15));
  assert.equal((await store.beans.get('a')).remainingWeight, 87.8);
  assert.equal((await store.beans.get('b')).status, 'finished');
  await store.entries.remove('one');
  await store.entries.remove('one');
  assert.deepEqual(await store.beans.get('b'), bean('b',5));
  await store.entries.put(entry('two', null, null));
  assert.deepEqual(await store.beans.get('a'), bean('a'));
});

test('legacy backup, version and record validation', async () => {
  assert.deepEqual(parseBackup(legacy).visits, []);
  for (const input of [{}, { ...legacy, version: 2 }, { ...legacy, beans: [bean('a'),bean('a')] },
    { ...legacy, entries: [{ id: 'bad', date: '2025-02-29' }] }]) {
    assert.throws(() => parseBackup(input));
  }
});

test('invalid import and failed IndexedDB write leave original collections intact', async () => {
  const store = createStore('backup');
  await store.restore(legacy);
  await store.entries.put(entry('one','a',15));
  const saved = await store.snapshot();
  await assert.rejects(store.restore({}));
  await assert.rejects(store.restore({ ...legacy, visits: [{ id: 'v', shopName: '店', date: '2026-01-01', invalid: () => {} }] }));
  assert.deepEqual((await store.snapshot()).entries, saved.entries);
  assert.deepEqual((await store.snapshot()).beans, saved.beans);
  await store.reset();
  assert.equal((await store.beans.getAll()).length, 0);
  await store.restore(saved);
  assert.equal((await store.beans.get('a')).remainingWeight, 85);
});
