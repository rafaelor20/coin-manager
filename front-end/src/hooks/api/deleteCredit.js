import { useMutation, useQueryClient } from '@tanstack/react-query';
import useToken from '../useToken';
import useUserScope from '../useUserScope';
import { queryKeys } from '../../lib/queryKeys';
import * as creditApi from '../../services/creditApi';

export default function deleteCredit() {
  const token = useToken();
  const userScope = useUserScope();
  const queryClient = useQueryClient();

  const mutation = useMutation(
    (id) => creditApi.deleteCredit(id, token),
    {
      onSuccess: (_, id) => {
        if (userScope) {
          queryClient.invalidateQueries({ queryKey: queryKeys.credits(userScope) });
          queryClient.removeQueries({ queryKey: queryKeys.creditById(userScope, id) });
        }
      }
    }
  );

  return {
    deleteCreditLoading: mutation.isLoading,
    deleteCreditError: mutation.error,
    deleteCredit: (id) => mutation.mutateAsync(id)
  };
}
