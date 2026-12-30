import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useNotificationPrefs } from '../../context/NotificationPrefsContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import {
  Lock,
  Bell,
  Moon,
  Tag,
  BarChart2,
  HelpCircle,
  Star,
  FileText,
  LogOut,
  ChevronRight,
  Trash2,
  Landmark,
  Coins,
  Crown,
  Upload,
  Zap,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { HelpCenterModal, TermsPrivacyModal } from '../../components/settings/SupportSheets';
import { RateAppModal } from '../../components/settings/RateAppModal';
import { UserAvatar } from '../../components/UserAvatar';

const Toggle = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => (
  <TouchableOpacity
    activeOpacity={0.8}
    onPress={onToggle}
    style={{
      width: 46,
      height: 26,
      borderRadius: 99,
      backgroundColor: on ? '#2563EB' : '#CBD5E1',
      justifyContent: 'center',
    }}
  >
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: '#fff',
        position: 'absolute',
        left: on ? 23 : 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
        elevation: 2,
      }}
    />
  </TouchableOpacity>
);

export const SettingsScreen = () => {
  const { user, logout } = useAuth();
  const { colors, isDark, toggleTheme } = useTheme();
  const { toast } = useDialog();
  const { notificationsEnabled, toggleNotifications } = useNotificationPrefs();
  const { isPro, openPaywall } = useSubscription();
  const insets = useSafeInsetsSafe();
  const navigation = useNavigation<any>();
  const [helpVisible, setHelpVisible] = useState(false);
  const [termsVisible, setTermsVisible] = useState(false);
  const [rateVisible, setRateVisible] = useState(false);

  const handleToggleNotifications = async () => {
    const next = await toggleNotifications();
    toast(
      next
        ? 'Avisos de notificaciones activados'
        : 'Avisos de notificaciones pausados',
      { icon: <Bell size={16} color={colors.brand} /> },
    );
  };

  const handleDeleteAccount = () => {
    navigation.navigate('DeleteAccount');
  };

  const handleExportCsv = () => {
    navigation.navigate('ExportData');
  };

  const handleHelpCenter = () => {
    setHelpVisible(true);
  };

  const handleRateApp = () => {
    setRateVisible(true);
  };

  const handleTerms = () => {
    setTermsVisible(true);
  };

  const SectionTitle = ({ label }: { label: string }) => (
    <Text
      style={{
        fontFamily: 'Inter_600SemiBold',
        fontSize: 11,
        color: colors.textMuted,
        textTransform: 'uppercase',
        letterSpacing: 0.8,
        marginBottom: 8,
        paddingHorizontal: 4,
      }}
    >
      {label}
    </Text>
  );

  const Row = ({
    icon: Icon,
    label,
    right,
    danger = false,
    border = true,
    onPress,
    testID,
  }: {
    icon: any;
    label: string;
    right?: React.ReactNode;
    danger?: boolean;
    border?: boolean;
    onPress?: () => void;
    testID?: string;
  }) => (
    <TouchableOpacity
      testID={testID}
      activeOpacity={onPress ? 0.7 : 1}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 13,
        paddingHorizontal: 16,
        borderBottomWidth: border ? 1 : 0,
        borderBottomColor: colors.borderSubtle,
      }}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: danger ? '#FEF2F2' : colors.bgSubtle,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon size={17} color={danger ? '#EF4444' : colors.brand} />
      </View>
      <Text
        style={{
          fontFamily: 'Inter_500Medium',
          fontSize: 14,
          color: danger ? '#EF4444' : colors.textPrimary,
          flex: 1,
        }}
      >
        {label}
      </Text>
      {right ?? <ChevronRight size={16} color={colors.textMuted} />}
    </TouchableOpacity>
  );

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 16,
    elevation: 2,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Header */}
        <View style={{ paddingHorizontal: 20, paddingTop: Math.max(insets.top + 14, 52), paddingBottom: 20 }}>
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 22,
              color: colors.textPrimary,
            }}
          >
            Ajustes
          </Text>
        </View>

        {/* Suscripción */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle label="Suscripción" />
          <View style={cardStyle}>
            <Row
              icon={Crown}
              label="Plan actual"
              border={false}
              right={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      backgroundColor: isPro ? '#ECFDF5' : colors.brandLight,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: isPro ? '#059669' : colors.brand,
                      }}
                    >
                      {isPro ? 'Pro activo' : 'Gratis'}
                    </Text>
                  </View>
                  <ChevronRight size={16} color={colors.textMuted} />
                </View>
              }
              onPress={() => openPaywall('general')}
            />
          </View>
        </View>

        {/* Cuenta */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle label="Cuenta" />
          <View style={cardStyle}>
            <TouchableOpacity
              testID="settings-profile-card"
              activeOpacity={0.75}
              onPress={() => navigation.navigate('EditProfile')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 13,
                paddingVertical: 14,
                paddingHorizontal: 16,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
              }}
            >
              <UserAvatar
                testID="settings-profile-avatar"
                name={user?.name}
                avatarUrl={user?.avatarUrl}
                size={46}
                backgroundColor={colors.brand}
                fontSize={18}
                fontFamily="Outfit_700Bold"
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 15,
                    color: colors.textPrimary,
                    marginBottom: 2,
                  }}
                  numberOfLines={1}
                >
                  {user?.name || 'Usuario'}
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    color: colors.textMuted,
                  }}
                  numberOfLines={1}
                >
                  {user?.email || ''}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
            <Row
              icon={Lock}
              label="Cambiar contraseña"
              border={false}
              onPress={() => navigation.navigate('ChangePassword')}
            />
          </View>
        </View>

        {/* Preferencias */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle label="Preferencias" />
          <View style={cardStyle}>
            <Row
              testID="settings-payment-row"
              icon={Landmark}
              label="Datos de cobro y región"
              onPress={() => navigation.navigate('PaymentSettings')}
            />
            <Row
              testID="settings-currencies-row"
              icon={Coins}
              label="Monedas visibles"
              onPress={() => navigation.navigate('VisibleCurrencies')}
            />
            <Row
              icon={Bell}
              label="Notificaciones"
              right={
                <Toggle
                  on={notificationsEnabled}
                  onToggle={handleToggleNotifications}
                />
              }
            />
            <Row
              icon={Moon}
              label="Modo oscuro"
              border={false}
              right={<Toggle on={isDark} onToggle={toggleTheme} />}
            />
          </View>
        </View>

        {/* Categorías y Datos */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle label="Categorías y Datos" />
          <View style={cardStyle}>
            <Row
              icon={Tag}
              label="Gestionar categorías"
              onPress={() => navigation.navigate('ManageCategories')}
            />
            <Row
              icon={Upload}
              label="Importar resumen"
              right={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {!isPro && (
                    <View
                      style={{
                        backgroundColor: colors.brandLight,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Inter_600SemiBold',
                          fontSize: 10,
                          color: colors.brand,
                        }}
                      >
                        Pro
                      </Text>
                    </View>
                  )}
                  <ChevronRight size={16} color={colors.textMuted} />
                </View>
              }
              onPress={() => {
                if (!isPro) {
                  openPaywall('pdf_import');
                } else {
                  navigation.navigate('ImportStatements');
                }
              }}
            />
            <Row
              testID="settings-automations-row"
              icon={Zap}
              label="Automatizaciones"
              onPress={() => navigation.navigate('ShortcutsSettings')}
            />
            <Row
              icon={BarChart2}
              label="Exportar datos"
              border={false}
              onPress={handleExportCsv}
            />
          </View>
        </View>

        {/* Soporte */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <SectionTitle label="Soporte" />
          <View style={cardStyle}>
            <Row icon={HelpCircle} label="Centro de ayuda" onPress={handleHelpCenter} />
            <Row icon={Star} label="Calificar la app" onPress={handleRateApp} />
            <Row
              icon={FileText}
              label="Términos y privacidad"
              border={false}
              onPress={handleTerms}
            />
          </View>
        </View>

        {/* Sesión */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 32 }}>
          <View style={cardStyle}>
            <Row icon={LogOut} label="Cerrar sesión" border={false} onPress={logout} />
          </View>
        </View>

        {/* Zona de peligro */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 24 }}>
          <SectionTitle label="Zona de peligro" />
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
              marginBottom: 10,
              paddingHorizontal: 4,
            }}
          >
            Esta acción elimina tu cuenta y todos tus datos personales de forma permanente.
          </Text>
          <View style={cardStyle}>
            <Row
              icon={Trash2}
              label="Eliminar cuenta"
              danger
              border={false}
              onPress={handleDeleteAccount}
            />
          </View>
        </View>

        <Text
          style={{
            textAlign: 'center',
            fontFamily: 'Inter_400Regular',
            fontSize: 11,
            color: colors.textMuted,
            marginBottom: 16,
          }}
        >
          Finova v1.0.0
        </Text>
      </ScrollView>

      <HelpCenterModal visible={helpVisible} onClose={() => setHelpVisible(false)} />
      <TermsPrivacyModal visible={termsVisible} onClose={() => setTermsVisible(false)} />
      <RateAppModal visible={rateVisible} onClose={() => setRateVisible(false)} />
    </View>
  );
};
