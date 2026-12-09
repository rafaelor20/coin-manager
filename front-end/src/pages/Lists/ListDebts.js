import React, { useEffect, useMemo } from 'react';
import { toast } from 'react-toastify';
import getDebts from '../../hooks/api/getDebts';
import { useConnectivity } from '../../contexts/ConnectivityContext';
import { isNetworkError } from '../../lib/queryClient';

import {
  Container,
  Main,
  Content,
  SummaryBanner,
  SummaryInfo,
  SummaryLabel,
  CurrentAmount,
  SummaryCount
} from '../../components/Lists/styles';

import Page from '../../components/Page';
import DebtContainer from '../../components/Lists/DebtHistory';
import Header from '../../components/Header';
import OfflineUnavailableState from '../../components/OfflineUnavailableState';

export default function ListDebts() {
  const {
    debts: rawDebts,
    getDebtsError,
    isError: isDebtsError,
    refetchDebts
  } = getDebts();
  const { isOffline, retryConnection } = useConnectivity();

  const hasDebtsData = Array.isArray(rawDebts);
  const debts = useMemo(
    () => (hasDebtsData ? rawDebts : []),
    [hasDebtsData, rawDebts]
  );

  useEffect(() => {
    if (
      isDebtsError &&
      !hasDebtsData &&
      !isOffline &&
      !isNetworkError(getDebtsError)
    ) {
      toast.error('Erro ao buscar lista de dívidas pendentes.');
    }
  }, [isDebtsError, hasDebtsData, isOffline, getDebtsError]);

  const currentAmount = useMemo(
    () => debts.reduce((total, debt) => total + (Number(debt.amount) || 0), 0),
    [debts]
  );

  const formatCurrency = (val) => {
    const num = Number(val) || 0;
    return `R$ ${num.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  };

  const isUnavailableOffline = !hasDebtsData && (isOffline || isDebtsError);

  return (
    <Page>
      <Container>
        <Header
          text="Dívidas Pendentes"
          subtitle="Gerencie seus débitos a pagar e realize amortizações parciais ou totais"
          to="/home"
        />
        <Main>
          <Content>
            <SummaryBanner type="debt">
              <SummaryInfo>
                <SummaryLabel>Total a Pagar</SummaryLabel>
                <CurrentAmount type="debt">
                  {formatCurrency(currentAmount)}
                </CurrentAmount>
              </SummaryInfo>
              <SummaryCount>
                {debts.length} dívida(s) cadastrada(s)
              </SummaryCount>
            </SummaryBanner>

            {isUnavailableOffline ? (
              <OfflineUnavailableState
                title="Dívidas indisponíveis offline"
                description="Esta lista ainda não foi carregada localmente. Restabeleça a conexão para visualizar suas dívidas pendentes."
                onRetry={() => {
                  retryConnection();
                  refetchDebts();
                }}
              />
            ) : (
              <DebtContainer debts={debts} />
            )}
          </Content>
        </Main>
      </Container>
    </Page>
  );
}
