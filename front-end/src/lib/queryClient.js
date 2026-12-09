import { QueryClient, onlineManager } from '@tanstack/react-query';

export const DEFAULT_STALE_TIME = 1000 * 60 * 5; // 5 minutes
export const DEFAULT_CACHE_TIME = 1000 * 60 * 60 * 24; // 24 hours
export const MAX_QUERY_RETRIES = 2;

const UNAVAILABLE_HTTP_STATUSES = [502, 503, 504];

export function isNetworkError(error) {
  if (!error) {
    return false;
  }

  if (error.code === 'ERR_CANCELED') {
    return false;
  }

  if (error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED') {
    return true;
  }

  const status = error.response?.status;
  if (UNAVAILABLE_HTTP_STATUSES.includes(status)) {
    return true;
  }

  if (!error.response) {
    if (error.isAxiosError) {
      return true;
    }

    const message = String(error.message || '');
    if (/network|failed to fetch|timeout|connection/i.test(message)) {
      return true;
    }
  }

  return false;
}

export function shouldRetryQuery(failureCount, error) {
  if (!onlineManager.isOnline()) {
    return false;
  }

  if (failureCount >= MAX_QUERY_RETRIES) {
    return false;
  }

  const status = error?.response?.status;
  if (status && status >= 400 && status < 500) {
    return false;
  }

  return true;
}

export function getRetryDelay(attemptIndex) {
  return Math.min(1000 * 2 ** attemptIndex, 8000);
}

export function createAppQueryClient(overrides = {}) {
  const { queries: queryOverrides = {}, mutations: mutationOverrides = {}, ...rest } = overrides;

  return new QueryClient({
    ...rest,
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME,
        cacheTime: DEFAULT_CACHE_TIME,
        retry: shouldRetryQuery,
        retryDelay: getRetryDelay,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        refetchOnMount: true,
        networkMode: 'online',
        ...queryOverrides
      },
      mutations: {
        retry: false,
        networkMode: 'online',
        ...mutationOverrides
      }
    }
  });
}
