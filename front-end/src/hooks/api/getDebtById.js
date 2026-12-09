import { useQuery, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as debtApi from '../../services/debtApi';

export default function getDebtById(debtId, options = {}) {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const query = useQuery(
    queryKeys.debtById(userScope, debtId),
    () => debtApi.getDebtById(debtId, token),
    {
      enabled: Boolean(token && userScope && debtId),
      placeholderData: () => {
        if (!userScope || !debtId) {
          return undefined;
        }
        const cachedList = queryClient.getQueryData(queryKeys.debts(userScope));
        if (!Array.isArray(cachedList)) {
          return undefined;
        }
        return cachedList.find((item) => String(item.id) === String(debtId));
      },
      ...options
    }
  );

  return {
    debt: query.data,
    getDebtByIdLoading: query.isLoading,
    getDebtByIdFetching: query.isFetching,
    getDebtByIdError: query.error,
    isError: query.isError,
    isSuccess: query.isSuccess,
    isPaused: query.fetchStatus === 'paused',
    refetchDebt: query.refetch,
    useGetDebtById: async(id) => {
      const targetId = id ?? debtId;
      return queryClient.fetchQuery(
        queryKeys.debtById(userScope, targetId),
        () => debtApi.getDebtById(targetId, token)
      );
    }
  };
}
