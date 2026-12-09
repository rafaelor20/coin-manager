import React, { useContext } from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { useQuery, onlineManager } from '@tanstack/react-query';
import UserContext from '../../contexts/UserContext';
import QueryProvider from '../QueryProvider';
import { queryKeys } from '../../lib/queryKeys';
import { getUserScope } from '../../lib/userScope';
import { CACHE_BUSTER, getCacheStorageKey } from '../../lib/queryPersister';

function createInMemoryStorage() {
  const map = new Map();
  return {
    getItem: jest.fn(async(key) => (map.has(key) ? map.get(key) : null)),
    setItem: jest.fn(async(key, value) => {
      map.set(key, value);
    }),
    removeItem: jest.fn(async(key) => {
      map.delete(key);
    }),
    clearExpired: jest.fn(async() => {}),
    _map: map
  };
}

function TransactionsConsumer({ fetcher }) {
  const { userData } = useContext(UserContext);
  const scope = getUserScope(userData);
  const query = useQuery(
    queryKeys.transactions(scope),
    () => fetcher(userData.token),
    { enabled: Boolean(userData?.token) }
  );

  if (query.data) {
    return <div data-testid="tx-list">{query.data.map((t) => t.description).join(',')}</div>;
  }

  return <div data-testid="tx-status">{query.status}</div>;
}

describe('QueryProvider persistence and user isolation', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true
    });
  });

  test('persists authenticated queries and restores them after reload while offline', async() => {
    const storage = createInMemoryStorage();
    const userA = { user: { id: 1, email: 'a@test.com' }, token: 'token-a' };
    const fetcher = jest.fn().mockResolvedValue([{ id: 1, description: 'Freela' }]);

    const { unmount } = render(
      <UserContext.Provider value={{ userData: userA, setUserData: jest.fn() }}>
        <QueryProvider storage={storage}>
          <TransactionsConsumer fetcher={fetcher} />
        </QueryProvider>
      </UserContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('tx-list')).toHaveTextContent('Freela');
    });

    // Wait for throttled persistence to write to storage
    await waitFor(() => {
      expect(storage.setItem).toHaveBeenCalledWith(
        getCacheStorageKey('user:1'),
        expect.objectContaining({ buster: CACHE_BUSTER })
      );
    }, { timeout: 3000 });

    unmount();

    // Simulate reload while completely offline
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false
    });
    onlineManager.setOnline(false);

    const offlineFetcher = jest.fn().mockRejectedValue(new Error('Network Error'));

    render(
      <UserContext.Provider value={{ userData: userA, setUserData: jest.fn() }}>
        <QueryProvider storage={storage}>
          <TransactionsConsumer fetcher={offlineFetcher} />
        </QueryProvider>
      </UserContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('tx-list')).toHaveTextContent('Freela');
    });
    expect(offlineFetcher).not.toHaveBeenCalled();
  });

  test('isolates in-memory and persisted cache when switching users or logging out', async() => {
    const storage = createInMemoryStorage();
    const userA = { user: { id: 1, email: 'a@test.com' }, token: 'token-a' };
    const userB = { user: { id: 2, email: 'b@test.com' }, token: 'token-b' };

    const fetcher = jest.fn(async(token) => {
      if (token === 'token-a') return [{ id: 1, description: 'Dados Usuario A' }];
      return [{ id: 2, description: 'Dados Usuario B' }];
    });

    const { rerender } = render(
      <UserContext.Provider value={{ userData: userA, setUserData: jest.fn() }}>
        <QueryProvider storage={storage}>
          <TransactionsConsumer fetcher={fetcher} />
        </QueryProvider>
      </UserContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('tx-list')).toHaveTextContent('Dados Usuario A');
    });

    await waitFor(() => {
      expect(storage._map.has(getCacheStorageKey('user:1'))).toBe(true);
    }, { timeout: 3000 });

    // Logout user A -> clears user A persisted cache
    await act(async() => {
      rerender(
        <UserContext.Provider value={{ userData: {}, setUserData: jest.fn() }}>
          <QueryProvider storage={storage}>
            <TransactionsConsumer fetcher={fetcher} />
          </QueryProvider>
        </UserContext.Provider>
      );
    });

    await waitFor(() => {
      expect(storage.removeItem).toHaveBeenCalledWith(getCacheStorageKey('user:1'));
    });

    // Login user B -> never sees user A's data
    await act(async() => {
      rerender(
        <UserContext.Provider value={{ userData: userB, setUserData: jest.fn() }}>
          <QueryProvider storage={storage}>
            <TransactionsConsumer fetcher={fetcher} />
          </QueryProvider>
        </UserContext.Provider>
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('tx-list')).toHaveTextContent('Dados Usuario B');
    });
    expect(screen.queryByText(/Dados Usuario A/)).not.toBeInTheDocument();
  });
});
