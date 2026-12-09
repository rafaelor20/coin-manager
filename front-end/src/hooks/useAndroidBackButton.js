import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

const ROOT_ROUTES = new Set(['/', '/sign-in', '/home']);

export default function useAndroidBackButton({ onNavigateBack, pathname }) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return undefined;
    }

    let listenerHandle;
    let isCancelled = false;

    CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack && !ROOT_ROUTES.has(pathname)) {
        onNavigateBack();
      } else {
        CapacitorApp.exitApp();
      }
    }).then((handle) => {
      if (isCancelled) {
        if (handle && typeof handle.remove === 'function') {
          handle.remove();
        }
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      isCancelled = true;
      if (listenerHandle && typeof listenerHandle.remove === 'function') {
        listenerHandle.remove();
      }
    };
  }, [onNavigateBack, pathname]);
}
