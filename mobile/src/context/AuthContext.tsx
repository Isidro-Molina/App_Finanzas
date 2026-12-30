import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import apiClient, { setOnUnauthorizedCallback } from '../api/client';
import type { PaymentMethod } from '../utils/paymentApps';
import type { CurrencyCode } from '../utils/exchangeRates';
import {
  identifyAnalyticsUser,
  resetAnalyticsUser,
} from '../utils/analytics';
import { clearPushTokenOnServerAsync } from '../utils/pushNotifications';

export type RegionCode = 'AR' | 'LATAM' | 'GLOBAL';
export type { CurrencyCode };

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  createdAt: string;
  regionCode?: RegionCode;
  onboardingCompleted?: boolean;
  paymentAlias?: string | null;
  paymentBank?: string | null;
  paymentMethods?: PaymentMethod[];
  visibleCurrencies?: CurrencyCode[];
  notificationsEnabled?: boolean;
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
const AVATAR_KEY_PREFIX = 'app_finanzas_user_avatar_';

const getAvatarStorageKey = (userId: string) => `${AVATAR_KEY_PREFIX}${userId}`;

async function clearLocalUserStorage(userId?: string | null) {
  if (!userId) return;
  await Promise.all([
    AsyncStorage.removeItem(getAvatarStorageKey(userId)).catch(() => {}),
    AsyncStorage.removeItem(`@finova_categories_${userId}`).catch(() => {}),
    AsyncStorage.removeItem(`finova_shortcuts_configured_${userId}`).catch(
      () => {},
    ),
  ]);
}

async function persistUserLocally(userData: User) {
  // SecureStore tiene limite de ~2KB; guardamos avatarUrl en AsyncStorage
  const { avatarUrl, ...compactUser } = userData;
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(compactUser));
  const avatarKey = getAvatarStorageKey(userData.id);
  if (avatarUrl) {
    await AsyncStorage.setItem(avatarKey, avatarUrl).catch(() => {});
  } else {
    await AsyncStorage.removeItem(avatarKey).catch(() => {});
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    setOnUnauthorizedCallback(() => {
      const previousUserId = userRef.current?.id;
      resetAnalyticsUser();
      setUser(null);
      setToken(null);
      void clearLocalUserStorage(previousUserId);
    });
    loadStorageData();
  }, []);

  async function loadStorageData() {
    try {
      const storedToken = await SecureStore.getItemAsync(TOKEN_KEY);
      const storedUser = await SecureStore.getItemAsync(USER_KEY);

      if (storedToken && storedUser) {
        const parsedUser = JSON.parse(storedUser) as User;
        const cachedAvatar = await AsyncStorage.getItem(
          getAvatarStorageKey(parsedUser.id),
        ).catch(() => null);
        setToken(storedToken);
        setUser({
          ...parsedUser,
          avatarUrl: cachedAvatar ?? parsedUser.avatarUrl ?? null,
        });
        // Sincronizar campos nuevos del perfil (región, onboarding, monedas, alias, avatar) en segundo plano
        apiClient
          .get('/auth/me')
          .then(async (response) => {
            setUser(response.data);
            await persistUserLocally(response.data);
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
    await persistUserLocally(userData);
    identifyAnalyticsUser(userData.id, {
      regionCode: userData.regionCode ?? 'AR',
      planTier: userData.planTier ?? 'FREE',
    });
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
    const previousUserId = user?.id;
    const previousToken = token;
    // Limpiar sesión de inmediato para que el cierre de sesión sea instantáneo
    resetAnalyticsUser();
    setUser(null);
    setToken(null);
    if (previousToken) {
      void clearPushTokenOnServerAsync(previousToken);
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
    await clearLocalUserStorage(previousUserId);
  }

  async function setUserData(userData: User) {
    setUser(userData);
    await persistUserLocally(userData);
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
