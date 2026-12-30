import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import {
  configureForegroundNotificationHandler,
  registerForPushNotificationsAsync,
  syncPushPreferenceAsync,
} from '../utils/pushNotifications';

const STORAGE_KEY = 'app_finanzas_notifications_enabled';

interface NotificationPrefsContextValue {
  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  toggleNotifications: () => Promise<boolean>;
}

const NotificationPrefsContext = createContext<NotificationPrefsContextValue>({
  notificationsEnabled: true,
  setNotificationsEnabled: async () => {},
  toggleNotifications: async () => true,
});

export const NotificationPrefsProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { user } = useAuth();
  const [notificationsEnabled, setEnabledState] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const registeredForUserRef = useRef<string | null>(null);

  useEffect(() => {
    configureForegroundNotificationHandler();
    AsyncStorage.getItem(STORAGE_KEY)
      .then((val) => {
        if (val === 'false') setEnabledState(false);
        else if (val === 'true') setEnabledState(true);
      })
      .catch(() => {})
      .finally(() => setHydrated(true));
  }, []);

  // Sincronizar preferencia inicial desde el perfil del backend si existe
  useEffect(() => {
    if (!hydrated || !user) return;
    if (typeof user.notificationsEnabled === 'boolean') {
      setEnabledState(user.notificationsEnabled);
      AsyncStorage.setItem(
        STORAGE_KEY,
        String(user.notificationsEnabled),
      ).catch(() => {});
    }
  }, [hydrated, user?.id, user?.notificationsEnabled]);

  // Registrar expoPushToken cuando el usuario está logueado y las notificaciones están activas
  useEffect(() => {
    if (!hydrated || !user) {
      registeredForUserRef.current = null;
      return;
    }
    if (!notificationsEnabled) return;
    if (registeredForUserRef.current === user.id) return;

    registeredForUserRef.current = user.id;
    void registerForPushNotificationsAsync();
  }, [hydrated, user?.id, notificationsEnabled]);

  const setNotificationsEnabled = useCallback(
    async (enabled: boolean) => {
      setEnabledState(enabled);
      try {
        await AsyncStorage.setItem(STORAGE_KEY, String(enabled));
      } catch {
        // Sin persistencia no bloqueamos la preferencia en memoria
      }
      if (user) {
        if (enabled) {
          const token = await registerForPushNotificationsAsync();
          if (!token) {
            await syncPushPreferenceAsync(true);
          }
        } else {
          registeredForUserRef.current = null;
          await syncPushPreferenceAsync(false);
        }
      }
    },
    [user],
  );

  const toggleNotifications = useCallback(async () => {
    const next = !notificationsEnabled;
    await setNotificationsEnabled(next);
    return next;
  }, [notificationsEnabled, setNotificationsEnabled]);

  return (
    <NotificationPrefsContext.Provider
      value={{
        notificationsEnabled,
        setNotificationsEnabled,
        toggleNotifications,
      }}
    >
      {children}
    </NotificationPrefsContext.Provider>
  );
};

export const useNotificationPrefs = () => useContext(NotificationPrefsContext);
