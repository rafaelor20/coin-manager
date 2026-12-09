import React from 'react';
import styled, { keyframes } from 'styled-components';
import { FiWifiOff, FiWifi, FiRefreshCw } from 'react-icons/fi';
import { useConnectivity } from '../contexts/ConnectivityContext';

export default function ConnectivityBanner() {
  const {
    isBrowserOnline,
    isOffline,
    wasReconnected,
    isSyncing,
    retryConnection
  } = useConnectivity();

  if (!isOffline && !wasReconnected) {
    return null;
  }

  if (isOffline) {
    const message = !isBrowserOnline
      ? 'Você está offline — exibindo os últimos dados salvos localmente.'
      : 'Sem conexão com o servidor — exibindo os últimos dados salvos localmente.';

    return (
      <Banner role="status" aria-live="polite" data-testid="connectivity-banner" variant="offline">
        <BannerContent>
          <IconBox variant="offline">
            <FiWifiOff />
          </IconBox>
          <BannerText>{message}</BannerText>
        </BannerContent>
        <RetryButton type="button" onClick={retryConnection}>
          <FiRefreshCw />
          <span>Tentar reconectar</span>
        </RetryButton>
      </Banner>
    );
  }

  return (
    <Banner role="status" aria-live="polite" data-testid="connectivity-banner" variant="online">
      <BannerContent>
        <IconBox variant="online" spinning={isSyncing}>
          {isSyncing ? <FiRefreshCw /> : <FiWifi />}
        </IconBox>
        <BannerText>
          {isSyncing
            ? 'Conexão restabelecida — atualizando dados em segundo plano...'
            : 'Conexão restabelecida — dados atualizados.'}
        </BannerText>
      </BannerContent>
    </Banner>
  );
}

const spin = keyframes`
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
`;

const Banner = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  flex-wrap: wrap;
  width: 100%;
  margin-bottom: 1.25rem;
  padding: 0.7rem 1rem;
  border-radius: 12px;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  animation: fadeIn 0.25s ease-out;
  background: ${(props) =>
    props.variant === 'offline'
      ? 'rgba(245, 158, 11, 0.12)'
      : 'rgba(16, 185, 129, 0.12)'};
  border: 1px solid
    ${(props) =>
    props.variant === 'offline'
      ? 'rgba(245, 158, 11, 0.3)'
      : 'rgba(16, 185, 129, 0.3)'};
  color: ${(props) =>
    props.variant === 'offline' ? '#FDE68A' : '#A7F3D0'};
`;

const BannerContent = styled.div`
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  flex: 1;
`;

const IconBox = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.05rem;
  flex-shrink: 0;
  color: ${(props) =>
    props.variant === 'offline' ? '#FBBF24' : '#34D399'};

  svg {
    animation: ${(props) => (props.spinning ? spin : 'none')} 1s linear infinite;
  }
`;

const BannerText = styled.span`
  font-size: 0.85rem;
  font-weight: 500;
  line-height: 1.4;
`;

const RetryButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.38rem 0.75rem;
  border-radius: 8px;
  border: 1px solid rgba(251, 191, 36, 0.35);
  background: rgba(245, 158, 11, 0.18);
  color: #FEF3C7;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.2s ease;

  &:hover {
    background: rgba(245, 158, 11, 0.3);
    border-color: rgba(251, 191, 36, 0.55);
  }
`;
