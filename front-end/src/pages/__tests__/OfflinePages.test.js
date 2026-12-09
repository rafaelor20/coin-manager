import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import UserContext from '../../contexts/UserContext';
import { ConnectivityProvider } from '../../contexts/ConnectivityContext';
import { createAppQueryClient } from '../../lib/queryClient';
import { queryKeys } from '../../lib/queryKeys';
import Home from '../Home';
import ListCredits from '../Lists/ListCredits';
import ListDebts from '../Lists/ListDebts';
import CreditPayment from '../payment/creditPayment';
import DebtPayment from '../payment/debtPayment';
import * as transactionApi from '../../services/transactionApi';
import * as creditApi from '../../services/creditApi';
import * as debtApi from '../../services/debtApi';

jest.mock('../../services/transactionApi');
jest.mock('../../services/creditApi');
jest.mock('../../services/debtApi');

const userSession = {
  user: { id: 42, email: 'user@coinmanager.dev' },
  token: 'token-42'
};

function renderPage(element, { queryClient = createAppQueryClient(), initialEntries = ['/home'] } = {}) {
  return {
    queryClient,
    ...render(
      <UserContext.Provider value={{ userData: userSession, setUserData: jest.fn() }}>
        <QueryClientProvider client={queryClient}>
          <ConnectivityProvider>
            <MemoryRouter initialEntries={initialEntries}>
              {element}
            </MemoryRouter>
          </ConnectivityProvider>
        </QueryClientProvider>
      </UserContext.Provider>
    )
  };
}

describe('Offline resilience across application pages', () => {
  const originalOnLine = navigator.onLine;
  let toastErrorSpy;
  let toastWarningSpy;

  function setOnline(value) {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value
    });
    onlineManager.setOnline(value);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    setOnline(true);
    toastErrorSpy = jest.spyOn(toast, 'error').mockImplementation(() => {});
    toastWarningSpy = jest.spyOn(toast, 'warning').mockImplementation(() => {});
  });

  afterEach(() => {
    setOnline(originalOnLine);
    toastErrorSpy.mockRestore();
    toastWarningSpy.mockRestore();
  });

  test('Home displays cached dashboard data while offline without error toasts and refreshes on reconnect', async() => {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(queryKeys.transactions('user:42'), [
      { id: 1, amount: 1500, entity: 'Empresa', description: 'Salário em cache', createdAt: '2026-01-10T10:00:00Z' }
    ]);
    queryClient.setQueryData(queryKeys.credits('user:42'), [
      { id: 10, amount: 300, debtor: 'Ana' }
    ]);
    queryClient.setQueryData(queryKeys.debts('user:42'), [
      { id: 20, amount: 200, creditor: 'Banco' }
    ]);

    setOnline(false);

    transactionApi.getTransactions.mockResolvedValue([
      { id: 1, amount: 1500, entity: 'Empresa', description: 'Salário em cache', createdAt: '2026-01-10T10:00:00Z' },
      { id: 2, amount: -250, entity: 'Mercado', description: 'Compras atualizadas', createdAt: '2026-01-11T10:00:00Z' }
    ]);
    creditApi.getCredits.mockResolvedValue([{ id: 10, amount: 300, debtor: 'Ana' }]);
    debtApi.getDebts.mockResolvedValue([{ id: 20, amount: 200, creditor: 'Banco' }]);

    renderPage(<Home />, { queryClient });

    expect(screen.getByText('Salário em cache')).toBeInTheDocument();
    expect(screen.getByTestId('connectivity-banner')).toHaveTextContent(/offline/i);
    expect(toastErrorSpy).not.toHaveBeenCalled();

    // Reconnect and verify automatic refresh updates the UI
    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(screen.getByText('Compras atualizadas')).toBeInTheDocument();
    });
    expect(screen.getByTestId('connectivity-banner')).toHaveTextContent(/conexão restabelecida/i);
  });

  test('Home shows an unavailable state when offline and data was never cached', () => {
    setOnline(false);
    renderPage(<Home />);

    expect(screen.getByText(/dados indisponíveis offline/i)).toBeInTheDocument();
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });

  test('ListCredits and ListDebts show cached items offline and unavailable state when uncached', () => {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(queryKeys.credits('user:42'), [
      { id: 10, amount: 400, debtor: 'Carlos Cache', description: 'Equipamento' }
    ]);

    setOnline(false);

    const { unmount } = renderPage(<ListCredits />, { queryClient, initialEntries: ['/listCredits'] });
    expect(screen.getByText('Carlos Cache')).toBeInTheDocument();
    expect(toastErrorSpy).not.toHaveBeenCalled();
    unmount();

    // ListDebts has never been cached -> displays unavailable offline state
    renderPage(<ListDebts />, { queryClient, initialEntries: ['/listDebts'] });
    expect(screen.getByText(/dívidas indisponíveis offline/i)).toBeInTheDocument();
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });

  test('CreditPayment shows cached credit offline and blocks write submission honestly without faking success', () => {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(queryKeys.credits('user:42'), [
      { id: 99, amount: 500, debtor: 'Joana Offline', description: 'Empréstimo salvo' }
    ]);

    setOnline(false);

    renderPage(
      <Routes>
        <Route path="/creditPayment/:creditId" element={<CreditPayment />} />
      </Routes>,
      { queryClient, initialEntries: ['/creditPayment/99'] }
    );

    expect(screen.getByText('Joana Offline')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('0,00');
    fireEvent.change(input, { target: { value: '100' } });
    fireEvent.click(screen.getByText(/confirmar recebimento/i));

    expect(creditApi.payCredit).not.toHaveBeenCalled();
    expect(toastWarningSpy).toHaveBeenCalledWith(expect.stringMatching(/offline/i));
  });

  test('DebtPayment shows cached debt offline and blocks write submission honestly without faking success', () => {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(queryKeys.debts('user:42'), [
      { id: 77, amount: 850, creditor: 'Banco Offline', description: 'Parcela salva' }
    ]);

    setOnline(false);

    renderPage(
      <Routes>
        <Route path="/debtPayment/:debtId" element={<DebtPayment />} />
      </Routes>,
      { queryClient, initialEntries: ['/debtPayment/77'] }
    );

    expect(screen.getByText('Banco Offline')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('0,00');
    fireEvent.change(input, { target: { value: '200' } });
    fireEvent.click(screen.getByText(/confirmar pagamento/i));

    expect(debtApi.payDebt).not.toHaveBeenCalled();
    expect(toastWarningSpy).toHaveBeenCalledWith(expect.stringMatching(/offline/i));
  });

  test('Home handles non-network backend error gracefully when no cached data is available', async() => {
    setOnline(true);
    const queryClient = createAppQueryClient({
      queries: { retry: false }
    });
    transactionApi.getTransactions.mockRejectedValue({
      response: { status: 500 },
      message: 'Internal Server Error'
    });
    creditApi.getCredits.mockResolvedValue([]);
    debtApi.getDebts.mockResolvedValue([]);

    renderPage(<Home />, { queryClient });

    await waitFor(() => {
      expect(screen.getByText(/dados indisponíveis offline/i)).toBeInTheDocument();
    });
    expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringMatching(/erro ao buscar transações/i));
  });
});
