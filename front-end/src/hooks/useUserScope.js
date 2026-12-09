import { useContext } from 'react';
import UserContext from '../contexts/UserContext';
import { getUserScope } from '../lib/userScope';

export default function useUserScope() {
  const { userData } = useContext(UserContext);
  return getUserScope(userData);
}
