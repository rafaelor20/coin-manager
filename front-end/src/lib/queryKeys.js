export const QUERY_NAMESPACE = 'coin-manager';

export const PERSISTABLE_RESOURCES = ['transactions', 'credits', 'debts'];

export const queryKeys = {
  all: (userScope) => [QUERY_NAMESPACE, userScope],
  transactions: (userScope) => [QUERY_NAMESPACE, userScope, 'transactions'],
  credits: (userScope) => [QUERY_NAMESPACE, userScope, 'credits'],
  creditById: (userScope, creditId) => [QUERY_NAMESPACE, userScope, 'credits', String(creditId)],
  debts: (userScope) => [QUERY_NAMESPACE, userScope, 'debts'],
  debtById: (userScope, debtId) => [QUERY_NAMESPACE, userScope, 'debts', String(debtId)]
};

export function isPersistableQuery(query, expectedUserScope) {
  if (!query || !expectedUserScope) {
    return false;
  }

  if (query.state?.status !== 'success') {
    return false;
  }

  const key = query.queryKey;
  if (!Array.isArray(key) || key.length < 3) {
    return false;
  }

  return (
    key[0] === QUERY_NAMESPACE &&
    key[1] === expectedUserScope &&
    PERSISTABLE_RESOURCES.includes(key[2])
  );
}
