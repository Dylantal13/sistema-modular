import axios from 'axios';

const platformApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api',
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

platformApi.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('platform_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

platformApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('platform_token');
      document.cookie = 'platform_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      if (window.location.pathname.startsWith('/platform') && !window.location.pathname.includes('/login')) {
        window.location.href = '/platform/login';
      }
    }
    return Promise.reject(error);
  },
);

export default platformApi;
