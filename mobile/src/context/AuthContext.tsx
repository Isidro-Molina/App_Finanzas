import React, { createContext, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import apiClient, { setOnUnauthorizedCallback } from '../api/client';
import type { PaymentMethod } from '../utils/paymentApps';
import type { CurrencyCode } from '../utils/exchangeRates';

export type RegionCode = 'AR' | 'LATAM' | 'GLOBAL';
export type { CurrencyCode };

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  regionCode?: RegionCode;
  onboardingCompleted?: boolean;
  paymentAlias?: string | null;
  paymentBank?: string | null;
  paymentMethods?: PaymentMethod[];
  visibleCurrencies?: CurrencyCode[];
  planTier?: 'FREE' | 'PRO';
  proExpiresAt?: string | null;
}

interface AuthContextData {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithToken: (token: string, user: User) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setUserData: (userData: User) => Promise<void>;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);

const TOKEN_KEY = 'app_finanzas_token';
const USER_KEY = 'app_finanzas_user';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setOnUnauthorizedCallback(() => {
      setUser(null);
      setToken(null);
    });
    loadStorageData();
  }, []);

  async function loadStorageData() {
    try {
      const storedToken = await SecureStore.getItemAsync(TOKEN_KEY);
      const storedUser = await SecureStore.getItemAsync(USER_KEY);

      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
        // Sincronizar campos nuevos del perfil (región, onboarding, monedas, alias) en segundo plano
        apiClient
          .get('/auth/me')
          .then(async (response) => {
            setUser(response.data);
            await SecureStore.setItemAsync(USER_KEY, JSON.stringify(response.data));
          })
          .catch(() => {
            // Mantener sesión cacheada si no hay conexión al iniciar
          });
      }
    } catch (error) {
      console.error('Error restaurando sesión:', error);
    } finally {
      setIsLoading(false);
    }
  }

  async function saveSession(accessToken: string, userData: User) {
    setToken(accessToken);
    setUser(userData);
    await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(userData));
  }

  async function login(email: string, password: string) {
    const response = await apiClient.post('/auth/login', { email, password });
    const { accessToken, user: userData } = response.data;
    await saveSession(accessToken, userData);
  }

  /** Used after Google OAuth or any external auth that already has a token */
  async function loginWithToken(accessToken: string, userData: User) {
    await saveSession(accessToken, userData);
  }

  async function register(name: string, email: string, password: string) {
    const response = await apiClient.post('/auth/register', { name, email, password });
    const { accessToken, user: userData } = response.data;
    await saveSession(accessToken, userData);
  }

  async function logout() {
    setUser(null);
    setToken(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
  }

  async function setUserData(userData: User) {
    setUser(userData);
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(userData));
  }

  async function refreshProfile() {
    try {
      const response = await apiClient.get('/auth/me');
      await setUserData(response.data);
    } catch (e) {
      console.error('Error al refrescar perfil:', e);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        loginWithToken,
        register,
        logout,
        refreshProfile,
        setUserData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
