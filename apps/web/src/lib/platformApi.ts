import axios from 'axios';
import { getApiBaseUrl } from './api-base';

const platformApi = axios.create({
  baseURL: getApiBaseUrl(),
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

platformApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      if (window.location.pathname.startsWith('/platform') && !window.location.pathname.includes('/login')) {
        window.location.href = '/platform/login';
      }
    }
    return Promise.reject(error);
  },
);

export default platformApi;
