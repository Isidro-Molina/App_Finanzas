import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Linking,
  Modal,
  Pressable,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  Check,
  X,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import apiClient, { API_URL } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { Spinner } from '../../components/Spinner';
import { awaitDashboardRefresh } from '../../utils/syncEvents';

type ShortcutType = 'manual' | 'applePay' | 'email';

interface ShortcutSpec {
  key: ShortcutType;
  title: string;
  shortDesc: string;
  requiresPro: boolean;
  icloudUrl: string;
  endpointPath: string;
  step3Title: string;
  step3Body: string;
  sampleBody: string;
}

const SHORTCUTS: ShortcutSpec[] = [
  {
    key: 'manual',
    title: 'Gasto rápido',
    shortDesc: 'Dictale un gasto a Siri o asignalo al Botón de Acción del iPhone.',
    requiresPro: false,
    icloudUrl: process.env.EXPO_PUBLIC_SHORTCUT_MANUAL_URL?.trim() || '',
    endpointPath: '/integrations/shortcuts/manual',
    step3Title: 'Usalo cuando quieras',
    step3Body:
      'Decile a Siri el nombre del atajo o asignalo al Botón de Acción desde Ajustes de tu iPhone.',
    sampleBody: '{"amount":"2500","description":"Café"}',
  },
  {
    key: 'applePay',
    title: 'Apple Pay',
    shortDesc: 'Anota cada compra automáticamente cuando pagás con tu iPhone.',
    requiresPro: true,
    icloudUrl: process.env.EXPO_PUBLIC_SHORTCUT_APPLE_PAY_URL?.trim() || '',
    endpointPath: '/integrations/shortcuts/apple-pay',
    step3Title: 'Activá la automatización',
    step3Body:
      'En la app Atajos entrá a Automatización, tocá Nueva, elegí Transacción, seleccioná tus tarjetas y elegí Ejecutar de inmediato.',
    sampleBody: '{"amount":"12500","merchant":"Carrefour","cardName":"Visa"}',
  },
  {
    key: 'email',
    title: 'Mails de bancos',
    shortDesc:
      'Detecta automáticamente compras, cuotas y moneda desde los correos de tu banco o billetera.',
    requiresPro: true,
    icloudUrl: process.env.EXPO_PUBLIC_SHORTCUT_EMAIL_URL?.trim() || '',
    endpointPath: '/integrations/shortcuts/email',
    step3Title: 'Activá la automatización',
    step3Body:
      'En la app Atajos entrá a Automatización, tocá Nueva, elegí Correo electrónico, filtrá por remitentes de tus bancos y vinculá este atajo.',
    sampleBody:
      '{"sender":"alertas@banco.com","subject":"Consumo","body":"Compra en Coto por $15.000"}',
  },
];

