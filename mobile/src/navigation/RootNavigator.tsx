import React, { useCallback, useEffect, useState } from 'react';
import { View, Platform, AppState, AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Spinner } from '../components/Spinner';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuth } from '../context/AuthContext';
import apiClient from '../api/client';
import { useTheme } from '../context/ThemeContext';
import { useNotificationPrefs } from '../context/NotificationPrefsContext';
import { extractPushData } from '../utils/pushNotifications';
import {
  awaitDashboardRefresh,
  awaitGroupDetailRefresh,
  awaitGroupsListRefresh,
  refreshAllActiveGroupDetails,
} from '../utils/syncEvents';

import { LoginScreen } from '../screens/auth/LoginScreen';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { ResetPasswordScreen } from '../screens/auth/ResetPasswordScreen';
import { DashboardScreen } from '../screens/finances/DashboardScreen';
import { AnalyticsScreen } from '../screens/finances/AnalyticsScreen';
import { AddTransactionScreen } from '../screens/finances/AddTransactionScreen';
import { GroupsScreen } from '../screens/split/GroupsScreen';
import { GroupDetailScreen } from '../screens/split/GroupDetailScreen';
import { AddGroupExpenseScreen } from '../screens/split/AddGroupExpenseScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
import { AddCategoryScreen } from '../screens/finances/AddCategoryScreen';
import { ManageCategoriesScreen } from '../screens/finances/ManageCategoriesScreen';
import { EditProfileScreen } from '../screens/settings/EditProfileScreen';
import { ChangePasswordScreen } from '../screens/settings/ChangePasswordScreen';
import { DeleteAccountScreen } from '../screens/settings/DeleteAccountScreen';
import { PaymentSettingsScreen } from '../screens/settings/PaymentSettingsScreen';
import { VisibleCurrenciesScreen } from '../screens/settings/VisibleCurrenciesScreen';
import { ShortcutsSettingsScreen } from '../screens/settings/ShortcutsSettingsScreen';
import { ExportDataScreen } from '../screens/settings/ExportDataScreen';
import { ImportStatementsScreen } from '../screens/finances/ImportStatementsScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { SettleDebtScreen } from '../screens/split/SettleDebtScreen';

import { TrendingUp, UsersRound, Bell, Settings, UserRound } from 'lucide-react-native';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

const GroupStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="GroupsList" component={GroupsScreen} />
      <Stack.Screen name="GroupDetail" component={GroupDetailScreen} />
    </Stack.Navigator>
  );
};

