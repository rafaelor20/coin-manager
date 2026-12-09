import { onlineManager } from '@tanstack/react-query';
import {
  createAppQueryClient,
  DEFAULT_CACHE_TIME,
  DEFAULT_STALE_TIME,
  isNetworkError,
  shouldRetryQuery
} from '../queryClient';
import { getUserScope } from '../userScope';
import { isPersistableQuery, queryKeys } from '../queryKeys';

describe('QueryClient configuration and helpers', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  test('initializes QueryClient with expected cacheTime, staleTime, and offline-friendly defaults', () => {
    const client = createAppQueryClient();
    const defaults = client.getDefaultOptions();

    expect(defaults.queries.staleTime).toBe(DEFAULT_STALE_TIME);
    expect(defaults.queries.cacheTime).toBe(DEFAULT_CACHE_TIME);
    expect(defaults.queries.refetchOnReconnect).toBe(true);
    expect(defaults.queries.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries.networkMode).toBe('online');
    expect(defaults.mutations.retry).toBe(false);
  });

  test('identifies network and gateway unavailability errors accurately', () => {
    expect(isNetworkError({ code: 'ERR_NETWORK', message: 'Network Error', isAxiosError: true })).toBe(true);
    expect(isNetworkError({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded', isAxiosError: true })).toBe(true);
    expect(isNetworkError({ message: 'Network Error', isAxiosError: true })).toBe(true);
    expect(isNetworkError({ response: { status: 503 } })).toBe(true);
    expect(isNetworkError({ response: { status: 502 } })).toBe(true);
    expect(isNetworkError({ response: { status: 504 } })).toBe(true);

    expect(isNetworkError({ response: { status: 401 } })).toBe(false);
    expect(isNetworkError({ response: { status: 404 } })).toBe(false);
    expect(isNetworkError({ response: { status: 400 } })).toBe(false);
    expect(isNetworkError({ code: 'ERR_CANCELED', message: 'canceled' })).toBe(false);
  });

  test('applies retry policy for transient errors and avoids retries offline or on 4xx errors', () => {
    const networkErr = { code: 'ERR_NETWORK', isAxiosError: true };
    const serverErr = { response: { status: 503 } };
    const authErr = { response: { status: 401 } };
    const notFoundErr = { response: { status: 404 } };

    onlineManager.setOnline(true);
    expect(shouldRetryQuery(0, networkErr)).toBe(true);
    expect(shouldRetryQuery(1, serverErr)).toBe(true);
    expect(shouldRetryQuery(2, networkErr)).toBe(false);
    expect(shouldRetryQuery(0, authErr)).toBe(false);
    expect(shouldRetryQuery(0, notFoundErr)).toBe(false);

    onlineManager.setOnline(false);
    expect(shouldRetryQuery(0, networkErr)).toBe(false);
  });

  test('derives isolated user scopes without exposing raw JWT tokens', () => {
    expect(getUserScope(null)).toBeNull();
    expect(getUserScope({})).toBeNull();
    expect(getUserScope({ user: { id: 10, email: 'alice@example.com' }, token: 'secret-jwt-token' })).toBe('user:10');
    expect(getUserScope({ email: 'Bob@Example.com', token: 'secret-jwt-token' })).toBe('email:bob@example.com');

    const fallbackScope = getUserScope({ token: 'super-secret-jwt-value' });
    expect(fallbackScope).toMatch(/^session:/);
    expect(fallbackScope).not.toContain('super-secret-jwt-value');
  });

  test('allows persistence only for successful, user-scoped domain queries', () => {
    const scopeA = 'user:1';
    const scopeB = 'user:2';

    expect(isPersistableQuery({
      queryKey: queryKeys.transactions(scopeA),
      state: { status: 'success' }
    }, scopeA)).toBe(true);

    expect(isPersistableQuery({
      queryKey: queryKeys.creditById(scopeA, 5),
      state: { status: 'success' }
    }, scopeA)).toBe(true);

    expect(isPersistableQuery({
      queryKey: queryKeys.debts(scopeA),
      state: { status: 'error' }
    }, scopeA)).toBe(false);

    expect(isPersistableQuery({
      queryKey: queryKeys.transactions(scopeB),
      state: { status: 'success' }
    }, scopeA)).toBe(false);

    expect(isPersistableQuery({
      queryKey: ['coin-manager', scopeA, 'auth'],
      state: { status: 'success' }
    }, scopeA)).toBe(false);
  });
});
