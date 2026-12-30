import { useContext } from 'react';
import {
  EdgeInsets,
  SafeAreaInsetsContext,
} from 'react-native-safe-area-context';

const FALLBACK_INSETS: EdgeInsets = {
  top: 44,
  bottom: 0,
  left: 0,
  right: 0,
};

/**
 * Lee los insets de SafeAreaProvider sin lanzar excepción en tests que renderizan pantallas aisladas.
 */
export function useSafeInsetsSafe(): EdgeInsets {
  const insets = useContext(SafeAreaInsetsContext);
  return insets ?? FALLBACK_INSETS;
}
