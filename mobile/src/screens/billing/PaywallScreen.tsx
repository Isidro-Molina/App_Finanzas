import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Linking,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import {
  X,
  Check,
  Crown,
  Plane,
  RefreshCw,
  ShieldCheck,
  ExternalLink,
  Sparkles,
  Info,
  AlertCircle,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import {
  PlanTab,
  SubscriptionPackageOption,
  useSubscription,
} from '../../context/subscriptionContextBase';
import { Spinner } from '../../components/Spinner';
import { TermsPrivacyModal } from '../../components/settings/SupportSheets';
import type { PaywallFeatureKey } from '../../utils/billingErrors';
import {
  getManageSubscriptionsUrl,
  getPrivacyPolicyUrl,
  getTermsOfUseUrl,
} from '../../utils/legalLinks';

interface PaywallScreenProps {
  visible: boolean;
  featureKey?: PaywallFeatureKey;
  onClose: () => void;
}

const FEATURE_CONTEXT_COPY: Record<
  PaywallFeatureKey,
  { title: string; subtitle: string; defaultTab: PlanTab }
> = {
  groups: {
    title: 'Creá grupos sin límites',
    subtitle:
      'Alcanzaste el tope de 3 grupos activos del plan Gratis. Activá Plan Pro o Plan Viaje para organizar todos tus grupos.',
    defaultTab: 'PRO',
  },
  categories: {
    title: 'Personalizá tus categorías sin tope',
    subtitle:
      'El plan Gratis incluye hasta 3 categorías propias. Desbloqueá categorías ilimitadas con Plan Pro o Plan Viaje.',
    defaultTab: 'PRO',
  },
  budgets: {
    title: 'Controlá todas tus categorías',
    subtitle:
      'El plan Gratis permite hasta 2 límites de presupuesto por mes. Activá límites ilimitados para cada categoría.',
    defaultTab: 'PRO',
  },
  currencies: {
    title: 'Usá todas las monedas a la vez',
    subtitle:
      'En el plan Gratis podés elegir hasta 3 monedas visibles. Activá todas las monedas del mundo simultáneamente para tus viajes y gastos.',
    defaultTab: 'TRAVEL',
  },
  csv_range: {
    title: 'Exportá todo tu historial en CSV',
    subtitle:
      'El plan Gratis exporta solo el mes corriente. Desbloqueá rangos históricos completos con Plan Pro o Plan Viaje.',
    defaultTab: 'PRO',
  },
  receipt_scans: {
    title: 'Escaneá tickets sin límite mensual',
    subtitle:
      'Alcanzaste los 3 escaneos mensuales del plan Gratis. Pasate a Plan Pro o Plan Viaje para escaneos ilimitados.',
    defaultTab: 'PRO',
  },
  voice_entries: {
    title: 'Registrá gastos por voz sin límite',
    subtitle:
      'Alcanzaste las 3 anotaciones por voz de este mes en el plan Gratis. Activá Plan Pro o Plan Viaje para uso ilimitado.',
    defaultTab: 'PRO',
  },
  pdf_import: {
    title: 'Importá resúmenes bancarios PDF y CSV',
    subtitle:
      'Ahorrá tiempo cargando todos tus consumos bancarios automáticamente con Plan Pro o Plan Viaje.',
    defaultTab: 'PRO',
  },
  shortcuts: {
    title: 'Automatizá gastos con Apple Pay y mails',
    subtitle:
      'El atajo manual es siempre gratis. Desbloqueá la carga automática desde Apple Pay y correos bancarios.',
    defaultTab: 'PRO',
  },
  general: {
    title: 'Desbloqueá todo el potencial de Finova',
    subtitle:
      'Elegí suscripción mensual, anual o semanal (Plan Viaje) y cancelá cuando quieras.',
    defaultTab: 'PRO',
  },
};

const BENEFITS: Array<{ title: string; freeNote: string }> = [
  { title: 'Grupos activos ilimitados', freeNote: 'Gratis: hasta 3' },
  { title: 'Categorías propias ilimitadas', freeNote: 'Gratis: hasta 3' },
  { title: 'Límites de presupuesto ilimitados', freeNote: 'Gratis: hasta 2/mes' },
  { title: 'Todas las monedas mundiales a la vez', freeNote: 'Gratis: hasta 3' },
  { title: 'Exportación CSV con rango histórico completo', freeNote: 'Gratis: mes corriente' },
  { title: 'Escaneo de tickets y facturas ilimitado', freeNote: 'Gratis: hasta 3/mes' },
  { title: 'Carga de gastos por voz ilimitada', freeNote: 'Gratis: hasta 3/mes' },
  { title: 'Importador de resúmenes PDF / CSV y Atajos Apple Pay / Mails', freeNote: 'Exclusivo Pro y Viaje' },
];

export const PaywallScreen: React.FC<PaywallScreenProps> = ({
  visible,
  featureKey = 'general',
  onClose,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeInsetsSafe();
  const {
    isPro,
    expiresAt,
    activeProductId,
    packages,
    purchasing,
    restoring,
    paywallFeedback,
    clearPaywallFeedback,
    purchasePackage,
    restorePurchases,
  } = useSubscription();

  const contextCopy = FEATURE_CONTEXT_COPY[featureKey] ?? FEATURE_CONTEXT_COPY.general;
  const [activeTab, setActiveTab] = useState<PlanTab>(contextCopy.defaultTab);
  const [selectedId, setSelectedId] = useState<string>('');
  const [privacyFallbackVisible, setPrivacyFallbackVisible] = useState(false);

  const visiblePackages = useMemo(
    () => packages.filter((p) => p.tab === activeTab),
    [packages, activeTab],
  );

  useEffect(() => {
    if (visible) {
      setActiveTab(contextCopy.defaultTab);
      clearPaywallFeedback();
    }
  }, [visible, contextCopy.defaultTab, clearPaywallFeedback]);

  useEffect(() => {
    if (visiblePackages.length > 0) {
      const preferred =
        visiblePackages.find((p) => Boolean(p.badge)) ?? visiblePackages[0];
      setSelectedId(preferred.id);
    }
  }, [visiblePackages]);

  const selectedPkg: SubscriptionPackageOption | undefined =
    visiblePackages.find((p) => p.id === selectedId) ?? visiblePackages[0];

  const handleOpenPrivacy = async () => {
    const url = getPrivacyPolicyUrl();
    if (url) {
      await WebBrowser.openBrowserAsync(url).catch(() => {
        Linking.openURL(url).catch(() => {});
      });
      return;
    }
    setPrivacyFallbackVisible(true);
  };

  const handleOpenTerms = async () => {
    const url = getTermsOfUseUrl();
    await WebBrowser.openBrowserAsync(url).catch(() => {
      Linking.openURL(url).catch(() => {});
    });
  };

  const handleManageSubscription = () => {
    Linking.openURL(getManageSubscriptionsUrl(Platform.OS)).catch(() => {});
  };

  const handlePurchase = async () => {
    if (!selectedPkg || purchasing || restoring) return;
    const ok = await purchasePackage(selectedPkg.id);
    if (ok) {
      onClose();
    }
  };

  const handleRestore = async () => {
    if (purchasing || restoring) return;
    const ok = await restorePurchases();
    if (ok) {
      onClose();
    }
  };

  const formattedExpiry = useMemo(() => {
    if (!expiresAt) return null;
    const expDate = new Date(expiresAt);
    if (isNaN(expDate.getTime())) return null;
    const now = new Date();
    const isSameDay =
      expDate.getFullYear() === now.getFullYear() &&
      expDate.getMonth() === now.getMonth() &&
      expDate.getDate() === now.getDate();

    if (isSameDay) {
      const timeStr = expDate.toLocaleTimeString('es-AR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      return `hoy a las ${timeStr}`;
    }

    return `el ${expDate.toLocaleDateString('es-AR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })}`;
  }, [expiresAt]);

  const isCurrentActivePkg = (pkg: SubscriptionPackageOption): boolean => {
    if (!isPro || !activeProductId) return false;
    const normActive = activeProductId.toLowerCase();
    return (
      pkg.productId.toLowerCase() === normActive ||
      pkg.id.toLowerCase() === normActive
    );
  };

  const ctaLabel = isPro
    ? selectedPkg && isCurrentActivePkg(selectedPkg)
      ? 'Tu plan actual está activo'
      : selectedPkg?.id === 'yearly' || selectedPkg?.productId.toLowerCase().includes('year') || selectedPkg?.productId.toLowerCase().includes('annual')
        ? 'Mejorar a Plan Pro Anual'
        : `Cambiar a ${selectedPkg?.title ?? 'Plan Pro'}`
    : selectedPkg?.introTrialLabel
      ? `Probar ${selectedPkg.introTrialLabel}`
      : activeTab === 'PRO'
        ? `Continuar con ${selectedPkg?.title ?? 'Plan Pro'}`
        : `Activar ${selectedPkg?.title ?? 'Plan Viaje'}`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        if (!purchasing && !restoring) onClose();
      }}
    >
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {/* Header gradient */}
        <LinearGradient
          colors={['#1D4ED8', '#2563EB', '#4F46E5']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            paddingTop: Math.max(insets.top + 12, Platform.OS === 'ios' ? 56 : 44),
            paddingBottom: 24,
            paddingHorizontal: 20,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 14,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: 'rgba(255,255,255,0.16)',
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 99,
              }}
            >
              <Crown size={15} color="#FFFFFF" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: '#FFFFFF',
                }}
              >
                {isPro ? 'Finova Pro Activo' : 'Finova Pro y Plan Viaje'}
              </Text>
            </View>

            <TouchableOpacity
              testID="paywall-close-button"
              onPress={onClose}
              disabled={purchasing || restoring}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: 'rgba(255,255,255,0.18)',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: purchasing || restoring ? 0.5 : 1,
              }}
            >
              <X size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <Text
            style={{
              fontFamily: 'Outfit_800ExtraBold',
              fontSize: 23,
              color: '#FFFFFF',
              marginBottom: 6,
            }}
          >
            {isPro ? 'Tu Plan Pro está activo' : contextCopy.title}
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 13,
              lineHeight: 19,
              color: 'rgba(255,255,255,0.88)',
            }}
          >
            {isPro
              ? 'Ya tenés acceso completo a todas las herramientas de Finova. Podés cambiar de plan, extender tu acceso o gestionar tu suscripción.'
              : contextCopy.subtitle}
          </Text>
        </LinearGradient>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 18 }}
        >
          {isPro ? (
            <View
              testID="paywall-pro-active-card"
              style={{
                backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                borderRadius: 16,
                padding: 16,
                borderWidth: 1,
                borderColor: '#10B981',
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <ShieldCheck size={18} color="#059669" />
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 15,
                      color: isDark ? '#D1FAE5' : '#065F46',
                    }}
                  >
                    Acceso Pro habilitado
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: '#10B981',
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 99,
                  }}
                >
                  <Check size={11} color="#FFFFFF" />
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: '#FFFFFF' }}>
                    Activo
                  </Text>
                </View>
              </View>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: isDark ? '#A7F3D0' : '#047857',
                }}
              >
                {formattedExpiry
                  ? `Vigente hasta ${formattedExpiry}.`
                  : 'Tenés acceso completo a todas las funciones de Finova.'}
              </Text>
              <TouchableOpacity
                onPress={handleManageSubscription}
                activeOpacity={0.8}
                style={{
                  marginTop: 4,
                  backgroundColor: isDark ? '#065F46' : '#FFFFFF',
                  borderRadius: 12,
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  borderWidth: 1,
                  borderColor: '#10B98150',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color: isDark ? '#6EE7B7' : '#059669',
                  }}
                >
                  Gestionar suscripción en la tienda
                </Text>
                <ExternalLink size={14} color={isDark ? '#6EE7B7' : '#059669'} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Tabs: Plan Pro vs Plan Viaje */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: colors.bgCard,
              padding: 5,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 6,
            }}
          >
            <TouchableOpacity
              testID="paywall-tab-pro"
              onPress={() => {
                setActiveTab('PRO');
                clearPaywallFeedback();
              }}
              activeOpacity={0.8}
              style={{
                flex: 1,
                paddingVertical: 11,
                borderRadius: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: activeTab === 'PRO' ? colors.brand : 'transparent',
              }}
            >
              <Sparkles
                size={15}
                color={activeTab === 'PRO' ? '#FFFFFF' : colors.textSecondary}
              />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 13,
                  color: activeTab === 'PRO' ? '#FFFFFF' : colors.textSecondary,
                }}
              >
                Plan Pro
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="paywall-tab-travel"
              onPress={() => {
                setActiveTab('TRAVEL');
                clearPaywallFeedback();
              }}
              activeOpacity={0.8}
              style={{
                flex: 1,
                paddingVertical: 11,
                borderRadius: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: activeTab === 'TRAVEL' ? colors.brand : 'transparent',
              }}
            >
              <Plane
                size={15}
                color={activeTab === 'TRAVEL' ? '#FFFFFF' : colors.textSecondary}
              />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 13,
                  color: activeTab === 'TRAVEL' ? '#FFFFFF' : colors.textSecondary,
                }}
              >
                Plan Viaje
              </Text>
            </TouchableOpacity>
          </View>

          {activeTab === 'TRAVEL' ? (
            <View
              style={{
                backgroundColor: colors.brandLight,
                borderRadius: 14,
                padding: 12,
                borderWidth: 1,
                borderColor: `${colors.brand}30`,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 12,
                  lineHeight: 18,
                  color: colors.textPrimary,
                }}
              >
                Opción semanal ideal para vacaciones o escapadas con gastos en múltiples monedas y grupos. Podés cancelar en cualquier momento desde los ajustes de tu cuenta.
              </Text>
            </View>
          ) : null}

          {/* Packages list */}
          <View style={{ gap: 10 }}>
            {visiblePackages.map((pkg) => {
              const isSelected = selectedPkg?.id === pkg.id;
              const isCurrent = isCurrentActivePkg(pkg);
              return (
                <TouchableOpacity
                  key={pkg.id}
                  testID={`paywall-package-${pkg.id}`}
                  onPress={() => {
                    setSelectedId(pkg.id);
                    clearPaywallFeedback();
                  }}
                  activeOpacity={0.8}
                  style={{
                    backgroundColor: colors.bgCard,
                    borderRadius: 16,
                    padding: 16,
                    borderWidth: 2,
                    borderColor: isCurrent
                      ? '#10B981'
                      : isSelected
                        ? colors.brand
                        : colors.border,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: isCurrent
                        ? '#10B981'
                        : isSelected
                          ? colors.brand
                          : colors.border,
                      backgroundColor: isCurrent
                        ? '#10B981'
                        : isSelected
                          ? colors.brand
                          : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isCurrent || isSelected ? <Check size={13} color="#FFFFFF" /> : null}
                  </View>

                  <View style={{ flex: 1 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 15,
                          color: colors.textPrimary,
                        }}
                      >
                        {pkg.title}
                      </Text>
                      {isCurrent ? (
                        <View
                          style={{
                            backgroundColor: '#ECFDF5',
                            paddingHorizontal: 8,
                            paddingVertical: 2,
                            borderRadius: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 10,
                              color: '#059669',
                            }}
                          >
                            Tu plan actual
                          </Text>
                        </View>
                      ) : pkg.badge ? (
                        <View
                          style={{
                            backgroundColor: colors.brandLight,
                            paddingHorizontal: 8,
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
                            {pkg.badge}
                          </Text>
                        </View>
                      ) : null}
                      {!isCurrent && pkg.introTrialLabel ? (
                        <View
                          style={{
                            backgroundColor: '#ECFDF5',
                            paddingHorizontal: 8,
                            paddingVertical: 2,
                            borderRadius: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 10,
                              color: '#059669',
                            }}
                          >
                            {pkg.introTrialLabel}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textMuted,
                        marginTop: 2,
                      }}
                    >
                      {pkg.subtitle}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontSize: 13,
                        color: colors.textPrimary,
                      }}
                    >
                      {pkg.priceLabel}
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 11,
                        color: colors.textMuted,
                      }}
                    >
                      {pkg.monthlyEquivalentLabel ?? pkg.periodNote}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Inline feedback banner (evita bloqueo de doble Modal en iOS) */}
          {paywallFeedback ? (
            <View
              testID="paywall-feedback-banner"
              style={{
                backgroundColor:
                  paywallFeedback.type === 'error'
                    ? isDark
                      ? '#450A0A'
                      : '#FEF2F2'
                    : colors.brandLight,
                borderRadius: 14,
                padding: 14,
                borderWidth: 1,
                borderColor:
                  paywallFeedback.type === 'error' ? '#EF4444' : `${colors.brand}40`,
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              {paywallFeedback.type === 'error' ? (
                <AlertCircle size={18} color="#EF4444" />
              ) : (
                <Info size={18} color={colors.brand} />
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color:
                      paywallFeedback.type === 'error'
                        ? '#DC2626'
                        : colors.textPrimary,
                  }}
                >
                  {paywallFeedback.title}
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    lineHeight: 17,
                    color:
                      paywallFeedback.type === 'error'
                        ? isDark
                          ? '#FECACA'
                          : '#991B1B'
                        : colors.textSecondary,
                  }}
                >
                  {paywallFeedback.message}
                </Text>
              </View>
            </View>
          ) : null}

          {/* Benefits list */}
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 18,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Qué incluye {activeTab === 'PRO' ? 'Plan Pro' : 'Plan Viaje'}
              </Text>
              {isPro ? (
                <View style={{ backgroundColor: '#ECFDF5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: '#059669' }}>
                    Incluido en tu plan
                  </Text>
                </View>
              ) : null}
            </View>
            {BENEFITS.map((item) => (
              <View
                key={item.title}
                style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: '#ECFDF5',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginTop: 1,
                  }}
                >
                  <Check size={12} color="#059669" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 13,
                      color: colors.textPrimary,
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                    }}
                  >
                    {item.freeNote}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {/* CTA */}
          <TouchableOpacity
            testID="paywall-purchase-button"
            onPress={handlePurchase}
            disabled={
              purchasing ||
              restoring ||
              !selectedPkg ||
              isCurrentActivePkg(selectedPkg)
            }
            activeOpacity={0.85}
            style={{
              backgroundColor: colors.brand,
              borderRadius: 14,
              paddingVertical: 16,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 8,
              opacity:
                purchasing ||
                restoring ||
                (selectedPkg && isCurrentActivePkg(selectedPkg))
                  ? 0.6
                  : 1,
            }}
          >
            {purchasing ? (
              <Spinner size={18} color="#FFFFFF" />
            ) : (
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                {ctaLabel}
              </Text>
            )}
          </TouchableOpacity>

          {/* Restore purchases button (mandatory for App Store) */}
          <TouchableOpacity
            testID="paywall-restore-button"
            onPress={handleRestore}
            disabled={purchasing || restoring}
            activeOpacity={0.75}
            style={{
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.bgCard,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            {restoring ? (
              <Spinner size={15} color={colors.brand} />
            ) : (
              <RefreshCw size={15} color={colors.brand} />
            )}
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 13,
                color: colors.brand,
              }}
            >
              Restaurar compras
            </Text>
          </TouchableOpacity>

          {/* Legal disclosure (Apple Guideline 3.1.2) */}
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 11,
              lineHeight: 16,
              color: colors.textMuted,
              textAlign: 'center',
            }}
          >
            {Platform.OS === 'ios'
              ? 'El pago se cobrará en tu cuenta de Apple ID al confirmar la compra. La suscripción se renueva automáticamente salvo que la canceles al menos 24 horas antes del final del período actual desde Ajustes de tu dispositivo iOS.'
              : 'El pago se cobrará en tu cuenta de Google Play al confirmar la compra. La suscripción se renueva automáticamente salvo que la canceles antes del final del período actual desde Suscripciones en Google Play.'}
          </Text>

          {/* Privacy & EULA links */}
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              alignItems: 'center',
              gap: 16,
              paddingTop: 4,
            }}
          >
            <TouchableOpacity
              testID="paywall-privacy-link"
              onPress={handleOpenPrivacy}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 12,
                  color: colors.brand,
                  textDecorationLine: 'underline',
                }}
              >
                Política de Privacidad
              </Text>
            </TouchableOpacity>

            <Text style={{ color: colors.textMuted }}>|</Text>

            <TouchableOpacity
              testID="paywall-eula-link"
              onPress={handleOpenTerms}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 12,
                  color: colors.brand,
                  textDecorationLine: 'underline',
                }}
              >
                Términos de Uso (EULA)
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>

        <TermsPrivacyModal
          visible={privacyFallbackVisible}
          onClose={() => setPrivacyFallbackVisible(false)}
        />
      </View>
    </Modal>
  );
};
