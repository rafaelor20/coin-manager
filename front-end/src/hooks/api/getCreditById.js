import { useQuery, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as creditApi from '../../services/creditApi';

export default function getCreditById(creditId, options = {}) {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const query = useQuery(
    queryKeys.creditById(userScope, creditId),
    () => creditApi.getCreditById(creditId, token),
    {
      enabled: Boolean(token && userScope && creditId),
      placeholderData: () => {
        if (!userScope || !creditId) {
          return undefined;
        }
        const cachedList = queryClient.getQueryData(queryKeys.credits(userScope));
        if (!Array.isArray(cachedList)) {
          return undefined;
        }
        return cachedList.find((item) => String(item.id) === String(creditId));
      },
      ...options
    }
  );

  return {
    credit: query.data,
    getCreditByIdLoading: query.isLoading,
    getCreditByIdFetching: query.isFetching,
    getCreditByIdError: query.error,
    isError: query.isError,
    isSuccess: query.isSuccess,
    isPaused: query.fetchStatus === 'paused',
    refetchCredit: query.refetch,
    useGetCreditById: async(id) => {
      const targetId = id ?? creditId;
      return queryClient.fetchQuery(
        queryKeys.creditById(userScope, targetId),
        () => creditApi.getCreditById(targetId, token)
      );
    }
  };
}
