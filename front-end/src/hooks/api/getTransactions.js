import { useQuery } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as transactionApi from '../../services/transactionApi';

export default function getTransactions(options = {}) {
  const token = useToken();
  const userScope = useUserScope();

  const query = useQuery(
    queryKeys.transactions(userScope),
    () => transactionApi.getTransactions(token),
    {
      enabled: Boolean(token && userScope),
      ...options
    }
  );

  return {
    transactions: query.data,
    getTransactionsLoading: query.isLoading,
    getTransactionsFetching: query.isFetching,
    getTransactionsError: query.error,
    isError: query.isError,
    isSuccess: query.isSuccess,
    isPaused: query.fetchStatus === 'paused',
    refetchTransactions: query.refetch,
    useGetTransactions: async() => {
      const result = await query.refetch();
      if (result.error) {
        throw result.error;
      }
      return result.data;
    }
  };
}
