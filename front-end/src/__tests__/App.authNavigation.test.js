import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import * as authApi from '../services/authApi';
import * as transactionApi from '../services/transactionApi';
import * as creditApi from '../services/creditApi';
import * as debtApi from '../services/debtApi';

jest.mock('../services/authApi');
jest.mock('../services/transactionApi');
jest.mock('../services/creditApi');
jest.mock('../services/debtApi');

describe('App login navigation', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, '', '/');
    jest.clearAllMocks();

    authApi.signIn.mockResolvedValue({
      user: { id: 1, email: 'user@example.com' },
      token: 'jwt-token-123'
    });
    transactionApi.getTransactions.mockResolvedValue([]);
    creditApi.getCredits.mockResolvedValue([]);
    debtApi.getDebts.mockResolvedValue([]);
  });

  it('navigates to /home on the very first login attempt without remounting Router', async() => {
    render(<App />);

    fireEvent.change(screen.getByPlaceholderText('seu.email@exemplo.com'), {
      target: { value: 'user@example.com' }
    });
    fireEvent.change(screen.getByPlaceholderText('Digite sua senha'), {
      target: { value: 'secret123' }
    });
    fireEvent.click(screen.getByText(/entrar na conta/i));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/home');
    });

    await waitFor(() => {
      expect(screen.queryByText(/entrar na conta/i)).not.toBeInTheDocument();
    });
  });
});
