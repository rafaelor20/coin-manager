import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as creditApi from '../../services/creditApi';

export default function payCredit() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    ({ id, data }) => creditApi.payCredit(id, data, token),
    {
      onSuccess: (_, { id }) => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.credits(userScope) });
          queryClient.invalidateQueries({ queryKey: queryKeys.creditById(userScope, id) });
          queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userScope) });
        }
      }
    }
  );

  return {
    payCreditLoading: mutation.isLoading,
    payCreditError: mutation.error,
    payCredit: (id, data) => mutation.mutateAsync({ id, data })
  };
}
