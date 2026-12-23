import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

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

export const NotificationPrefsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [notificationsEnabled, setEnabledState] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((val) => {
        if (val === 'false') setEnabledState(false);
        else if (val === 'true') setEnabledState(true);
      })
      .catch(() => {});
  }, []);

  const setNotificationsEnabled = useCallback(async (enabled: boolean) => {
    setEnabledState(enabled);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // Sin persistencia no bloqueamos la preferencia en memoria
    }
  }, []);

  const toggleNotifications = useCallback(async () => {
    const next = !notificationsEnabled;
    await setNotificationsEnabled(next);
    return next;
  }, [notificationsEnabled, setNotificationsEnabled]);

  return (
    <NotificationPrefsContext.Provider
      value={{ notificationsEnabled, setNotificationsEnabled, toggleNotifications }}
    >
      {children}
    </NotificationPrefsContext.Provider>
  );
};

export const useNotificationPrefs = () => useContext(NotificationPrefsContext);
