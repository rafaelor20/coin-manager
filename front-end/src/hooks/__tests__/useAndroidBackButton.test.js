import { render, cleanup } from '@testing-library/react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import useAndroidBackButton from '../useAndroidBackButton';

jest.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: jest.fn()
  }
}));

jest.mock('@capacitor/app', () => ({
  App: {
    addListener: jest.fn(),
    exitApp: jest.fn()
  }
}));

function TestHarness({ onNavigateBack, pathname }) {
  useAndroidBackButton({ onNavigateBack, pathname });
  return null;
}

describe('useAndroidBackButton', () => {
  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('does not register native backButton listener on web', () => {
    Capacitor.isNativePlatform.mockReturnValue(false);

    render(<TestHarness onNavigateBack={jest.fn()} pathname="/moneyIn" />);

    expect(CapacitorApp.addListener).not.toHaveBeenCalled();
  });

  it('navigates back on native platform when canGoBack is true and not on a root route', () => {
    const remove = jest.fn();
    let registeredCallback;
    Capacitor.isNativePlatform.mockReturnValue(true);
    CapacitorApp.addListener.mockImplementation((eventName, cb) => {
      registeredCallback = cb;
      return Promise.resolve({ remove });
    });

    const onNavigateBack = jest.fn();
    render(<TestHarness onNavigateBack={onNavigateBack} pathname="/moneyIn" />);

    expect(CapacitorApp.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));

    registeredCallback({ canGoBack: true });

    expect(onNavigateBack).toHaveBeenCalledTimes(1);
    expect(CapacitorApp.exitApp).not.toHaveBeenCalled();
  });

  it('exits app on native platform when on a root route or cannot go back', () => {
    let registeredCallback;
    Capacitor.isNativePlatform.mockReturnValue(true);
    CapacitorApp.addListener.mockImplementation((eventName, cb) => {
      registeredCallback = cb;
      return Promise.resolve({ remove: jest.fn() });
    });

    const onNavigateBack = jest.fn();
    render(<TestHarness onNavigateBack={onNavigateBack} pathname="/home" />);

    registeredCallback({ canGoBack: true });

    expect(onNavigateBack).not.toHaveBeenCalled();
    expect(CapacitorApp.exitApp).toHaveBeenCalledTimes(1);
  });

  it('removes listener on unmount', async () => {
    const remove = jest.fn();
    Capacitor.isNativePlatform.mockReturnValue(true);
    CapacitorApp.addListener.mockResolvedValue({ remove });

    const { unmount } = render(<TestHarness onNavigateBack={jest.fn()} pathname="/debt" />);
    unmount();

    await Promise.resolve();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
