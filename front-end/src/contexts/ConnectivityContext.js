import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onlineManager, useIsFetching, useQueryClient } from '@tanstack/react-query';
import { subscribeBackendReachability } from '../lib/connectivityEvents';

const RECONNECTED_BANNER_DURATION_MS = 4500;

const defaultConnectivityState = {
  isBrowserOnline: true,
  isBackendReachable: true,
  isOffline: false,
  wasReconnected: false,
  isSyncing: false,
  retryConnection: async() => {}
};

const ConnectivityContext = createContext(defaultConnectivityState);

function getInitialOnlineState() {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export function ConnectivityProvider({ children }) {
  const queryClient = useQueryClient();
  const activeFetches = useIsFetching();

  const [isBrowserOnline, setIsBrowserOnline] = useState(getInitialOnlineState);
  const [isBackendReachable, setIsBackendReachable] = useState(true);
  const [wasReconnected, setWasReconnected] = useState(false);

  const isOffline = !isBrowserOnline || !isBackendReachable;
  const previousOfflineRef = useRef(isOffline);
  const reconnectTimerRef = useRef(null);

  const scheduleReconnectBannerHide = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
    }
    setWasReconnected(true);
    reconnectTimerRef.current = setTimeout(() => {
      setWasReconnected(false);
    }, RECONNECTED_BANNER_DURATION_MS);
  }, []);

  const refreshActiveQueries = useCallback(async() => {
    if (!queryClient) {
      return;
    }

    await queryClient.refetchQueries({
      type: 'active'
    }).catch(() => {});
  }, [queryClient]);

  useEffect(() => {
    onlineManager.setOnline(isBrowserOnline);
  }, [isBrowserOnline]);

  useEffect(() => {
    const handleOnline = () => {
      setIsBrowserOnline(true);
      setIsBackendReachable(true);
      onlineManager.setOnline(true);
      refreshActiveQueries();
    };

    const handleOffline = () => {
      setIsBrowserOnline(false);
      onlineManager.setOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshActiveQueries]);

  useEffect(() => {
    const unsubscribe = subscribeBackendReachability((reachable) => {
      setIsBackendReachable(reachable);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (previousOfflineRef.current && !isOffline) {
      scheduleReconnectBannerHide();
    } else if (isOffline) {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      setWasReconnected(false);
    }

    previousOfflineRef.current = isOffline;
  }, [isOffline, scheduleReconnectBannerHide]);

  useEffect(() => {
    if (!isBrowserOnline || isBackendReachable) {
      return undefined;
    }

    const handleFocusRecovery = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      refreshActiveQueries();
    };

    window.addEventListener('focus', handleFocusRecovery);
    document.addEventListener('visibilitychange', handleFocusRecovery);

    return () => {
      window.removeEventListener('focus', handleFocusRecovery);
      document.removeEventListener('visibilitychange', handleFocusRecovery);
    };
  }, [isBrowserOnline, isBackendReachable, refreshActiveQueries]);

  useEffect(() => () => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
    }
  }, []);

  const retryConnection = useCallback(async() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsBrowserOnline(false);
      onlineManager.setOnline(false);
      return;
    }

    setIsBrowserOnline(true);
    onlineManager.setOnline(true);
    await refreshActiveQueries();
  }, [refreshActiveQueries]);

  const value = useMemo(() => ({
    isBrowserOnline,
    isBackendReachable,
    isOffline,
    wasReconnected,
    isSyncing: activeFetches > 0 && !isOffline,
    retryConnection
  }), [isBrowserOnline, isBackendReachable, isOffline, wasReconnected, activeFetches, retryConnection]);

  return (
    <ConnectivityContext.Provider value={value}>
      {children}
    </ConnectivityContext.Provider>
  );
}

export function useConnectivity() {
  return useContext(ConnectivityContext);
}

export default ConnectivityContext;
