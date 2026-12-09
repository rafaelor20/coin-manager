import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as transactionApi from '../../services/transactionApi';

export default function saveTransactions() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    (data) => transactionApi.storeTransaction(data, token),
    {
      onSuccess: () => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.transactions(userScope) });
        }
      }
    }
  );

  return {
    saveTransactionLoading: mutation.isLoading,
    saveTransactionError: mutation.error,
    saveTransaction: (data) => mutation.mutateAsync(data)
  };
}
