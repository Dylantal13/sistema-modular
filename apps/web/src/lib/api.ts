import axios from 'axios';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api',
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
});

// ── Request: inyecta el JWT en cada petición ────────────────────────────────
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ── Response: maneja 401 y 402 (ACCOUNT_BLOCKED) globalmente ────────────────
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined') {
      if (error.response?.status === 401) {
        localStorage.removeItem('auth_token');
        sessionStorage.removeItem('auth_token');
        document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
        window.location.href = '/login';
      } else if (
        error.response?.status === 402 &&
        error.response?.data?.code === 'ACCOUNT_BLOCKED'
      ) {
        window.dispatchEvent(new CustomEvent('account-blocked'));
      }
    }
    return Promise.reject(error);
  },
);

export default api;
