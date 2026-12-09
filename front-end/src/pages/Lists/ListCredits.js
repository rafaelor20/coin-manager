import React, { useEffect, useMemo } from 'react';
import { toast } from 'react-toastify';
import getCredits from '../../hooks/api/getCredits';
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
import CreditContainer from '../../components/Lists/CreditHistory';
import Header from '../../components/Header';
import OfflineUnavailableState from '../../components/OfflineUnavailableState';

export default function ListCredits() {
  const {
    credits: rawCredits,
    getCreditsError,
    isError: isCreditsError,
    refetchCredits
  } = getCredits();
  const { isOffline, retryConnection } = useConnectivity();

  const hasCreditsData = Array.isArray(rawCredits);
  const credits = useMemo(
    () => (hasCreditsData ? rawCredits : []),
    [hasCreditsData, rawCredits]
  );

  useEffect(() => {
    if (
      isCreditsError &&
      !hasCreditsData &&
      !isOffline &&
      !isNetworkError(getCreditsError)
    ) {
      toast.error('Erro ao buscar lista de empréstimos concedidos.');
    }
  }, [isCreditsError, hasCreditsData, isOffline, getCreditsError]);

  const currentAmount = useMemo(
    () => credits.reduce((total, credit) => total + (Number(credit.amount) || 0), 0),
    [credits]
  );

  const formatCurrency = (val) => {
    const num = Number(val) || 0;
    return `R$ ${num.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  };

  const isUnavailableOffline = !hasCreditsData && (isOffline || isCreditsError);

  return (
    <Page>
      <Container>
        <Header
          text="Empréstimos Concedidos"
          subtitle="Acompanhe e registre a liquidação de valores emprestados a terceiros"
          to="/home"
        />
        <Main>
          <Content>
            <SummaryBanner type="credit">
              <SummaryInfo>
                <SummaryLabel>Total a Receber</SummaryLabel>
                <CurrentAmount type="credit">
                  {formatCurrency(currentAmount)}
                </CurrentAmount>
              </SummaryInfo>
              <SummaryCount>
                {credits.length} empréstimo(s) ativo(s)
              </SummaryCount>
            </SummaryBanner>

            {isUnavailableOffline ? (
              <OfflineUnavailableState
                title="Empréstimos indisponíveis offline"
                description="Esta lista ainda não foi carregada localmente. Restabeleça a conexão para visualizar seus empréstimos concedidos."
                onRetry={() => {
                  retryConnection();
                  refetchCredits();
                }}
              />
            ) : (
              <CreditContainer credits={credits} />
            )}
          </Content>
        </Main>
      </Container>
    </Page>
  );
}
