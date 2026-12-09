import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as debtsApi from '../../services/debtApi';

export default function saveDebt() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    (data) => debtsApi.storeDebt(data, token),
    {
      onSuccess: () => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.debts(userScope) });
        }
      }
    }
  );

  return {
    saveDebtLoading: mutation.isLoading,
    saveDebtError: mutation.error,
    saveDebt: (data) => mutation.mutateAsync(data)
  };
}
