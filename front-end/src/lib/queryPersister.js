import { defaultIndexedDbStorage } from './indexedDbStorage';
import { DEFAULT_CACHE_TIME } from './queryClient';

export const CACHE_MAX_AGE = DEFAULT_CACHE_TIME;
export const CACHE_BUSTER = 'v1';

export function getCacheStorageKey(userScope) {
  return `coin-manager-cache:${userScope}`;
}

export function createIndexedDbPersister({
  userScope,
  storage = defaultIndexedDbStorage,
  maxAge = CACHE_MAX_AGE,
  buster = CACHE_BUSTER
} = {}) {
  if (!userScope) {
    return {
      persistClient: async() => {},
      restoreClient: async() => undefined,
      removeClient: async() => {}
    };
  }

  const storageKey = getCacheStorageKey(userScope);

  return {
    persistClient: async(persistedClient) => {
      if (!persistedClient) {
        return;
      }

      await storage.setItem(storageKey, {
        ...persistedClient,
        buster: persistedClient.buster || buster
      });
    },

    restoreClient: async() => {
      const persistedClient = await storage.getItem(storageKey);
      if (!persistedClient) {
        return undefined;
      }

      const isExpired =
        typeof persistedClient.timestamp === 'number' &&
        Date.now() - persistedClient.timestamp > maxAge;

      const isBusterMismatch =
        persistedClient.buster && buster && persistedClient.buster !== buster;

      if (isExpired || isBusterMismatch) {
        await storage.removeItem(storageKey);
        return undefined;
      }

      return persistedClient;
    },

    removeClient: async() => {
      await storage.removeItem(storageKey);
    }
  };
}

export async function removeUserPersistedCache(userScope, storage = defaultIndexedDbStorage) {
  if (!userScope) {
    return;
  }

  await storage.removeItem(getCacheStorageKey(userScope));
}
