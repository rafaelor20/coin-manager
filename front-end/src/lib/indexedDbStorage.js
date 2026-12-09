export const DEFAULT_DB_NAME = 'coin-manager-query-cache';
export const DEFAULT_STORE_NAME = 'persisted-clients';
export const DEFAULT_DB_VERSION = 1;

function resolveIndexedDB(explicitImpl) {
  if (explicitImpl !== undefined) {
    return explicitImpl;
  }

  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }

  if (typeof indexedDB !== 'undefined') {
    return indexedDB;
  }

  return null;
}

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = (event) => resolve(event?.target?.result ?? request.result);
    request.onerror = (event) => reject(event?.target?.error || request.error || new Error('IndexedDB request failed'));
  });
}

export function createIndexedDbStorage({
  dbName = DEFAULT_DB_NAME,
  storeName = DEFAULT_STORE_NAME,
  version = DEFAULT_DB_VERSION,
  indexedDBImpl
} = {}) {
  let dbPromise = null;

  const getDatabase = () => {
    const idb = resolveIndexedDB(indexedDBImpl);
    if (!idb) {
      return Promise.resolve(null);
    }

    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const request = idb.open(dbName, version);

          request.onupgradeneeded = (event) => {
            const db = event?.target?.result ?? request.result;
            if (db && !db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          };

          request.onsuccess = (event) => {
            resolve(event?.target?.result ?? request.result);
          };

          request.onerror = () => {
            dbPromise = null;
            resolve(null);
          };
        } catch (error) {
          dbPromise = null;
          resolve(null);
        }
      });
    }

    return dbPromise;
  };

  const withStore = async(mode, operation, fallbackValue = undefined) => {
    const db = await getDatabase();
    if (!db) {
      return fallbackValue;
    }

    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      return await operation(store);
    } catch (error) {
      return fallbackValue;
    }
  };

  const getItem = async(key) => {
    const value = await withStore('readonly', (store) => promisifyRequest(store.get(key)), null);
    return value === undefined ? null : value;
  };

  const setItem = async(key, value) => {
    await withStore('readwrite', (store) => promisifyRequest(store.put(value, key)));
  };

  const removeItem = async(key) => {
    await withStore('readwrite', (store) => promisifyRequest(store.delete(key)));
  };

  const getAllKeys = async() => {
    const keys = await withStore('readonly', (store) => promisifyRequest(store.getAllKeys()), []);
    return Array.isArray(keys) ? keys : [];
  };

  const clearExpired = async(maxAge, now = Date.now()) => {
    const keys = await getAllKeys();
    await Promise.all(
      keys.map(async(key) => {
        const entry = await getItem(key);
        if (entry && typeof entry.timestamp === 'number' && now - entry.timestamp > maxAge) {
          await removeItem(key);
        }
      })
    );
  };

  const clearAll = async() => {
    await withStore('readwrite', (store) => promisifyRequest(store.clear()));
  };

  return {
    getItem,
    setItem,
    removeItem,
    getAllKeys,
    clearExpired,
    clearAll
  };
}

export const defaultIndexedDbStorage = createIndexedDbStorage();
