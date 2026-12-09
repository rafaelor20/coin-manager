import { useQuery } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as creditApi from '../../services/creditApi';

export default function getCredits(options = {}) {
  const token = useToken();
  const userScope = useUserScope();

  const query = useQuery(
    queryKeys.credits(userScope),
    () => creditApi.getCredits(token),
    {
      enabled: Boolean(token && userScope),
      ...options
    }
  );

  return {
    credits: query.data,
    getCreditsLoading: query.isLoading,
    getCreditsFetching: query.isFetching,
    getCreditsError: query.error,
    isError: query.isError,
    isSuccess: query.isSuccess,
    isPaused: query.fetchStatus === 'paused',
    refetchCredits: query.refetch,
    useGetCredits: async() => {
      const result = await query.refetch();
      if (result.error) {
        throw result.error;
      }
      return result.data;
    }
  };
}
