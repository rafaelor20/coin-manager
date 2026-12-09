import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import UserContext from '../../../contexts/UserContext';
import { createAppQueryClient } from '../../../lib/queryClient';
import { queryKeys } from '../../../lib/queryKeys';
import getTransactions from '../getTransactions';
import getCredits from '../getCredits';
import getCreditById from '../getCreditById';
import getDebts from '../getDebts';
import getDebtById from '../getDebtById';
import saveTransaction from '../saveTransaction';
import saveCredit from '../saveCredit';
import payCredit from '../payCredit';
import saveDebt from '../saveDebt';
import payDebt from '../payDebt';

import * as transactionApi from '../../../services/transactionApi';
import * as creditApi from '../../../services/creditApi';
import * as debtApi from '../../../services/debtApi';

jest.mock('../../../services/transactionApi');
jest.mock('../../../services/creditApi');
jest.mock('../../../services/debtApi');

const userSession = {
  user: { id: 7, email: 'tester@coin.app' },
  token: 'jwt-token-7'
};

function renderWithProviders(ui, queryClient = createAppQueryClient()) {
  return {
    queryClient,
    ...render(
      <UserContext.Provider value={{ userData: userSession, setUserData: jest.fn() }}>
        <QueryClientProvider client={queryClient}>
          {ui}
        </QueryClientProvider>
      </UserContext.Provider>
    )
  };
}

