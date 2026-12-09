import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as debtApi from '../../services/debtApi';

export default function payDebt() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    ({ id, data }) => debtApi.payDebt(id, data, token),
    {
      onSuccess: (_, { id }) => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.debts(userScope) });
          queryClient.invalidateQueries({ queryKey: queryKeys.debtById(userScope, id) });
          queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userScope) });
        }
      }
    }
  );

  return {
    payDebtLoading: mutation.isLoading,
    payDebtError: mutation.error,
    payDebt: (id, data) => mutation.mutateAsync({ id, data })
  };
}
