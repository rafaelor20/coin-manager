import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as debtApi from '../../services/debtApi';

export default function deleteDebt() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    (id) => debtApi.deleteDebt(id, token),
    {
      onSuccess: (_, id) => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.debts(userScope) });
          queryClient.removeQueries({ queryKey: queryKeys.debtById(userScope, id) });
        }
      }
    }
  );

  return {
    deleteDebtLoading: mutation.isLoading,
    deleteDebtError: mutation.error,
    deleteDebt: (id) => mutation.mutateAsync(id)
  };
}
