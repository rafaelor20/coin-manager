import { createIndexedDbStorage } from '../indexedDbStorage';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  createIndexedDbPersister,
  getCacheStorageKey,
  removeUserPersistedCache
} from '../queryPersister';

function createMockIndexedDB() {
  const stores = new Map();

  const makeRequest = (executor) => {
    const req = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null
    };

    Promise.resolve().then(() => {
      try {
        executor(req);
      } catch (err) {
        req.error = err;
        if (req.onerror) req.onerror({ target: req });
      }
    });

    return req;
  };

  return {
    open(dbName) {
      return makeRequest((req) => {
        if (!stores.has(dbName)) {
          stores.set(dbName, new Map());
        }
        const dbStores = stores.get(dbName);

        const db = {
          objectStoreNames: {
            contains: (name) => dbStores.has(name)
          },
          createObjectStore: (name) => {
            if (!dbStores.has(name)) {
              dbStores.set(name, new Map());
            }
          },
          transaction: (storeName) => {
            if (!dbStores.has(storeName)) {
              dbStores.set(storeName, new Map());
            }
            const storeMap = dbStores.get(storeName);

            return {
              objectStore: () => ({
                get: (key) => makeRequest((r) => {
                  r.result = storeMap.has(key) ? storeMap.get(key) : undefined;
                  if (r.onsuccess) r.onsuccess({ target: r });
                }),
                put: (value, key) => makeRequest((r) => {
                  storeMap.set(key, value);
                  r.result = key;
                  if (r.onsuccess) r.onsuccess({ target: r });
                }),
                delete: (key) => makeRequest((r) => {
                  storeMap.delete(key);
                  if (r.onsuccess) r.onsuccess({ target: r });
                }),
                getAllKeys: () => makeRequest((r) => {
                  r.result = Array.from(storeMap.keys());
                  if (r.onsuccess) r.onsuccess({ target: r });
                }),
                clear: () => makeRequest((r) => {
                  storeMap.clear();
                  if (r.onsuccess) r.onsuccess({ target: r });
                })
              })
            };
          }
        };

        req.result = db;
        if (req.onupgradeneeded) {
          req.onupgradeneeded({ target: req });
        }
        if (req.onsuccess) {
          req.onsuccess({ target: req });
        }
      });
    }
  };
}

describe('IndexedDB storage and TanStack Query persister', () => {
  test('persists and restores query cache across simulated page reloads', async() => {
    const mockIdb = createMockIndexedDB();
    const storage1 = createIndexedDbStorage({ indexedDBImpl: mockIdb });
    const persister1 = createIndexedDbPersister({ userScope: 'user:1', storage: storage1 });

    const clientSnapshot = {
      timestamp: Date.now(),
      buster: CACHE_BUSTER,
      clientState: {
        mutations: [],
        queries: [
          {
            queryKey: ['coin-manager', 'user:1', 'transactions'],
            state: { status: 'success', data: [{ id: 1, amount: 250, description: 'Salário' }] }
          }
        ]
      }
    };

    await persister1.persistClient(clientSnapshot);

    // Simulate reload with a fresh storage and persister instance backed by the same IndexedDB
    const storage2 = createIndexedDbStorage({ indexedDBImpl: mockIdb });
    const persister2 = createIndexedDbPersister({ userScope: 'user:1', storage: storage2 });
    const restored = await persister2.restoreClient();

    expect(restored).toBeDefined();
    expect(restored.clientState.queries).toHaveLength(1);
    expect(restored.clientState.queries[0].state.data[0].description).toBe('Salário');
  });

  test('isolates persisted cache between different authenticated users', async() => {
    const mockIdb = createMockIndexedDB();
    const storage = createIndexedDbStorage({ indexedDBImpl: mockIdb });

    const persisterA = createIndexedDbPersister({ userScope: 'user:1', storage });
    const persisterB = createIndexedDbPersister({ userScope: 'user:2', storage });

    await persisterA.persistClient({
      timestamp: Date.now(),
      buster: CACHE_BUSTER,
      clientState: {
        mutations: [],
        queries: [{ queryKey: ['coin-manager', 'user:1', 'debts'], state: { status: 'success', data: [{ id: 1, creditor: 'Banco A' }] } }]
      }
    });

    await persisterB.persistClient({
      timestamp: Date.now(),
      buster: CACHE_BUSTER,
      clientState: {
        mutations: [],
        queries: [{ queryKey: ['coin-manager', 'user:2', 'debts'], state: { status: 'success', data: [{ id: 2, creditor: 'Banco B' }] } }]
      }
    });

    const restoredA = await persisterA.restoreClient();
    const restoredB = await persisterB.restoreClient();

    expect(restoredA.clientState.queries[0].state.data[0].creditor).toBe('Banco A');
    expect(restoredB.clientState.queries[0].state.data[0].creditor).toBe('Banco B');
  });

  test('discards and deletes expired cache entries on restore', async() => {
    const mockIdb = createMockIndexedDB();
    const storage = createIndexedDbStorage({ indexedDBImpl: mockIdb });
    const persister = createIndexedDbPersister({
      userScope: 'user:1',
      storage,
      maxAge: CACHE_MAX_AGE
    });

    const expiredTimestamp = Date.now() - CACHE_MAX_AGE - 1000;
    await persister.persistClient({
      timestamp: expiredTimestamp,
      buster: CACHE_BUSTER,
      clientState: { mutations: [], queries: [{ queryKey: ['coin-manager', 'user:1', 'credits'], state: { status: 'success', data: [] } }] }
    });

    const restored = await persister.restoreClient();
    expect(restored).toBeUndefined();

    const rawAfterCleanup = await storage.getItem(getCacheStorageKey('user:1'));
    expect(rawAfterCleanup).toBeNull();
  });

  test('removes only the logged-out user persisted cache', async() => {
    const mockIdb = createMockIndexedDB();
    const storage = createIndexedDbStorage({ indexedDBImpl: mockIdb });

    const persisterA = createIndexedDbPersister({ userScope: 'user:1', storage });
    const persisterB = createIndexedDbPersister({ userScope: 'user:2', storage });

    await persisterA.persistClient({ timestamp: Date.now(), buster: CACHE_BUSTER, clientState: { mutations: [], queries: [] } });
    await persisterB.persistClient({ timestamp: Date.now(), buster: CACHE_BUSTER, clientState: { mutations: [], queries: [] } });

    await removeUserPersistedCache('user:1', storage);

    expect(await persisterA.restoreClient()).toBeUndefined();
    expect(await persisterB.restoreClient()).toBeDefined();
  });

  test('handles environments without IndexedDB gracefully', async() => {
    const storage = createIndexedDbStorage({ indexedDBImpl: null });
    expect(await storage.getItem('any-key')).toBeNull();
    await expect(storage.setItem('any-key', { ok: true })).resolves.toBeUndefined();
    await expect(storage.removeItem('any-key')).resolves.toBeUndefined();
  });
});
