import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as creditApi from '../../services/creditApi';

export default function saveCredit() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    (data) => creditApi.storeCredit(data, token),
    {
      onSuccess: () => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.credits(userScope) });
        }
      }
    }
  );

  return {
    saveCreditLoading: mutation.isLoading,
    saveCreditError: mutation.error,
    saveCredit: (data) => mutation.mutateAsync(data)
  };
}
