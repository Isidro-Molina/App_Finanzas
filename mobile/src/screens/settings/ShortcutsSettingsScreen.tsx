import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Linking,
  TextInput,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowLeft,
  KeyRound,
  Copy,
  RefreshCw,
  Trash2,
  Zap,
  CreditCard,
  Mail,
  Lock,
  ExternalLink,
  Play,
  ShieldCheck,
} from 'lucide-react-native';
import apiClient, { API_URL } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { Spinner } from '../../components/Spinner';
import { awaitDashboardRefresh } from '../../utils/syncEvents';

const MANUAL_ICLOUD_URL =
  process.env.EXPO_PUBLIC_SHORTCUT_MANUAL_URL?.trim() || '';
const APPLE_PAY_ICLOUD_URL =
  process.env.EXPO_PUBLIC_SHORTCUT_APPLE_PAY_URL?.trim() || '';
const EMAIL_ICLOUD_URL =
  process.env.EXPO_PUBLIC_SHORTCUT_EMAIL_URL?.trim() || '';

export const ShortcutsSettingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert, showConfirm, toast } = useDialog();
  const { isPro, openPaywall } = useSubscription();

  const [loading, setLoading] = useState(true);
  const [hasToken, setHasToken] = useState(false);
  const [visibleToken, setVisibleToken] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [revoking, setRevoking] = useState(false);

  // Prueba rápida del atajo manual (Gratis)
  const [testAmount, setTestAmount] = useState('2500');
  const [testDesc, setTestDesc] = useState('Café prueba Atajo');
  const [testingManual, setTestingManual] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/integrations/shortcut-token/status');
      setHasToken(Boolean(res.data?.hasToken));
    } catch {
      // Silencioso si hay error temporal de red
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRotateToken = async () => {
    if (hasToken) {
      const confirmed = await showConfirm({
        title: 'Rotar token personal',
        message:
          'Al generar un nuevo token, el anterior dejará de funcionar inmediatamente en tus Atajos de iOS.',
        confirmText: 'Generar nuevo',
      });
      if (!confirmed) return;
    }

    setRotating(true);
    try {
      const res = await apiClient.post('/integrations/shortcut-token/rotate');
      const token: string = res.data?.token;
      setVisibleToken(token);
      setHasToken(true);
      toast('Token generado. Copialo y guardalo en tu Atajo.');
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo generar el token personal.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setRotating(false);
    }
  };

  const handleRevokeToken = async () => {
    const confirmed = await showConfirm({
      title: 'Revocar token',
      message:
        'Tus Atajos de iOS dejarán de poder cargar gastos hasta que generes un nuevo token.',
      confirmText: 'Revocar',
      destructive: true,
    });
    if (!confirmed) return;

    setRevoking(true);
    try {
      await apiClient.delete('/integrations/shortcut-token');
      setHasToken(false);
      setVisibleToken(null);
      toast('Token revocado correctamente');
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo revocar el token.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setRevoking(false);
    }
  };

  const handleCopyText = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    toast(`${label} copiado al portapapeles`);
  };

  const handleOpenShortcutInstall = async (
    icloudUrl: string,
    endpointPath: string,
    title: string,
    requiresPro: boolean,
  ) => {
    if (requiresPro && !isPro) {
      openPaywall('shortcuts');
      return;
    }

    if (icloudUrl) {
      const canOpen = await Linking.canOpenURL(icloudUrl).catch(() => false);
      if (canOpen) {
        await Linking.openURL(icloudUrl);
        return;
      }
    }

    const fullUrl = `${API_URL}${endpointPath}`;
    await Clipboard.setStringAsync(fullUrl);
    await showAlert({
      title: `Configurar ${title}`,
      message: `Copiamos la URL del endpoint al portapapeles (${fullUrl}). En la app Atajos de iOS creá una acción "Obtener contenido de URL" con método POST y header x-shortcut-token con tu token personal.`,
    });
  };

  const handleTestManualShortcut = async () => {
    if (!visibleToken) {
      await showAlert({
        title: 'Generá o rotá tu token',
        message:
          'Para probar el envío desde acá necesitás tener el token visible en pantalla (generalo o rotalo arriba).',
      });
      return;
    }

    setTestingManual(true);
    try {
      await apiClient.post(
        '/integrations/shortcuts/manual',
        {
          amount: testAmount.trim() || '1000',
          description: testDesc.trim() || 'Prueba Atajo iOS',
          type: 'EXPENSE',
        },
        {
          headers: { 'x-shortcut-token': visibleToken },
        },
      );
      await awaitDashboardRefresh();
      toast('Gasto registrado mediante Atajo Manual');
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo ejecutar el atajo de prueba.';
      await showAlert({
        title: 'Error en prueba',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setTestingManual(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.18 : 0.04,
    shadowRadius: 10,
    elevation: 2,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: 52,
          paddingBottom: 16,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 20,
              color: colors.textPrimary,
            }}
          >
            Atajos de iOS
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
            }}
          >
            Siri, Botón de Acción, Apple Pay y mails bancarios
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }}
      >
        {/* Token Personal */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <KeyRound size={18} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                Token personal
              </Text>
            </View>
            {loading ? (
              <Spinner size={16} color={colors.brand} />
            ) : (
              <View
                style={{
                  backgroundColor: hasToken ? '#ECFDF5' : colors.bgSubtle,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 8,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: hasToken ? '#059669' : colors.textMuted,
                  }}
                >
                  {hasToken ? 'Activo' : 'Sin generar'}
                </Text>
              </View>
            )}
          </View>

          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 18,
              color: colors.textSecondary,
              marginBottom: 12,
            }}
          >
            Este token autentica tus Atajos de iOS sin exponer tu contraseña. Por seguridad solo se muestra completo al generarlo.
          </Text>

          {visibleToken && (
            <View
              testID="shortcut-visible-token"
              style={{
                backgroundColor: colors.bgInput,
                borderRadius: 12,
                padding: 12,
                borderWidth: 1,
                borderColor: `${colors.brand}40`,
                marginBottom: 12,
                gap: 8,
              }}
            >
              <Text
                selectable
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.textPrimary,
                }}
              >
                {visibleToken}
              </Text>
              <TouchableOpacity
                testID="shortcut-copy-token-button"
                onPress={() => handleCopyText(visibleToken, 'Token')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: colors.brand,
                  borderRadius: 9,
                  paddingVertical: 8,
                }}
              >
                <Copy size={14} color="#FFFFFF" />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: '#FFFFFF',
                  }}
                >
                  Copiar token
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              testID="shortcut-rotate-token-button"
              onPress={handleRotateToken}
              disabled={rotating}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: colors.brandLight,
                borderWidth: 1,
                borderColor: `${colors.brand}40`,
                borderRadius: 12,
                paddingVertical: 11,
              }}
            >
              {rotating ? (
                <Spinner size={15} color={colors.brand} />
              ) : (
                <>
                  <RefreshCw size={14} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 13,
                      color: colors.brand,
                    }}
                  >
                    {hasToken ? 'Rotar token' : 'Generar token'}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {hasToken && (
              <TouchableOpacity
                testID="shortcut-revoke-token-button"
                onPress={handleRevokeToken}
                disabled={revoking}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: '#FEF2F2',
                  borderWidth: 1,
                  borderColor: '#FECACA',
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                }}
              >
                {revoking ? (
                  <Spinner size={15} color="#EF4444" />
                ) : (
                  <>
                    <Trash2 size={14} color="#EF4444" />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 13,
                        color: '#EF4444',
                      }}
                    >
                      Revocar
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 1. Atajo Manual (Gratis) */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Zap size={18} color="#059669" />
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                Atajo Manual (Siri / Acción)
              </Text>
            </View>
            <View
              style={{
                backgroundColor: '#ECFDF5',
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: '#059669',
                }}
              >
                Gratis
              </Text>
            </View>
          </View>

          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 18,
              color: colors.textSecondary,
              marginBottom: 10,
            }}
          >
            Cargá un gasto en 2 segundos desde Siri, el Botón de Acción o un ícono en la pantalla de inicio.
          </Text>

          <View
            style={{
              backgroundColor: colors.bgInput,
              borderRadius: 12,
              padding: 12,
              gap: 4,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textPrimary }}>
              Guía en 3 pasos:
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: colors.textSecondary }}>
              1. Generá y copiá tu token personal arriba.
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: colors.textSecondary }}>
              2. Instalá el Atajo Manual y pegá el token en el header x-shortcut-token.
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: colors.textSecondary }}>
              3. Ejecutalo desde Siri o asignalo al Botón de Acción del iPhone.
            </Text>
          </View>

          <TouchableOpacity
            testID="shortcut-install-manual-button"
            onPress={() =>
              handleOpenShortcutInstall(
                MANUAL_ICLOUD_URL,
                '/integrations/shortcuts/manual',
                'Atajo Manual',
                false,
              )
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              backgroundColor: colors.brand,
              borderRadius: 12,
              paddingVertical: 12,
            }}
          >
            <ExternalLink size={15} color="#FFFFFF" />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 13,
                color: '#FFFFFF',
              }}
            >
              Instalar Atajo Manual (iCloud)
            </Text>
          </TouchableOpacity>

          {/* Prueba rápida directa */}
          {visibleToken && (
            <View
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.borderSubtle,
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                }}
              >
                Probar endpoint manual
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={testAmount}
                  onChangeText={setTestAmount}
                  keyboardType="decimal-pad"
                  placeholder="Monto"
                  placeholderTextColor={colors.textMuted}
                  style={{
                    width: 96,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color: colors.textPrimary,
                  }}
                />
                <TextInput
                  value={testDesc}
                  onChangeText={setTestDesc}
                  placeholder="Descripción"
                  placeholderTextColor={colors.textMuted}
                  style={{
                    flex: 1,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    color: colors.textPrimary,
                  }}
                />
              </View>
              <TouchableOpacity
                testID="shortcut-test-manual-button"
                onPress={handleTestManualShortcut}
                disabled={testingManual}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: '#ECFDF5',
                  borderWidth: 1,
                  borderColor: '#A7F3D0',
                  borderRadius: 10,
                  paddingVertical: 9,
                }}
              >
                {testingManual ? (
                  <Spinner size={14} color="#059669" />
                ) : (
                  <>
                    <Play size={13} color="#059669" />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: '#059669',
                      }}
                    >
                      Enviar gasto de prueba
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* 2. Atajo Apple Pay (Pro) */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <CreditCard size={18} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                Atajo Apple Pay
              </Text>
            </View>
            <View
              style={{
                backgroundColor: isPro ? '#ECFDF5' : colors.brandLight,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {isPro ? (
                <ShieldCheck size={11} color="#059669" />
              ) : (
                <Lock size={11} color={colors.brand} />
              )}
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: isPro ? '#059669' : colors.brand,
                }}
              >
                {isPro ? 'Activo' : 'Pro / Viaje'}
              </Text>
            </View>
          </View>

          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 18,
              color: colors.textSecondary,
              marginBottom: 12,
            }}
          >
            Registrá cada compra al instante cuando pagás con Wallet / Apple Pay, con categorización automática por comercio.
          </Text>

          <TouchableOpacity
            testID="shortcut-install-apple-pay-button"
            onPress={() =>
              handleOpenShortcutInstall(
                APPLE_PAY_ICLOUD_URL,
                '/integrations/shortcuts/apple-pay',
                'Atajo Apple Pay',
                true,
              )
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              backgroundColor: isPro ? colors.brand : colors.bgSubtle,
              borderRadius: 12,
              paddingVertical: 12,
              borderWidth: isPro ? 0 : 1,
              borderColor: colors.border,
            }}
          >
            {isPro ? (
              <ExternalLink size={15} color="#FFFFFF" />
            ) : (
              <Lock size={15} color={colors.textSecondary} />
            )}
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 13,
                color: isPro ? '#FFFFFF' : colors.textPrimary,
              }}
            >
              {isPro
                ? 'Instalar Atajo Apple Pay (iCloud)'
                : 'Desbloquear Atajo Apple Pay'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 3. Atajo Mails Bancarios (Pro) */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Mail size={18} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                Atajo Mails Bancarios
              </Text>
            </View>
            <View
              style={{
                backgroundColor: isPro ? '#ECFDF5' : colors.brandLight,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {isPro ? (
                <ShieldCheck size={11} color="#059669" />
              ) : (
                <Lock size={11} color={colors.brand} />
              )}
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: isPro ? '#059669' : colors.brand,
                }}
              >
                {isPro ? 'Activo' : 'Pro / Viaje'}
              </Text>
            </View>
          </View>

          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 18,
              color: colors.textSecondary,
              marginBottom: 12,
            }}
          >
            Detecta automáticamente monto, comercio, moneda y cuotas en correos de Galicia, Santander, BBVA, Mercado Pago, Brubank, Ualá, Visa y Mastercard.
          </Text>

          <TouchableOpacity
            testID="shortcut-install-email-button"
            onPress={() =>
              handleOpenShortcutInstall(
                EMAIL_ICLOUD_URL,
                '/integrations/shortcuts/email',
                'Atajo Mails Bancarios',
                true,
              )
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              backgroundColor: isPro ? colors.brand : colors.bgSubtle,
              borderRadius: 12,
              paddingVertical: 12,
              borderWidth: isPro ? 0 : 1,
              borderColor: colors.border,
            }}
          >
            {isPro ? (
              <ExternalLink size={15} color="#FFFFFF" />
            ) : (
              <Lock size={15} color={colors.textSecondary} />
            )}
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 13,
                color: isPro ? '#FFFFFF' : colors.textPrimary,
              }}
            >
              {isPro
                ? 'Instalar Atajo Mails de Bancos (iCloud)'
                : 'Desbloquear Atajo Mails Bancarios'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
};