export const ShortcutsSettingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, showConfirm, toast } = useDialog();
  const { isPro, openPaywall } = useSubscription();

  const [loading, setLoading] = useState(true);
  const [hasToken, setHasToken] = useState(false);
  const [visibleToken, setVisibleToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [configuredMap, setConfiguredMap] = useState<
    Partial<Record<ShortcutType, boolean>>
  >({});

  const [activeShortcut, setActiveShortcut] = useState<ShortcutSpec | null>(
    null,
  );
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [testingManual, setTestingManual] = useState(false);

  const storageKey = `finova_shortcuts_configured_${user?.id ?? 'default'}`;

  const markShortcutConfigured = useCallback(
    async (key: ShortcutType) => {
      setConfiguredMap((prev) => {
        const next = { ...prev, [key]: true };
        void AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(
          () => {},
        );
        return next;
      });
    },
    [storageKey],
  );

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [res, savedRaw] = await Promise.all([
        apiClient.get('/integrations/shortcut-token/status'),
        AsyncStorage.getItem(storageKey).catch(() => null),
      ]);
      const tokenActive = Boolean(res.data?.hasToken);
      setHasToken(tokenActive);
      if (tokenActive && savedRaw) {
        try {
          const parsed = JSON.parse(savedRaw) as Partial<
            Record<ShortcutType, boolean>
          >;
          setConfiguredMap(parsed || {});
        } catch {
          setConfiguredMap({});
        }
      } else {
        setConfiguredMap({});
      }
    } catch {
      // Silencioso si hay error temporal de red
    } finally {
      setLoading(false);
    }
  }, [storageKey]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const requestNewToken = async (): Promise<string | null> => {
    setRotating(true);
    try {
      const res = await apiClient.post('/integrations/shortcut-token/rotate');
      const token: string = res.data?.token;
      setVisibleToken(token);
      setHasToken(true);
      return token;
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo generar la clave personal.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
      return null;
    } finally {
      setRotating(false);
    }
  };

  const handleOpenSetup = async (spec: ShortcutSpec) => {
    if (spec.requiresPro && !isPro) {
      openPaywall('shortcuts');
      return;
    }
    setCopiedKey(false);
    setShowTechDetails(false);
    setActiveShortcut(spec);

    // Si todavía no tiene ninguna clave creada, la generamos automáticamente al abrir
    if (!hasToken && !visibleToken) {
      await requestNewToken();
    }
  };

  const handleEnsureAndCopyKey = async (): Promise<string | null> => {
    let tokenToCopy = visibleToken;
    if (!tokenToCopy) {
      if (hasToken) {
        const confirmed = await showConfirm({
          title: 'Renovar clave de conexión',
          message:
            'Por seguridad no guardamos tu clave anterior en texto visible. Al renovarla, cualquier atajo viejo dejará de funcionar hasta que pegues la nueva.',
          confirmText: 'Renovar y copiar',
        });
        if (!confirmed) return null;
      }
      tokenToCopy = await requestNewToken();
    }

    if (!tokenToCopy) return null;
    await Clipboard.setStringAsync(tokenToCopy);
    setCopiedKey(true);
    toast('Clave copiada al portapapeles');
    return tokenToCopy;
  };

  const handleRotateFromConnectionCard = async () => {
    if (hasToken) {
      const confirmed = await showConfirm({
        title: 'Renovar clave',
        message:
          'Los atajos configurados con la clave anterior dejarán de funcionar hasta que actualices la clave nueva.',
        confirmText: 'Renovar',
      });
      if (!confirmed) return;
    }

    const token = await requestNewToken();
    if (token) {
      await Clipboard.setStringAsync(token);
      setCopiedKey(true);
      toast('Nueva clave generada y copiada');
    }
  };

  const handleRevokeToken = async () => {
    const confirmed = await showConfirm({
      title: 'Desconectar atajos',
      message:
        'Tus Atajos de iOS dejarán de enviar gastos a Finova hasta que vuelvas a activar la conexión.',
      confirmText: 'Desconectar',
      destructive: true,
    });
    if (!confirmed) return;

    setRevoking(true);
    try {
      await apiClient.delete('/integrations/shortcut-token');
      setHasToken(false);
      setVisibleToken(null);
      setCopiedKey(false);
      setConfiguredMap({});
      void AsyncStorage.removeItem(storageKey).catch(() => {});
      toast('Atajos desconectados');
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo desconectar la clave.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setRevoking(false);
    }
  };

  const handleInstallOrOpenShortcutsApp = async (spec: ShortcutSpec) => {
    // Copiar clave antes de salir a Atajos si está disponible en sesión
    if (visibleToken) {
      await Clipboard.setStringAsync(visibleToken);
      setCopiedKey(true);
    }

    if (spec.icloudUrl) {
      const canOpenIcloud = await Linking.canOpenURL(spec.icloudUrl).catch(
        () => false,
      );
      if (canOpenIcloud) {
        await markShortcutConfigured(spec.key);
        await Linking.openURL(spec.icloudUrl);
        return;
      }
    }

    const openedApp = await Linking.openURL('shortcuts://')
      .then(() => true)
      .catch(() => false);

    if (openedApp) {
      await markShortcutConfigured(spec.key);
    } else {
      await showAlert({
        title: 'Abrí la app Atajos en tu iPhone',
        message:
          'No pudimos abrir la app Atajos directamente en este dispositivo. Abrila manualmente en un iPhone físico y usá los datos de conexión de abajo.',
      });
    }
  };

  const handleCopyValue = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    toast(`${label} copiado`);
  };

  const handleTestManual = async () => {
    const token = visibleToken || (await handleEnsureAndCopyKey());
    if (!token) return;

    setTestingManual(true);
    try {
      await apiClient.post(
        '/integrations/shortcuts/manual',
        {
          amount: '2500',
          description: 'Café desde Atajo iOS',
          type: 'EXPENSE',
        },
        {
          headers: { 'x-shortcut-token': token },
        },
      );
      await awaitDashboardRefresh();
      await markShortcutConfigured('manual');
      toast('Gasto de prueba cargado en Mis Finanzas');
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'No se pudo completar la prueba.';
      await showAlert({
        title: 'Error en la prueba',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setTestingManual(false);
    }
  };

  const getShortcutIcon = (key: ShortcutType) => {
    if (key === 'manual') return Zap;
    if (key === 'applePay') return CreditCard;
    return Mail;
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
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
            Registrá gastos sin abrir Finova
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }}
      >
        {/* 3 tarjetas simples */}
        {SHORTCUTS.map((spec) => {
          const Icon = getShortcutIcon(spec.key);
          const locked = spec.requiresPro && !isPro;
          const isConfigured = hasToken && Boolean(configuredMap[spec.key]);

          const badgeLabel = locked
            ? 'Pro'
            : isConfigured
              ? 'Configurado'
              : isPro
                ? 'Sin configurar'
                : 'Gratis';
          const badgeBg = locked
            ? colors.brandLight
            : isConfigured
              ? '#ECFDF5'
              : isPro
                ? colors.bgSubtle
                : '#ECFDF5';
          const badgeColor = locked
            ? colors.brand
            : isConfigured
              ? '#059669'
              : isPro
                ? colors.textMuted
                : '#059669';

          return (
            <TouchableOpacity
              key={spec.key}
              testID={`shortcut-card-${spec.key}`}
              activeOpacity={0.8}
              onPress={() => void handleOpenSetup(spec)}
              style={cardStyle}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <View
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 13,
                    backgroundColor: locked
                      ? colors.bgSubtle
                      : colors.brandLight,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon
                    size={20}
                    color={locked ? colors.textMuted : colors.brand}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 3,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontSize: 15,
                        color: colors.textPrimary,
                      }}
                    >
                      {spec.title}
                    </Text>
                    <View
                      style={{
                        backgroundColor: badgeBg,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      {locked ? <Lock size={9} color={colors.brand} /> : null}
                      <Text
                        style={{
                          fontFamily: 'Inter_600SemiBold',
                          fontSize: 10,
                          color: badgeColor,
                        }}
                      >
                        {badgeLabel}
                      </Text>
                    </View>
                  </View>

                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 12,
                      lineHeight: 17,
                      color: colors.textSecondary,
                    }}
                  >
                    {spec.shortDesc}
                  </Text>
                </View>

                <ChevronRight size={18} color={colors.textMuted} />
              </View>
            </TouchableOpacity>
          );
        })}

        {/* Estado de conexión compacto al final */}
        <View
          style={{
            ...cardStyle,
            marginTop: 8,
            backgroundColor: colors.bgCard,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <KeyRound size={16} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Conexión con tu iPhone
              </Text>
            </View>
            {loading ? (
              <Spinner size={14} color={colors.brand} />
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
                    fontSize: 10,
                    color: hasToken ? '#059669' : colors.textMuted,
                  }}
                >
                  {hasToken ? 'Conectada' : 'Sin activar'}
                </Text>
              </View>
            )}
          </View>

          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 17,
              color: colors.textMuted,
              marginBottom: hasToken ? 12 : 0,
            }}
          >
            {hasToken
              ? 'Tu cuenta tiene una clave privada activa para recibir gastos desde Atajos.'
              : 'Tocá cualquiera de los atajos de arriba para activarla automáticamente en segundos.'}
          </Text>

          {hasToken && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                testID="shortcut-rotate-token-button"
                onPress={handleRotateFromConnectionCard}
                disabled={rotating}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: colors.brandLight,
                  borderRadius: 10,
                  paddingVertical: 10,
                }}
              >
                {rotating ? (
                  <Spinner size={14} color={colors.brand} />
                ) : (
                  <>
                    <RefreshCw size={13} color={colors.brand} />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.brand,
                      }}
                    >
                      Renovar clave
                    </Text>
                  </>
                )}
              </TouchableOpacity>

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
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              >
                {revoking ? (
                  <Spinner size={14} color="#EF4444" />
                ) : (
                  <>
                    <Trash2 size={13} color="#EF4444" />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: '#EF4444',
                      }}
                    >
                      Desconectar
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Modal guiado paso a paso para el atajo seleccionado */}
      <Modal
        visible={!!activeShortcut}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveShortcut(null)}
      >
        <Pressable
          onPress={() => setActiveShortcut(null)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            justifyContent: 'flex-end',
          }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 22,
              paddingBottom: 34,
              maxHeight: '88%',
              borderTopWidth: isDark ? 1 : 0,
              borderColor: colors.border,
            }}
          >
            {activeShortcut && (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 6,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 19,
                      color: colors.textPrimary,
                    }}
                  >
                    Configurar {activeShortcut.title}
                  </Text>
                  <TouchableOpacity
                    testID="shortcut-modal-close"
                    onPress={() => setActiveShortcut(null)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <X size={20} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    color: colors.textSecondary,
                    marginBottom: 18,
                  }}
                >
                  {activeShortcut.shortDesc}
                </Text>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ gap: 14, paddingBottom: 10 }}
                >
                  {/* Paso 1: Copiar clave personal */}
                  <View
                    style={{
                      backgroundColor: colors.bgInput,
                      borderRadius: 16,
                      padding: 14,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          backgroundColor: copiedKey ? '#059669' : colors.brand,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {copiedKey ? (
                          <Check size={13} color="#FFFFFF" />
                        ) : (
                          <Text
                            style={{
                              fontFamily: 'Inter_700Bold',
                              fontSize: 12,
                              color: '#FFFFFF',
                            }}
                          >
                            1
                          </Text>
                        )}
                      </View>
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 14,
                          color: colors.textPrimary,
                          flex: 1,
                        }}
                      >
                        Copiá tu clave personal
                      </Text>
                    </View>

                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textSecondary,
                        lineHeight: 17,
                      }}
                    >
                      La pegás una sola vez en Atajos para vincular tu cuenta de Finova.
                    </Text>

                    <TouchableOpacity
                      testID="shortcut-copy-token-button"
                      onPress={() => void handleEnsureAndCopyKey()}
                      disabled={rotating}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        backgroundColor: copiedKey
                          ? '#ECFDF5'
                          : colors.brandLight,
                        borderWidth: 1,
                        borderColor: copiedKey
                          ? '#A7F3D0'
                          : `${colors.brand}35`,
                        borderRadius: 11,
                        paddingVertical: 11,
                      }}
                    >
                      {rotating ? (
                        <Spinner size={15} color={colors.brand} />
                      ) : copiedKey ? (
                        <>
                          <Check size={15} color="#059669" />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 13,
                              color: '#059669',
                            }}
                          >
                            Clave copiada
                          </Text>
                        </>
                      ) : (
                        <>
                          <Copy size={15} color={colors.brand} />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 13,
                              color: colors.brand,
                            }}
                          >
                            {visibleToken
                              ? 'Copiar clave'
                              : hasToken
                                ? 'Renovar y copiar clave'
                                : 'Generar y copiar clave'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>

                  {/* Paso 2: Agregar a Atajos */}
                  <View
                    style={{
                      backgroundColor: colors.bgInput,
                      borderRadius: 16,
                      padding: 14,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          backgroundColor: colors.brand,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_700Bold',
                            fontSize: 12,
                            color: '#FFFFFF',
                          }}
                        >
                          2
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 14,
                          color: colors.textPrimary,
                          flex: 1,
                        }}
                      >
                        Agregalo en tu iPhone
                      </Text>
                    </View>

                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textSecondary,
                        lineHeight: 17,
                      }}
                    >
                      {activeShortcut.icloudUrl
                        ? 'Tocá el botón para instalar la plantilla oficial en la app Atajos y pegá tu clave cuando te la pida.'
                        : 'Abrí la app Atajos en tu iPhone. Si estás armando la plantilla por primera vez, desplegá los datos de conexión abajo.'}
                    </Text>

                    <TouchableOpacity
                      testID="shortcut-open-ios-button"
                      onPress={() =>
                        void handleInstallOrOpenShortcutsApp(activeShortcut)
                      }
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        backgroundColor: colors.brand,
                        borderRadius: 11,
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
                        {activeShortcut.icloudUrl
                          ? 'Agregar a Atajos'
                          : 'Abrir app Atajos'}
                      </Text>
                    </TouchableOpacity>

                    {/* Desplegable técnico solo si alguien necesita armar el atajo a mano */}
                    <TouchableOpacity
                      testID="shortcut-tech-toggle"
                      onPress={() => setShowTechDetails((prev) => !prev)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Inter_500Medium',
                          fontSize: 12,
                          color: colors.textMuted,
                        }}
                      >
                        Datos para configurar manualmente
                      </Text>
                      {showTechDetails ? (
                        <ChevronUp size={15} color={colors.textMuted} />
                      ) : (
                        <ChevronDown size={15} color={colors.textMuted} />
                      )}
                    </TouchableOpacity>

                    {showTechDetails && (
                      <View
                        style={{
                          backgroundColor: colors.bgCard,
                          borderRadius: 12,
                          padding: 12,
                          borderWidth: 1,
                          borderColor: colors.border,
                          gap: 8,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 10,
                                color: colors.textMuted,
                                textTransform: 'uppercase',
                              }}
                            >
                              URL POST
                            </Text>
                            <Text
                              selectable
                              style={{
                                fontFamily: 'Inter_500Medium',
                                fontSize: 11,
                                color: colors.textPrimary,
                              }}
                              numberOfLines={2}
                            >
                              {`${API_URL}${activeShortcut.endpointPath}`}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() =>
                              void handleCopyValue(
                                `${API_URL}${activeShortcut.endpointPath}`,
                                'URL',
                              )
                            }
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 8,
                              backgroundColor: colors.brandLight,
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 11,
                                color: colors.brand,
                              }}
                            >
                              Copiar
                            </Text>
                          </TouchableOpacity>
                        </View>

                        <View>
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 10,
                              color: colors.textMuted,
                              textTransform: 'uppercase',
                            }}
                          >
                            Encabezado
                          </Text>
                          <Text
                            style={{
                              fontFamily: 'Inter_400Regular',
                              fontSize: 11,
                              color: colors.textSecondary,
                            }}
                          >
                            x-shortcut-token: tu clave personal
                          </Text>
                        </View>

                        <View>
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 10,
                              color: colors.textMuted,
                              textTransform: 'uppercase',
                            }}
                          >
                            Ejemplo JSON
                          </Text>
                          <Text
                            selectable
                            style={{
                              fontFamily: 'Inter_400Regular',
                              fontSize: 11,
                              color: colors.textSecondary,
                            }}
                          >
                            {activeShortcut.sampleBody}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* Paso 3: Uso / Automatización */}
                  <View
                    style={{
                      backgroundColor: colors.bgInput,
                      borderRadius: 16,
                      padding: 14,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          backgroundColor: colors.brand,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_700Bold',
                            fontSize: 12,
                            color: '#FFFFFF',
                          }}
                        >
                          3
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 14,
                          color: colors.textPrimary,
                          flex: 1,
                        }}
                      >
                        {activeShortcut.step3Title}
                      </Text>
                    </View>

                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textSecondary,
                        lineHeight: 17,
                      }}
                    >
                      {activeShortcut.step3Body}
                    </Text>

                    {activeShortcut.key === 'manual' && (
                      <TouchableOpacity
                        testID="shortcut-test-manual-button"
                        onPress={() => void handleTestManual()}
                        disabled={testingManual}
                        style={{
                          marginTop: 4,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          backgroundColor: '#ECFDF5',
                          borderWidth: 1,
                          borderColor: '#A7F3D0',
                          borderRadius: 10,
                          paddingVertical: 10,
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
                              Probar conexión ahora
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
