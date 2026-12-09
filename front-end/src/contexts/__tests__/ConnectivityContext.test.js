import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import { QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query';
import { createAppQueryClient } from '../../lib/queryClient';
import { ConnectivityProvider, useConnectivity } from '../ConnectivityContext';
import { emitBackendReachability } from '../../lib/connectivityEvents';

function ConnectivityProbe({ fetcher }) {
  const { isOffline, isBrowserOnline, isBackendReachable, wasReconnected } = useConnectivity();
  const query = useQuery(['coin-manager', 'user:1', 'transactions'], fetcher);

  return (
    <div>
      <span data-testid="offline">{String(isOffline)}</span>
      <span data-testid="browser-online">{String(isBrowserOnline)}</span>
      <span data-testid="backend-reachable">{String(isBackendReachable)}</span>
      <span data-testid="reconnected">{String(wasReconnected)}</span>
      <span data-testid="data">{query.data ? query.data.label : 'empty'}</span>
    </div>
  );
}

describe('ConnectivityContext', () => {
  const originalOnLine = navigator.onLine;

  function setNavigatorOnLine(value) {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value
    });
  }

  afterEach(() => {
    setNavigatorOnLine(originalOnLine);
    onlineManager.setOnline(true);
  });

  test('detects browser offline and online events and automatically refetches active queries on reconnect', async() => {
    setNavigatorOnLine(true);
    const queryClient = createAppQueryClient();
    const fetcher = jest.fn()
      .mockResolvedValueOnce({ label: 'initial-data' })
      .mockResolvedValueOnce({ label: 'refreshed-data' });

    render(
      <QueryClientProvider client={queryClient}>
        <ConnectivityProvider>
          <ConnectivityProbe fetcher={fetcher} />
        </ConnectivityProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('data')).toHaveTextContent('initial-data');
    });
    expect(screen.getByTestId('offline')).toHaveTextContent('false');

    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });

    expect(screen.getByTestId('offline')).toHaveTextContent('true');
    expect(screen.getByTestId('browser-online')).toHaveTextContent('false');
    expect(onlineManager.isOnline()).toBe(false);
    expect(screen.getByTestId('data')).toHaveTextContent('initial-data');

    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
    });

    expect(screen.getByTestId('offline')).toHaveTextContent('false');
    expect(screen.getByTestId('reconnected')).toHaveTextContent('true');
    expect(onlineManager.isOnline()).toBe(true);

    await waitFor(() => {
      expect(screen.getByTestId('data')).toHaveTextContent('refreshed-data');
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test('marks app offline when real HTTP requests fail even if navigator.onLine is true', async() => {
    setNavigatorOnLine(true);
    const queryClient = createAppQueryClient();
    const fetcher = jest.fn().mockResolvedValue({ label: 'cached-data' });

    render(
      <QueryClientProvider client={queryClient}>
        <ConnectivityProvider>
          <ConnectivityProbe fetcher={fetcher} />
        </ConnectivityProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('data')).toHaveTextContent('cached-data');
    });

    act(() => {
      emitBackendReachability(false);
    });

    expect(screen.getByTestId('browser-online')).toHaveTextContent('true');
    expect(screen.getByTestId('backend-reachable')).toHaveTextContent('false');
    expect(screen.getByTestId('offline')).toHaveTextContent('true');

    act(() => {
      emitBackendReachability(true);
    });

    expect(screen.getByTestId('backend-reachable')).toHaveTextContent('true');
    expect(screen.getByTestId('offline')).toHaveTextContent('false');
    expect(screen.getByTestId('reconnected')).toHaveTextContent('true');
  });
});
