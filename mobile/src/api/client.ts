import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// En emulador Android '10.0.2.2', en iOS simulator 'localhost'.
// Para dispositivo físico, reemplazar con la IP local de tu PC (ej: 'http://192.168.1.50:3000/api/v1')
const DEFAULT_API_URL = Platform.select({
  android: 'http://10.0.2.2:3000/api/v1',
  ios: 'http://localhost:3000/api/v1',
  default: 'http://localhost:3000/api/v1',
});

export const API_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL;

if (!__DEV__ && !process.env.EXPO_PUBLIC_API_URL) {
  console.warn(
    'EXPO_PUBLIC_API_URL no está configurada en el build de producción; usando fallback local.',
  );
}

let onUnauthorizedCallback: (() => void) | null = null;

export const setOnUnauthorizedCallback = (cb: () => void) => {
  onUnauthorizedCallback = cb;
};

const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor para adjuntar automáticamente el JWT Token (respetando headers Authorization explícitos)
apiClient.interceptors.request.use(
  async (config) => {
    try {
      const hasExplicitAuth = Boolean(
        config.headers &&
          (config.headers.Authorization || config.headers.authorization),
      );
      if (!hasExplicitAuth) {
        const token = await SecureStore.getItemAsync('app_finanzas_token');
        if (token && config.headers) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    } catch (e) {
      console.error('Error al leer token de SecureStore', e);
    }
    return config;
  },
  (error) => Promise.reject(error),
);

function isCredentialCheckUnauthorized(error: any): boolean {
  const url = String(error?.config?.url || '');
  const method = String(error?.config?.method || '').toLowerCase();
  const rawMessage = error?.response?.data?.message;
  const msg = Array.isArray(rawMessage)
    ? rawMessage.join(' ')
    : String(rawMessage || '');

  // Endpoints de login/auth nunca deben disparar logout global sobre sesión inexistente
  if (url.includes('/auth/login') || url.includes('/auth/register') || url.includes('/auth/google') || url.includes('/auth/apple') || url.includes('/auth/reset-password')) {
    return true;
  }

  // En cambio de contraseña o baja de cuenta, un 401 por contraseña actual incorrecta
  // no significa JWT vencido y no debe expulsar al usuario.
  const isPasswordVerificationRoute =
    (method === 'patch' && url.includes('/users/me/password')) ||
    (method === 'delete' && /\/users\/me(?:\?|$)/.test(url));

  if (isPasswordVerificationRoute && msg && msg !== 'Unauthorized') {
    return true;
  }

  return false;
}

// Interceptor de respuesta: manejo de 401 y reintentos para requests GET
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    // Si el servidor responde 401 Unauthorized por sesión expirada/inválida, limpiar la sesión
    if (error.response?.status === 401 && !isCredentialCheckUnauthorized(error)) {
      try {
        await SecureStore.deleteItemAsync('app_finanzas_token');
        await SecureStore.deleteItemAsync('app_finanzas_user');
      } catch (e) {
        console.error('Error al limpiar credenciales tras 401', e);
      }
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
      return Promise.reject(error);
    }

    const config = error.config as any;
    if (!config || config.method?.toLowerCase() !== 'get') {
      return Promise.reject(error);
    }

    config.__retryCount = config.__retryCount || 0;
    const isNetworkOrTimeout =
      error.code === 'ECONNABORTED' ||
      error.message === 'Network Error' ||
      !error.response;

    if (isNetworkOrTimeout && config.__retryCount < 2) {
      config.__retryCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 800 * config.__retryCount));
      return apiClient(config);
    }

    return Promise.reject(error);
  },
);

export default apiClient;
