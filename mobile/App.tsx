import './global.css';
import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { PostHogProvider, usePostHog } from 'posthog-react-native';
import { AuthProvider } from './src/context/AuthContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { DialogProvider } from './src/context/DialogContext';
import { CategoriesProvider } from './src/context/CategoriesContext';
import { NotificationPrefsProvider } from './src/context/NotificationPrefsContext';
import { SubscriptionProvider } from './src/context/SubscriptionContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { getPostHogConfig, setPostHogClient } from './src/utils/analytics';

import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Outfit_400Regular,
  Outfit_700Bold,
  Outfit_800ExtraBold,
} from '@expo-google-fonts/outfit';

function PostHogClientBridge() {
  const posthog = usePostHog();
  useEffect(() => {
    setPostHogClient(posthog ?? null);
    return () => setPostHogClient(null);
  }, [posthog]);
  return null;
}

function AppTree() {
  const { isDark } = useTheme();
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NotificationPrefsProvider>
          <CategoriesProvider>
            <DialogProvider>
              <SubscriptionProvider>
                <NavigationContainer>
                  <StatusBar style={isDark ? 'light' : 'dark'} />
                  <RootNavigator />
                </NavigationContainer>
              </SubscriptionProvider>
            </DialogProvider>
          </CategoriesProvider>
        </NotificationPrefsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function AppInner() {
  const posthogConfig = getPostHogConfig();

  if (posthogConfig.enabled) {
    return (
      <PostHogProvider
        projectToken={posthogConfig.apiKey}
        options={posthogConfig.options}
        autocapture={{
          captureScreens: false,
          captureTouches: false,
        }}
      >
        <PostHogClientBridge />
        <AppTree />
      </PostHogProvider>
    );
  }

  return <AppTree />;
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Outfit_400Regular,
    Outfit_700Bold,
    Outfit_800ExtraBold,
  });

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#2563EB" />
      </View>
    );
  }

  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  );
}
