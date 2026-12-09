import axios from 'axios';
import { emitBackendReachability } from '../lib/connectivityEvents';
import { isNetworkError } from '../lib/queryClient';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_BASE_URL,
  timeout: 15000
});

api.interceptors.response.use(
  (response) => {
    emitBackendReachability(true);
    return response;
  },
  (error) => {
    if (isNetworkError(error)) {
      emitBackendReachability(false);
    } else if (error?.response) {
      emitBackendReachability(true);
    }
    return Promise.reject(error);
  }
);

export default api;
