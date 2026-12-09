import React, { useEffect, useMemo } from 'react';
import { toast } from 'react-toastify';
import styled from 'styled-components';

import getTransactions from '../../hooks/api/getTransactions';
import getCredits from '../../hooks/api/getCredits';
import getDebts from '../../hooks/api/getDebts';
import { useConnectivity } from '../../contexts/ConnectivityContext';
import { isNetworkError } from '../../lib/queryClient';

import Page from '../../components/Page';
import StatCards from '../../components/Home/StatCards';
import QuickActions from '../../components/Home/QuickActions';
import TransactionHistory from '../../components/Home/TransactionHistory';
import OfflineUnavailableState from '../../components/OfflineUnavailableState';

export default function Home() {
  const {
    transactions: rawTransactions,
    getTransactionsError,
    isError: isTransactionsError,
    refetchTransactions
  } = getTransactions();
  const { credits: rawCredits } = getCredits();
  const { debts: rawDebts } = getDebts();
  const { isOffline, isSyncing, retryConnection } = useConnectivity();

  const hasTransactionsData = Array.isArray(rawTransactions);
  const transactions = useMemo(
    () => (hasTransactionsData ? rawTransactions : []),
    [hasTransactionsData, rawTransactions]
  );

  useEffect(() => {
    if (
      isTransactionsError &&
      !hasTransactionsData &&
      !isOffline &&
      !isNetworkError(getTransactionsError)
    ) {
      toast.error('Erro ao buscar transações: ' + (getTransactionsError?.message || ''));
    }
  }, [isTransactionsError, hasTransactionsData, isOffline, getTransactionsError]);

  const { currentAmount, totalIncome, totalExpense } = useMemo(() => {
    const sum = transactions.reduce((total, t) => total + (Number(t.amount) || 0), 0);
    const inc = transactions
      .filter((t) => Number(t.amount) > 0)
      .reduce((total, t) => total + Number(t.amount), 0);
    const exp = transactions
      .filter((t) => Number(t.amount) < 0)
      .reduce((total, t) => total + Math.abs(Number(t.amount)), 0);

    return {
      currentAmount: sum,
      totalIncome: inc,
      totalExpense: exp
    };
  }, [transactions]);

  const totalCredits = useMemo(() => {
    if (!Array.isArray(rawCredits)) {
      return 0;
    }
    return rawCredits.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  }, [rawCredits]);

  const totalDebts = useMemo(() => {
    if (!Array.isArray(rawDebts)) {
      return 0;
    }
    return rawDebts.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
  }, [rawDebts]);

  const isUnavailableOffline = !hasTransactionsData && (isOffline || isTransactionsError);

  return (
    <Page>
      <DashboardContainer>
        {/* Top Financial Stats */}
        <StatCards
          currentAmount={currentAmount}
          totalIncome={totalIncome}
          totalExpense={totalExpense}
          totalCredits={totalCredits}
          totalDebts={totalDebts}
          isOffline={isOffline}
          isSyncing={isSyncing}
        />

        {/* Quick Action Navigation Grid */}
        <QuickActions />

        {/* Main Content: Transactions Feed */}
        <MainSection>
          {isUnavailableOffline ? (
            <OfflineUnavailableState
              title="Dados indisponíveis offline"
              description="Seu extrato ainda não foi carregado neste dispositivo. Assim que a conexão com o servidor retornar, as movimentações serão exibidas automaticamente."
              onRetry={() => {
                retryConnection();
                refetchTransactions();
              }}
            />
          ) : (
            <TransactionHistory transactions={transactions} />
          )}
        </MainSection>
      </DashboardContainer>
    </Page>
  );
}

const DashboardContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1.75rem;
  width: 100%;
`;

const MainSection = styled.section`
  display: flex;
  flex-direction: column;
  width: 100%;
`;
