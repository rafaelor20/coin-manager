import React from 'react';
import styled from 'styled-components';
import { FiWifiOff, FiRefreshCw } from 'react-icons/fi';
import Button from './Form/Button';

export default function OfflineUnavailableState({
  title = 'Dados indisponíveis offline',
  description = 'Essas informações ainda não foram carregadas neste dispositivo. Quando a conexão for restabelecida, os dados serão sincronizados automaticamente.',
  onRetry
}) {
  return (
    <Wrapper>
      <IconCircle>
        <FiWifiOff />
      </IconCircle>
      <Title>{title}</Title>
      <Description>{description}</Description>
      {onRetry && (
        <Button
          type="button"
          variant="primary"
          icon={<FiRefreshCw />}
          onClick={onRetry}
          style={{ marginTop: '0.5rem' }}
        >
          Tentar novamente
        </Button>
      )}
    </Wrapper>
  );
}

const Wrapper = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem 1.5rem;
  background: rgba(18, 24, 38, 0.65);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px dashed rgba(245, 158, 11, 0.3);
  border-radius: 20px;
  text-align: center;
  gap: 0.75rem;
`;

const IconCircle = styled.div`
  width: 54px;
  height: 54px;
  border-radius: 14px;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.3);
  color: #FBBF24;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
`;

const Title = styled.h3`
  font-size: 1.05rem;
  font-weight: 700;
  color: #f8fafc;
`;

const Description = styled.p`
  font-size: 0.88rem;
  color: #94a3b8;
  max-width: 420px;
  line-height: 1.5;
`;
