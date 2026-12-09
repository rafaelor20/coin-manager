import { useQuery } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as debtsApi from '../../services/debtApi';

export default function getDebts(options = {}) {
  const token = useToken();
  const userScope = useUserScope();

  const query = useQuery(
    queryKeys.debts(userScope),
    () => debtsApi.getDebts(token),
    {
      enabled: Boolean(token && userScope),
      ...options
    }
  );

  return {
    debts: query.data,
    getDebtsLoading: query.isLoading,
    getDebtsFetching: query.isFetching,
    getDebtsError: query.error,
    isError: query.isError,
    isSuccess: query.isSuccess,
    isPaused: query.fetchStatus === 'paused',
    refetchDebts: query.refetch,
    useGetDebts: async() => {
      const result = await query.refetch();
      if (result.error) {
        throw result.error;
      }
      return result.data;
    }
  };
}
