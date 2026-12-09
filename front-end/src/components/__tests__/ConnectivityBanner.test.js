import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ConnectivityContext from '../../contexts/ConnectivityContext';
import ConnectivityBanner from '../ConnectivityBanner';

function renderBanner(contextOverrides = {}) {
  const retryConnection = jest.fn();
  const value = {
    isBrowserOnline: true,
    isBackendReachable: true,
    isOffline: false,
    wasReconnected: false,
    isSyncing: false,
    retryConnection,
    ...contextOverrides
  };

  render(
    <ConnectivityContext.Provider value={value}>
      <ConnectivityBanner />
    </ConnectivityContext.Provider>
  );

  return { retryConnection };
}

describe('ConnectivityBanner', () => {
  test('renders nothing when online and not recently reconnected', () => {
    const { container } = render(
      <ConnectivityContext.Provider
        value={{
          isBrowserOnline: true,
          isBackendReachable: true,
          isOffline: false,
          wasReconnected: false,
          isSyncing: false,
          retryConnection: jest.fn()
        }}
      >
        <ConnectivityBanner />
      </ConnectivityContext.Provider>
    );

    expect(container.firstChild).toBeNull();
  });

  test('renders offline indicator and triggers retry when requested', () => {
    const { retryConnection } = renderBanner({
      isBrowserOnline: false,
      isOffline: true
    });

    expect(screen.getByRole('status')).toHaveTextContent(/offline/i);
    expect(screen.getByRole('status')).toHaveTextContent(/últimos dados salvos/i);

    fireEvent.click(screen.getByRole('button', { name: /tentar reconectar/i }));
    expect(retryConnection).toHaveBeenCalledTimes(1);
  });

  test('renders server unavailable message when browser is online but backend is unreachable', () => {
    renderBanner({
      isBrowserOnline: true,
      isBackendReachable: false,
      isOffline: true
    });

    expect(screen.getByRole('status')).toHaveTextContent(/sem conexão com o servidor/i);
  });

  test('renders discreet reconnection feedback while syncing and after sync', () => {
    const { rerender } = render(
      <ConnectivityContext.Provider
        value={{
          isBrowserOnline: true,
          isBackendReachable: true,
          isOffline: false,
          wasReconnected: true,
          isSyncing: true,
          retryConnection: jest.fn()
        }}
      >
        <ConnectivityBanner />
      </ConnectivityContext.Provider>
    );

    expect(screen.getByRole('status')).toHaveTextContent(/conexão restabelecida/i);
    expect(screen.getByRole('status')).toHaveTextContent(/atualizando dados/i);

    rerender(
      <ConnectivityContext.Provider
        value={{
          isBrowserOnline: true,
          isBackendReachable: true,
          isOffline: false,
          wasReconnected: true,
          isSyncing: false,
          retryConnection: jest.fn()
        }}
      >
        <ConnectivityBanner />
      </ConnectivityContext.Provider>
    );

    expect(screen.getByRole('status')).toHaveTextContent(/dados atualizados/i);
  });
});