describe('TanStack Query API hooks and cache invalidation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onlineManager.setOnline(true);
  });

  test('getTransactions fetches data once and avoids duplicate HTTP calls while cache is fresh', async() => {
    transactionApi.getTransactions.mockResolvedValue([
      { id: 1, amount: 500, description: 'Salário' }
    ]);

    function Probe() {
      const { transactions } = getTransactions();
      return <div data-testid="tx">{transactions ? transactions.length : 'none'}</div>;
    }

    const queryClient = createAppQueryClient();
    const { rerender } = renderWithProviders(
      <>
        <Probe />
        <Probe />
      </>,
      queryClient
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('tx')[0]).toHaveTextContent('1');
    });

    // Two simultaneous consumers share a single HTTP call
    expect(transactionApi.getTransactions).toHaveBeenCalledTimes(1);
    expect(transactionApi.getTransactions).toHaveBeenCalledWith('jwt-token-7');

    // Re-rendering does not trigger duplicate fetch within staleTime
    rerender(
      <UserContext.Provider value={{ userData: userSession, setUserData: jest.fn() }}>
        <QueryClientProvider client={queryClient}>
          <Probe />
        </QueryClientProvider>
      </UserContext.Provider>
    );

    expect(transactionApi.getTransactions).toHaveBeenCalledTimes(1);
  });

  test('saveTransaction invalidates transactions cache after mutation succeeds', async() => {
    transactionApi.getTransactions
      .mockResolvedValueOnce([{ id: 1, amount: 100, description: 'Inicial' }])
      .mockResolvedValueOnce([
        { id: 1, amount: 100, description: 'Inicial' },
        { id: 2, amount: 200, description: 'Bônus' }
      ]);
    transactionApi.storeTransaction.mockResolvedValue({ id: 2, amount: 200, description: 'Bônus' });

    function Probe() {
      const { transactions } = getTransactions();
      const { saveTransaction: mutate } = saveTransaction();
      return (
        <div>
          <span data-testid="count">{transactions ? transactions.length : 0}</span>
          <button onClick={() => mutate({ amount: 200, description: 'Bônus', entity: 'Empresa' })}>
            Salvar
          </button>
        </div>
      );
    }

    renderWithProviders(<Probe />);

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByText('Salvar'));

    await waitFor(() => {
      expect(screen.getByTestId('count')).toHaveTextContent('2');
    });
    expect(transactionApi.storeTransaction).toHaveBeenCalledWith(
      { amount: 200, description: 'Bônus', entity: 'Empresa' },
      'jwt-token-7'
    );
  });

  test('payCredit invalidates credits, credit detail, and transactions caches', async() => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
    creditApi.payCredit.mockResolvedValue({ Credit: { id: 12 }, Transaction: { id: 99 } });

    function Probe() {
      const { payCredit: mutate } = payCredit();
      return (
        <button onClick={() => mutate(12, { amount: 50 })}>
          Pagar Credito
        </button>
      );
    }

    renderWithProviders(<Probe />, queryClient);
    fireEvent.click(screen.getByText('Pagar Credito'));

    await waitFor(() => {
      expect(creditApi.payCredit).toHaveBeenCalledWith(12, { amount: 50 }, 'jwt-token-7');
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.credits('user:7') });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.creditById('user:7', 12) });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.transactions('user:7') });
    });
  });

  test('payDebt invalidates debts, debt detail, and transactions caches', async() => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
    debtApi.payDebt.mockResolvedValue({ Debt: { id: 33 }, Transaction: { id: 100 } });

    function Probe() {
      const { payDebt: mutate } = payDebt();
      return (
        <button onClick={() => mutate(33, { amount: 80 })}>
          Pagar Divida
        </button>
      );
    }

    renderWithProviders(<Probe />, queryClient);
    fireEvent.click(screen.getByText('Pagar Divida'));

    await waitFor(() => {
      expect(debtApi.payDebt).toHaveBeenCalledWith(33, { amount: 80 }, 'jwt-token-7');
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.debts('user:7') });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.debtById('user:7', 33) });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.transactions('user:7') });
    });
  });

  test('saveCredit and saveDebt invalidate their respective lists', async() => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
    creditApi.storeCredit.mockResolvedValue({ id: 5 });
    debtApi.storeDebt.mockResolvedValue({ id: 6 });

    function Probe() {
      const { saveCredit: mutateCredit } = saveCredit();
      const { saveDebt: mutateDebt } = saveDebt();
      return (
        <div>
          <button onClick={() => mutateCredit({ amount: 100, debtor: 'João' })}>Salvar Credito</button>
          <button onClick={() => mutateDebt({ amount: 200, creditor: 'Banco' })}>Salvar Divida</button>
        </div>
      );
    }

    renderWithProviders(<Probe />, queryClient);
    fireEvent.click(screen.getByText('Salvar Credito'));
    fireEvent.click(screen.getByText('Salvar Divida'));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.credits('user:7') });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.debts('user:7') });
    });
  });

  test('getCreditById and getDebtById fall back to cached list items when offline', async() => {
    const queryClient = createAppQueryClient();
    queryClient.setQueryData(queryKeys.credits('user:7'), [
      { id: 10, debtor: 'Maria', amount: 300, description: 'Notebook' }
    ]);
    queryClient.setQueryData(queryKeys.debts('user:7'), [
      { id: 20, creditor: 'Cartão', amount: 450, description: 'Fatura' }
    ]);

    onlineManager.setOnline(false);

    function Probe() {
      const { credit } = getCreditById('10');
      const { debt } = getDebtById('20');
      const { credits } = getCredits();
      const { debts } = getDebts();
      return (
        <div>
          <span data-testid="credit-debtor">{credit?.debtor || 'missing'}</span>
          <span data-testid="debt-creditor">{debt?.creditor || 'missing'}</span>
          <span data-testid="credits-count">{credits?.length || 0}</span>
          <span data-testid="debts-count">{debts?.length || 0}</span>
        </div>
      );
    }

    renderWithProviders(<Probe />, queryClient);

    expect(screen.getByTestId('credit-debtor')).toHaveTextContent('Maria');
    expect(screen.getByTestId('debt-creditor')).toHaveTextContent('Cartão');
    expect(screen.getByTestId('credits-count')).toHaveTextContent('1');
    expect(screen.getByTestId('debts-count')).toHaveTextContent('1');
    expect(creditApi.getCreditById).not.toHaveBeenCalled();
    expect(debtApi.getDebtById).not.toHaveBeenCalled();
  });
});