const MainTabs = () => {
  const { colors } = useTheme();
  const { notificationsEnabled } = useNotificationPrefs();
  const [unread, setUnread] = useState(0);

  const refreshUnread = useCallback(async () => {
    try {
      const res = await apiClient.get<Array<{ isRead: boolean }>>('/notifications');
      setUnread(res.data.filter((n) => !n.isRead).length);
    } catch {
      // Silencioso: el badge es opcional
    }
  }, []);

  // Refresca el badge solo con notificaciones activadas y mientras la app esté en primer plano
  useEffect(() => {
    if (!notificationsEnabled) {
      setUnread(0);
      return;
    }

    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) return;
      refreshUnread();
      timer = setInterval(refreshUnread, 30000);
    };

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    if (AppState.currentState === 'active') {
      startPolling();
    }

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        startPolling();
      } else {
        stopPolling();
      }
    });

    return () => {
      stopPolling();
      subscription.remove();
    };
  }, [notificationsEnabled, refreshUnread]);

  // Auto-refresh silencioso en primer plano al recibir push de grupo/pago/presupuesto
  useEffect(() => {
    let receivedSub: Notifications.EventSubscription | null = null;
    try {
      receivedSub = Notifications.addNotificationReceivedListener(
        (notification) => {
          void refreshUnread();
          const payload = extractPushData(notification);
          const groupId = payload.groupId || payload.relatedId;

          if (
            payload.type === 'GROUP_EXPENSE' ||
            payload.type === 'GROUP_INVITE' ||
            payload.type === 'MEMBER_SUGGESTION'
          ) {
            if (groupId) {
              void awaitGroupDetailRefresh(groupId).catch(() => {});
            } else {
              void refreshAllActiveGroupDetails().catch(() => {});
            }
            void awaitGroupsListRefresh().catch(() => {});
            void awaitDashboardRefresh().catch(() => {});
          } else if (payload.type === 'BUDGET_ALERT') {
            void awaitDashboardRefresh().catch(() => {});
          }
        },
      );
    } catch {
      // Silencioso en entornos sin módulo nativo de notificaciones
    }

    return () => {
      receivedSub?.remove();
    };
  }, [refreshUnread]);

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.tabBg,
          borderTopColor: colors.tabBorder,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 76 : 68,
          paddingBottom: Platform.OS === 'ios' ? 14 : 8,
          paddingTop: 8,
          paddingHorizontal: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.06,
          shadowRadius: 12,
          elevation: 10,
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
        },
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarLabelStyle: {
          fontSize: 10,
          fontFamily: 'Inter_600SemiBold',
          marginTop: 2,
        },
      }}
    >
      <Tab.Screen
        name="Finanzas"
        component={DashboardScreen}
        options={{
          tabBarIcon: ({ color, size }) => <TrendingUp size={22} color={color} strokeWidth={2.2} />,
        }}
      />
      <Tab.Screen
        name="Grupos"
        component={GroupStack}
        options={{
          tabBarIcon: ({ color, size }) => <UsersRound size={22} color={color} strokeWidth={2.2} />,
        }}
      />
      <Tab.Screen
        name="Notificaciones"
        options={{
          tabBarIcon: ({ color, size }) => <Bell size={22} color={color} strokeWidth={2.2} />,
          tabBarBadge: notificationsEnabled && unread > 0 ? unread : undefined,
          tabBarBadgeStyle: {
            backgroundColor: '#EF4444',
            color: '#fff',
            fontSize: 10,
            fontFamily: 'Inter_700Bold',
            minWidth: 16,
            height: 16,
            borderRadius: 8,
            lineHeight: 16,
          },
        }}
      >
        {() => <NotificationsScreen onUnreadChange={setUnread} />}
      </Tab.Screen>
      <Tab.Screen
        name="Ajustes"
        component={SettingsScreen}
        options={{
          tabBarIcon: ({ color, size }) => <Settings size={22} color={color} strokeWidth={2.2} />,
        }}
      />
      <Tab.Screen
        name="Perfil"
        component={ProfileScreen}
        options={{
          tabBarIcon: ({ color, size }) => <UserRound size={22} color={color} strokeWidth={2.2} />,
        }}
      />
    </Tab.Navigator>
  );
};

export const RootNavigator = () => {
  const { user, isLoading } = useAuth();
  const { colors } = useTheme();

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
        <Spinner size="large" color={colors.brand} />
      </View>
    );
  }

  return (
    <RootStack.Navigator screenOptions={{ headerShown: false }}>
      {user ? (
        user.onboardingCompleted === false ? (
          <RootStack.Screen name="Onboarding" component={OnboardingScreen} />
        ) : (
          <>
            <RootStack.Screen name="MainTabs" component={MainTabs} />
            <RootStack.Screen
              name="AddTransaction"
              component={AddTransactionScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="Analytics"
              component={AnalyticsScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <RootStack.Screen
              name="AddGroupExpense"
              component={AddGroupExpenseScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="SettleDebt"
              component={SettleDebtScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="AddCategory"
              component={AddCategoryScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ManageCategories"
              component={ManageCategoriesScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="EditProfile"
              component={EditProfileScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="PaymentSettings"
              component={PaymentSettingsScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="VisibleCurrencies"
              component={VisibleCurrenciesScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ShortcutsSettings"
              component={ShortcutsSettingsScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ExportData"
              component={ExportDataScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ImportStatements"
              component={ImportStatementsScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="ChangePassword"
              component={ChangePasswordScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <RootStack.Screen
              name="DeleteAccount"
              component={DeleteAccountScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
          </>
        )
      ) : (
        <>
          <RootStack.Screen name="Login" component={LoginScreen} />
          <RootStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
          <RootStack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        </>
      )}
    </RootStack.Navigator>
  );
};
