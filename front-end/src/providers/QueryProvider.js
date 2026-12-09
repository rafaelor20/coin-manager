import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import UserContext from '../contexts/UserContext';
import { ConnectivityProvider } from '../contexts/ConnectivityContext';
import { createAppQueryClient } from '../lib/queryClient';
import { isPersistableQuery } from '../lib/queryKeys';
import { defaultIndexedDbStorage } from '../lib/indexedDbStorage';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  createIndexedDbPersister,
  removeUserPersistedCache
} from '../lib/queryPersister';
import { getUserScope } from '../lib/userScope';

export default function QueryProvider({ children, storage = defaultIndexedDbStorage }) {
  const { userData } = useContext(UserContext);
  const userScope = getUserScope(userData);
  const previousScopeRef = useRef(userScope);

  const queryClient = useMemo(() => createAppQueryClient(), [userScope]);

  const persister = useMemo(
    () => createIndexedDbPersister({
      userScope,
      storage,
      maxAge: CACHE_MAX_AGE,
      buster: CACHE_BUSTER
    }),
    [userScope, storage]
  );

  const persistOptions = useMemo(
    () => ({
      persister,
      maxAge: CACHE_MAX_AGE,
      buster: CACHE_BUSTER,
      dehydrateOptions: {
        shouldDehydrateQuery: (query) => isPersistableQuery(query, userScope)
      }
    }),
    [persister, userScope]
  );

  useEffect(() => {
    if (storage && typeof storage.clearExpired === 'function') {
      storage.clearExpired(CACHE_MAX_AGE).catch(() => {});
    }
  }, [storage]);

  useEffect(() => {
    const previousScope = previousScopeRef.current;

    if (previousScope && previousScope !== userScope && !userScope) {
      removeUserPersistedCache(previousScope, storage).catch(() => {});
    }

    previousScopeRef.current = userScope;
  }, [userScope, storage]);

  useEffect(() => () => {
    queryClient.cancelQueries();
  }, [queryClient]);

  if (!userScope) {
    return (
      <QueryClientProvider key="anonymous" client={queryClient}>
        <ConnectivityProvider>
          {children}
        </ConnectivityProvider>
      </QueryClientProvider>
    );
  }

  return (
    <PersistQueryClientProvider
      key={userScope}
      client={queryClient}
      persistOptions={persistOptions}
    >
      <ConnectivityProvider>
        {children}
      </ConnectivityProvider>
    </PersistQueryClientProvider>
  );
}
