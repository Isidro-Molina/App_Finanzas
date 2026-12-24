import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const APPLE_STANDARD_EULA_URL =
  'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

export const APPLE_SUBSCRIPTIONS_URL =
  'https://apps.apple.com/account/subscriptions';

export const GOOGLE_PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions';

export function getPrivacyPolicyUrl(): string | undefined {
  const url = Constants.expoConfig?.extra?.privacyPolicyUrl;
  return typeof url === 'string' && url.trim().length > 0 ? url.trim() : undefined;
}

export function getTermsOfUseUrl(): string {
  const url = Constants.expoConfig?.extra?.termsOfUseUrl;
  if (typeof url === 'string' && url.trim().length > 0) {
    return url.trim();
  }
  return APPLE_STANDARD_EULA_URL;
}

export function getAppStoreId(): string | undefined {
  const id = Constants.expoConfig?.extra?.appStoreId;
  return typeof id === 'string' && id.trim().length > 0 ? id.trim() : undefined;
}

export function getManageSubscriptionsUrl(platform: string = Platform.OS): string {
  return platform === 'android'
    ? GOOGLE_PLAY_SUBSCRIPTIONS_URL
    : APPLE_SUBSCRIPTIONS_URL;
}
