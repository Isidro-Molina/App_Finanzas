import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import apiClient from '../api/client';

type ExpoNotificationsModule = typeof import('expo-notifications');

let handlerConfigured = false;
let cachedNotificationsModule: ExpoNotificationsModule | null | undefined;

function isRunningInExpoGo(): boolean {
  return Constants.executionEnvironment === 'storeClient';
}

function getNotificationsModule(): ExpoNotificationsModule | null {
  if (cachedNotificationsModule !== undefined) {
    return cachedNotificationsModule;
  }
  if (isRunningInExpoGo()) {
    cachedNotificationsModule = null;
    return null;
  }
  try {
    // Carga diferida para evitar warnings en Expo Go y entornos sin módulo nativo
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedNotificationsModule = require('expo-notifications') as ExpoNotificationsModule;
  } catch {
    cachedNotificationsModule = null;
  }
  return cachedNotificationsModule;
}

export function configureForegroundNotificationHandler() {
  if (handlerConfigured) return;
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // En entornos de test/web donde el módulo nativo no está disponible
  }
}

export async function registerForPushNotificationsAsync(): Promise<
  string | null
> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return null;

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'General',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    // En simuladores iOS no hay token APNs real; evitamos error ruidoso
    if (!Device.isDevice) {
      return null;
    }

    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      (Constants as any).easConfig?.projectId;

    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const token = tokenResponse?.data?.trim() || null;

    if (token) {
      await apiClient.patch('/users/me/push-token', {
        expoPushToken: token,
        notificationsEnabled: true,
      });
    }

    return token;
  } catch {
    return null;
  }
}

export async function syncPushPreferenceAsync(
  enabled: boolean,
  expoPushToken?: string | null,
): Promise<void> {
  try {
    await apiClient.patch('/users/me/push-token', {
      notificationsEnabled: enabled,
      ...(expoPushToken !== undefined ? { expoPushToken } : {}),
    });
  } catch {
    // No bloquear la UI si el dispositivo está offline
  }
}

export async function clearPushTokenOnServerAsync(
  explicitToken?: string | null,
): Promise<void> {
  try {
    await apiClient.patch(
      '/users/me/push-token',
      {
        expoPushToken: null,
      },
      explicitToken
        ? { headers: { Authorization: `Bearer ${explicitToken}` } }
        : undefined,
    );
  } catch {
    // Silencioso en logout
  }
}

export interface PushNotificationDataPayload {
  type?: string;
  relatedId?: string | null;
  groupId?: string | null;
}

export function extractPushData(
  notification: { request?: { content?: { data?: unknown } } } | null | undefined,
): PushNotificationDataPayload {
  const raw = notification?.request?.content?.data;
  if (!raw || typeof raw !== 'object') return {};
  const data = raw as Record<string, unknown>;
  return {
    type: typeof data.type === 'string' ? data.type : undefined,
    relatedId: typeof data.relatedId === 'string' ? data.relatedId : null,
    groupId: typeof data.groupId === 'string' ? data.groupId : null,
  };
}

export function subscribeToForegroundPushNotifications(
  onReceive: (payload: PushNotificationDataPayload) => void,
): () => void {
  const Notifications = getNotificationsModule();
  if (!Notifications) return () => {};

  try {
    const subscription = Notifications.addNotificationReceivedListener(
      (notification) => {
        onReceive(extractPushData(notification));
      },
    );
    return () => {
      subscription.remove();
    };
  } catch {
    return () => {};
  }
}
