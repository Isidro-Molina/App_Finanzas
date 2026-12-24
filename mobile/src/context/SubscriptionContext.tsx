import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, NativeModules, Platform } from 'react-native';
import Constants from 'expo-constants';
import apiClient from '../api/client';
import { useAuth } from './AuthContext';
import { useDialog } from './DialogContext';
import { PaywallScreen } from '../screens/billing/PaywallScreen';
import type { PaywallFeatureKey } from '../utils/billingErrors';

export const PRO_ENTITLEMENT_ID = 'app_finanzas_pro';

export type PlanTier = 'FREE' | 'PRO';
export type PlanTab = 'PRO' | 'TRAVEL';

export interface BillingLimits {
  groupsUsed: number;
  groupsMax: number | null;
  categoriesUsed: number;
  categoriesMax: number | null;
  budgetsUsed: number;
  budgetsMax: number | null;
  scansUsed: number;
  scansMax: number | null;
  visibleCurrenciesUsed: number;
  visibleCurrenciesMax: number | null;
}

export interface SubscriptionPackageOption {
  id: string;
  productId: string;
  tab: PlanTab;
  title: string;
  subtitle: string;
  badge?: string;
  introTrialLabel?: string;
  monthlyEquivalentLabel?: string;
  priceLabel: string;
  periodNote: string;
  isDynamicPrice: boolean;
  rcPackage?: any;
}

export interface PaywallFeedback {
  type: 'info' | 'error' | 'success';
  title: string;
  message: string;
}

interface SubscriptionContextData {
  isPro: boolean;
  planTier: PlanTier;
  expiresAt: string | null;
  activeProductId: string | null;
  limits: BillingLimits;
  loading: boolean;
  purchasing: boolean;
  restoring: boolean;
  sdkConfigured: boolean;
  packages: SubscriptionPackageOption[];
  paywallFeedback: PaywallFeedback | null;
  clearPaywallFeedback: () => void;
  refreshStatus: () => Promise<void>;
  openPaywall: (featureKey?: PaywallFeatureKey) => void;
  closePaywall: () => void;
  purchasePackage: (packageId: string) => Promise<boolean>;
  restorePurchases: () => Promise<boolean>;
}

const DEFAULT_FREE_LIMITS: BillingLimits = {
  groupsUsed: 0,
  groupsMax: 3,
  categoriesUsed: 0,
  categoriesMax: 3,
  budgetsUsed: 0,
  budgetsMax: 2,
  scansUsed: 0,
  scansMax: 3,
  visibleCurrenciesUsed: 3,
  visibleCurrenciesMax: 3,
};

export const FALLBACK_PACKAGES: SubscriptionPackageOption[] = [
  {
    id: 'yearly',
    productId: 'yearly',
    tab: 'PRO',
    title: 'Plan Pro Anual',
    subtitle: 'Acceso total todo el año con renovación anual',
    badge: 'Mejor valor',
    priceLabel: 'Precio App Store',
    periodNote: 'por año',
    isDynamicPrice: false,
  },
  {
    id: 'monthly',
    productId: 'monthly',
    tab: 'PRO',
    title: 'Plan Pro Mensual',
    subtitle: 'Todas las funciones Pro con renovación mensual',
    priceLabel: 'Precio App Store',
    periodNote: 'por mes',
    isDynamicPrice: false,
  },
  {
    id: 'weekly',
    productId: 'weekly',
    tab: 'TRAVEL',
    title: 'Plan Viaje (7 días)',
    subtitle: 'Acceso completo durante una semana ideal para viajes',
    badge: 'Ideal viajes',
    priceLabel: 'Precio App Store',
    periodNote: 'por semana',
    isDynamicPrice: false,
  },
];

const DEFAULT_CONTEXT_VALUE: SubscriptionContextData = {
  isPro: false,
  planTier: 'FREE',
  expiresAt: null,
  activeProductId: null,
  limits: DEFAULT_FREE_LIMITS,
  loading: false,
  purchasing: false,
  restoring: false,
  sdkConfigured: false,
  packages: FALLBACK_PACKAGES,
  paywallFeedback: null,
  clearPaywallFeedback: () => {},
  refreshStatus: async () => {},
  openPaywall: () => {},
  closePaywall: () => {},
  purchasePackage: async () => false,
  restorePurchases: async () => false,
};

const SubscriptionContext = createContext<SubscriptionContextData>(DEFAULT_CONTEXT_VALUE);

const FOREGROUND_REFRESH_MIN_INTERVAL_MS = 15_000;

function loadPurchasesModule(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-purchases');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

function isNativePurchasesRuntime(): boolean {
  if (Platform.OS === 'web') return false;
  if (
    Constants.appOwnership === 'expo' ||
    Constants.executionEnvironment === 'storeClient'
  ) {
    return false;
  }
  return Boolean((NativeModules as Record<string, unknown>)?.RNPurchases);
}

function getRevenueCatApiKey(): string | null {
  const key =
    Platform.OS === 'ios'
      ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
      : Platform.OS === 'android'
        ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
        : undefined;
  return key && key.trim().length > 0 ? key.trim() : null;
}

export function mapPurchaseErrorToSpanish(error: any): string {
  const code = String(error?.code ?? '').toUpperCase();
  const rawMsg = String(error?.message ?? '').toLowerCase();

  if (
    code === '20' ||
    code.includes('PAYMENT_PENDING') ||
    rawMsg.includes('pending')
  ) {
    return 'El pago quedó pendiente de aprobación. Apenas la tienda lo confirme se activará tu plan.';
  }

  if (
    code === '6' ||
    code.includes('PRODUCT_ALREADY_PURCHASED') ||
    rawMsg.includes('already purchased') ||
    rawMsg.includes('already own')
  ) {
    return 'Ya tenés este plan activo en tu cuenta de la tienda. Tocá "Restaurar compras" para sincronizarlo.';
  }

  if (
    code === '3' ||
    code.includes('PURCHASE_NOT_ALLOWED') ||
    rawMsg.includes('not allowed')
  ) {
    return 'Las compras dentro de la app están restringidas en este dispositivo.';
  }

  if (
    code === '10' ||
    code === '35' ||
    code.includes('NETWORK') ||
    code.includes('OFFLINE') ||
    rawMsg.includes('network') ||
    rawMsg.includes('offline')
  ) {
    return 'Sin conexión a internet. Verificá tu conexión e intentá nuevamente.';
  }

  return 'No se pudo procesar el pago con la tienda. Verificá tu medio de pago e intentá nuevamente.';
}

export function extractSdkEntitlement(customerInfo: any): {
  isPro: boolean;
  expiresAt: string | null;
  activeProductId: string | null;
} {
  const activeMap = customerInfo?.entitlements?.active;
  if (!activeMap || typeof activeMap !== 'object') {
    return { isPro: false, expiresAt: null, activeProductId: null };
  }

  const ent =
    activeMap[PRO_ENTITLEMENT_ID] ??
    Object.values(activeMap).find((item: any) => Boolean(item?.isActive));

  if (!ent) {
    return { isPro: false, expiresAt: null, activeProductId: null };
  }

  return {
    isPro: true,
    expiresAt:
      typeof ent.expirationDate === 'string' ? ent.expirationDate : null,
    activeProductId:
      typeof ent.productIdentifier === 'string' ? ent.productIdentifier : null,
  };
}

function formatIntroTrialLabel(introPrice: any): string | undefined {
  if (!introPrice || Number(introPrice.price) !== 0) return undefined;
  const units = Number(introPrice.periodNumberOfUnits) || 0;
  const unit = String(introPrice.periodUnit ?? '').toUpperCase();
  if (units <= 0) return undefined;

  if (unit === 'DAY') {
    return `${units} ${units === 1 ? 'día' : 'días'} gratis`;
  }
  if (unit === 'WEEK') {
    return units === 1 ? '7 días gratis' : `${units} semanas gratis`;
  }
  if (unit === 'MONTH') {
    return `${units} ${units === 1 ? 'mes' : 'meses'} gratis`;
  }
  return undefined;
}

// Valores del enum INTRO_ELIGIBILITY_STATUS de react-native-purchases
const INTRO_ELIGIBILITY_INELIGIBLE = 1;
const INTRO_ELIGIBILITY_NO_OFFER = 3;

export function mapOfferingsToPackages(
  offerings: any,
  eligibilityMap?: Record<string, { status?: number }> | null,
): SubscriptionPackageOption[] {
  // Usar offerings.current para respetar siempre las reglas de Targeting de RevenueCat (ej. Latam vs Global)
  const currentPackages: any[] = Array.isArray(
    offerings?.current?.availablePackages,
  )
    ? offerings.current.availablePackages
    : [];

  const allPackages: any[] = [...currentPackages];

  // Solo usar offerings.all como respaldo si current vino vacio
  if (allPackages.length === 0 && offerings?.all) {
    for (const off of Object.values(offerings.all) as any[]) {
      if (off?.availablePackages) {
        for (const p of off.availablePackages) {
          if (!allPackages.some((existing) => existing.identifier === p.identifier)) {
            allPackages.push(p);
          }
        }
      }
    }
  }

  if (allPackages.length === 0) {
    return FALLBACK_PACKAGES;
  }

  const mapped: SubscriptionPackageOption[] = allPackages.map((pkg) => {
    const productId: string = pkg.product?.identifier ?? pkg.identifier ?? '';
    const lower = `${pkg.identifier ?? ''} ${productId}`.toLowerCase();
    const pkgType = String(pkg.packageType ?? '').toUpperCase();
    const priceLabel: string = pkg.product?.priceString || 'Precio App Store';

    const eligibilityStatus = eligibilityMap?.[productId]?.status;
    const trialDisallowed =
      eligibilityStatus === INTRO_ELIGIBILITY_INELIGIBLE ||
      eligibilityStatus === INTRO_ELIGIBILITY_NO_OFFER;
    const introTrialLabel = trialDisallowed
      ? undefined
      : formatIntroTrialLabel(pkg.product?.introPrice);

    const isWeeklyOrTravel =
      pkgType === 'WEEKLY' ||
      lower.includes('weekly') ||
      lower.includes('semanal') ||
      lower.includes('travel') ||
      lower.includes('viaje') ||
      lower.includes('7d') ||
      lower.includes('15d');

    if (isWeeklyOrTravel) {
      const is15Days = lower.includes('15d') || lower.includes('15_day');
      return {
        id: pkg.identifier || productId,
        productId,
        tab: 'TRAVEL',
        title: is15Days ? 'Plan Viaje (15 días)' : 'Plan Viaje (7 días)',
        subtitle: is15Days
          ? '15 días de acceso completo para tus vacaciones'
          : 'Acceso completo durante una semana ideal para viajes',
        badge: 'Ideal viajes',
        introTrialLabel,
        priceLabel,
        periodNote: is15Days ? '15 días' : 'por semana',
        isDynamicPrice: Boolean(pkg.product?.priceString),
        rcPackage: pkg,
      };
    }

    const isAnnual =
      pkgType === 'ANNUAL' ||
      lower.includes('annual') ||
      lower.includes('yearly') ||
      lower.includes('anual');

    const monthlyEquivalentLabel =
      isAnnual && pkg.product?.pricePerMonthString
        ? `${pkg.product.pricePerMonthString}/mes`
        : undefined;

    return {
      id: pkg.identifier || productId,
      productId,
      tab: 'PRO',
      title: isAnnual ? 'Plan Pro Anual' : 'Plan Pro Mensual',
      subtitle: isAnnual
        ? introTrialLabel
          ? `${introTrialLabel}, luego facturación anual`
          : 'Acceso total todo el año con renovación anual'
        : 'Todas las funciones Pro con renovación mensual',
      badge: isAnnual ? 'Mejor valor' : undefined,
      introTrialLabel,
      monthlyEquivalentLabel,
      priceLabel,
      periodNote: isAnnual ? 'por año' : 'por mes',
      isDynamicPrice: Boolean(pkg.product?.priceString),
      rcPackage: pkg,
    };
  });

  // Ordenar Plan Pro con Anual primero y luego Mensual
  const proPackages = mapped
    .filter((m) => m.tab === 'PRO')
    .sort((a, b) => (b.badge ? 1 : 0) - (a.badge ? 1 : 0));
  const travelPackages = mapped.filter((m) => m.tab === 'TRAVEL');

  return [
    ...(proPackages.length > 0
      ? proPackages
      : FALLBACK_PACKAGES.filter((m) => m.tab === 'PRO')),
    ...(travelPackages.length > 0
      ? travelPackages
      : FALLBACK_PACKAGES.filter((m) => m.tab === 'TRAVEL')),
  ];
}

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, token } = useAuth();
  const { toast } = useDialog();

  const [backendIsPro, setBackendIsPro] = useState(false);
  const [backendExpiresAt, setBackendExpiresAt] = useState<string | null>(null);
  const [sdkIsPro, setSdkIsPro] = useState(false);
  const [sdkExpiresAt, setSdkExpiresAt] = useState<string | null>(null);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);

  const [limits, setLimits] = useState<BillingLimits>(DEFAULT_FREE_LIMITS);
  const [loading, setLoading] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [sdkConfigured, setSdkConfigured] = useState(false);
  const [packages, setPackages] = useState<SubscriptionPackageOption[]>(FALLBACK_PACKAGES);

  const [paywallVisible, setPaywallVisible] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState<PaywallFeatureKey>('general');
  const [paywallFeedback, setPaywallFeedback] = useState<PaywallFeedback | null>(null);

  const rcConfiguredRef = useRef(false);
  const currentOfferingRef = useRef<any>(null);
  const lastRefreshAtRef = useRef(0);
  const backendStatusRef = useRef<{ isPro: boolean; expiresAt: string | null }>({
    isPro: false,
    expiresAt: null,
  });
  const lastAutoSyncKeyRef = useRef<string | null>(null);

  const isPro = backendIsPro || sdkIsPro;
  const planTier: PlanTier = isPro ? 'PRO' : 'FREE';
  const expiresAt = backendExpiresAt || sdkExpiresAt;

  const applyStatusResponse = useCallback((data: any) => {
    if (!data) return;
    const nextIsPro = Boolean(data.isPro);
    const nextExpiresAt =
      typeof data.expiresAt === 'string' ? data.expiresAt : null;
    backendStatusRef.current = { isPro: nextIsPro, expiresAt: nextExpiresAt };
    setBackendIsPro(nextIsPro);
    setBackendExpiresAt(nextExpiresAt);
    if (data.limits) {
      setLimits({
        groupsUsed: Number(data.limits.groupsUsed ?? 0),
        groupsMax: data.limits.groupsMax ?? null,
        categoriesUsed: Number(data.limits.categoriesUsed ?? 0),
        categoriesMax: data.limits.categoriesMax ?? null,
        budgetsUsed: Number(data.limits.budgetsUsed ?? 0),
        budgetsMax: data.limits.budgetsMax ?? null,
        scansUsed: Number(data.limits.scansUsed ?? 0),
        scansMax: data.limits.scansMax ?? null,
        visibleCurrenciesUsed: Number(data.limits.visibleCurrenciesUsed ?? 3),
        visibleCurrenciesMax: data.limits.visibleCurrenciesMax ?? null,
      });
    }
  }, []);

  const syncWithBackend = useCallback(
    async (revenueCatAppUserId?: string) => {
      const res = await apiClient.post('/billing/sync', {
        ...(revenueCatAppUserId ? { revenueCatAppUserId } : {}),
      });
      applyStatusResponse(res.data);
      return Boolean(res.data?.isPro);
    },
    [applyStatusResponse],
  );

  const applySdkCustomerInfo = useCallback(
    (customerInfo: any, autoReconcile = true) => {
      const parsed = extractSdkEntitlement(customerInfo);
      setSdkIsPro(parsed.isPro);
      setSdkExpiresAt(parsed.expiresAt);
      setActiveProductId(parsed.activeProductId);

      if (autoReconcile && user && token && parsed.isPro) {
        const backend = backendStatusRef.current;
        const sdkExpMs = parsed.expiresAt
          ? new Date(parsed.expiresAt).getTime()
          : null;
        const backendExpMs = backend.expiresAt
          ? new Date(backend.expiresAt).getTime()
          : null;
        const needsSync =
          !backend.isPro ||
          (sdkExpMs !== null &&
            backendExpMs !== null &&
            sdkExpMs > backendExpMs + 60_000);

        if (needsSync) {
          const syncKey = `${user.id}|${parsed.expiresAt ?? 'lifetime'}`;
          if (lastAutoSyncKeyRef.current !== syncKey) {
            lastAutoSyncKeyRef.current = syncKey;
            const rcUserId = customerInfo?.originalAppUserId || user.id;
            void syncWithBackend(rcUserId).catch(() => {
              // Permitir reintento futuro si fallo por red
              lastAutoSyncKeyRef.current = null;
            });
          }
        }
      }

      return parsed.isPro;
    },
    [user, token, syncWithBackend],
  );

  const refreshStatus = useCallback(async () => {
    if (!token || !user) return;
    lastRefreshAtRef.current = Date.now();
    setLoading(true);
    try {
      const res = await apiClient.get('/billing/status');
      applyStatusResponse(res.data);

      if (rcConfiguredRef.current) {
        const Purchases = loadPurchasesModule();
        if (typeof Purchases?.getCustomerInfo === 'function') {
          try {
            const info = await Purchases.getCustomerInfo();
            const sdkActive = applySdkCustomerInfo(info, false);
            if (sdkActive && !Boolean(res.data?.isPro)) {
              await syncWithBackend(info?.originalAppUserId || user.id).catch(
                () => {},
              );
            }
          } catch {
            // Ignorar error transitorio del SDK si backend respondio
          }
        }
      }
    } catch {
      // Mantener último estado conocido si hay error de red temporal
    } finally {
      setLoading(false);
    }
  }, [token, user, applyStatusResponse, applySdkCustomerInfo]);

  // Refrescar estado del plan automáticamente cada vez que el usuario vuelve a abrir la app
  useEffect(() => {
    if (!user || !token) return;

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        const elapsed = Date.now() - lastRefreshAtRef.current;
        if (elapsed >= FOREGROUND_REFRESH_MIN_INTERVAL_MS) {
          void refreshStatus();
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [user, token, refreshStatus]);

  // Inicializar RevenueCat con fallback seguro si faltan keys o modulo nativo (ej. Expo Go)
  useEffect(() => {
    let active = true;
    let removeCustomerInfoListener: (() => void) | null = null;

    const initBilling = async () => {
      if (!user || !token) {
        backendStatusRef.current = { isPro: false, expiresAt: null };
        lastAutoSyncKeyRef.current = null;
        setBackendIsPro(false);
        setBackendExpiresAt(null);
        setSdkIsPro(false);
        setSdkExpiresAt(null);
        setActiveProductId(null);
        setLimits(DEFAULT_FREE_LIMITS);
        setPaywallVisible(false);
        setPaywallFeedback(null);

        if (rcConfiguredRef.current) {
          const Purchases = loadPurchasesModule();
          try {
            await Purchases?.logOut?.();
          } catch {
            // Ignorar si ya era anonimo
          }
        }
        return;
      }

      await refreshStatus();

      const apiKey = getRevenueCatApiKey();
      const Purchases = loadPurchasesModule();

      if (!apiKey || !Purchases || typeof Purchases.configure !== 'function') {
        if (active) {
          setSdkConfigured(false);
          setPackages(FALLBACK_PACKAGES);
        }
        return;
      }

      try {
        if (!rcConfiguredRef.current) {
          Purchases.configure({ apiKey, appUserID: user.id });
          rcConfiguredRef.current = true;
        } else if (typeof Purchases.logIn === 'function') {
          await Purchases.logIn(user.id);
        }

        if (active) setSdkConfigured(true);

        if (typeof Purchases.addCustomerInfoUpdateListener === 'function') {
          const listener = (info: any) => {
            if (active) {
              applySdkCustomerInfo(info);
            }
          };
          Purchases.addCustomerInfoUpdateListener(listener);
          removeCustomerInfoListener = () => {
            Purchases.removeCustomerInfoUpdateListener?.(listener);
          };
        }

        if (typeof Purchases.getCustomerInfo === 'function') {
          const customerInfo = await Purchases.getCustomerInfo();
          if (active) {
            applySdkCustomerInfo(customerInfo);
          }
        }

        if (typeof Purchases.getOfferings === 'function') {
          const offerings = await Purchases.getOfferings();
          currentOfferingRef.current = offerings?.current ?? null;

          let eligibilityMap: Record<string, { status?: number }> | null = null;
          if (
            Platform.OS === 'ios' &&
            isNativePurchasesRuntime() &&
            typeof Purchases.checkTrialOrIntroductoryPriceEligibility === 'function'
          ) {
            const productIds = (offerings?.current?.availablePackages ?? [])
              .map((p: any) => p?.product?.identifier)
              .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
            if (productIds.length > 0) {
              try {
                eligibilityMap =
                  await Purchases.checkTrialOrIntroductoryPriceEligibility(productIds);
              } catch {
                eligibilityMap = null;
              }
            }
          }

          if (active) {
            setPackages(mapOfferingsToPackages(offerings, eligibilityMap));
          }
        }
      } catch {
        if (active) {
          setSdkConfigured(false);
          setPackages(FALLBACK_PACKAGES);
        }
      }
    };

    void initBilling();

    return () => {
      active = false;
      removeCustomerInfoListener?.();
    };
  }, [user, token, refreshStatus, applySdkCustomerInfo]);

  const clearPaywallFeedback = useCallback(() => {
    setPaywallFeedback(null);
  }, []);

  const openPaywall = useCallback(
    (featureKey: PaywallFeatureKey = 'general') => {
      setPaywallFeedback(null);
      setPaywallFeature(featureKey);
      setPaywallVisible(true);
      void refreshStatus();

      if (rcConfiguredRef.current && isNativePurchasesRuntime()) {
        const Purchases = loadPurchasesModule();
        if (typeof Purchases?.trackCustomPaywallImpression === 'function') {
          try {
            const maybePromise = Purchases.trackCustomPaywallImpression({
              offering: currentOfferingRef.current,
            });
            if (maybePromise && typeof maybePromise.catch === 'function') {
              maybePromise.catch(() => {});
            }
          } catch {
            // Ignorar si la plataforma no soporta tracking de impresiones
          }
        }
      }
    },
    [refreshStatus],
  );

  const closePaywall = useCallback(() => {
    setPaywallFeedback(null);
    setPaywallVisible(false);
  }, []);

  const purchasePackage = useCallback(
    async (packageId: string): Promise<boolean> => {
      setPaywallFeedback(null);
      const selected = packages.find((p) => p.id === packageId);
      const Purchases = loadPurchasesModule();

      if (!sdkConfigured || !selected?.rcPackage || !Purchases?.purchasePackage) {
        setPaywallFeedback({
          type: 'info',
          title: 'Compras no disponibles en este entorno',
          message:
            'Verificá que EXPO_PUBLIC_REVENUECAT_IOS_KEY esté configurada y reiniciá Metro para cargar los productos de RevenueCat.',
        });
        return false;
      }

      setPurchasing(true);
      try {
        const result = await Purchases.purchasePackage(selected.rcPackage);
        const sdkActiveNow = applySdkCustomerInfo(result?.customerInfo, false);
        const rcUserId = result?.customerInfo?.originalAppUserId || user?.id;

        let backendActiveNow = false;
        try {
          backendActiveNow = await syncWithBackend(rcUserId);
        } catch {
          // Si falla la sincronización de red, respetamos el entitlement validado por RevenueCat SDK
        }

        const activeNow = backendActiveNow || sdkActiveNow;
        if (activeNow) {
          toast('Suscripción activada correctamente');
        } else {
          setPaywallFeedback({
            type: 'info',
            title: 'Compra recibida',
            message:
              'Tu compra fue procesada por la tienda. El estado de tu plan se actualizará en unos segundos.',
          });
        }
        return activeNow;
      } catch (e: any) {
        if (e?.userCancelled) {
          return false;
        }
        setPaywallFeedback({
          type: 'error',
          title: 'No se pudo completar la compra',
          message: mapPurchaseErrorToSpanish(e),
        });
        return false;
      } finally {
        setPurchasing(false);
      }
    },
    [packages, sdkConfigured, user?.id, applySdkCustomerInfo, syncWithBackend, toast],
  );

  const restorePurchases = useCallback(async (): Promise<boolean> => {
    setPaywallFeedback(null);
    setRestoring(true);
    try {
      const Purchases = loadPurchasesModule();
      let rcUserId = user?.id;
      let sdkActiveNow = false;

      if (sdkConfigured && Purchases?.restorePurchases) {
        const customerInfo = await Purchases.restorePurchases();
        sdkActiveNow = applySdkCustomerInfo(customerInfo, false);
        rcUserId = customerInfo?.originalAppUserId || user?.id;
      }

      const backendActiveNow = await syncWithBackend(rcUserId);
      const activeNow = backendActiveNow || sdkActiveNow;
      if (activeNow) {
        toast('Compras restauradas correctamente');
      } else {
        setPaywallFeedback({
          type: 'info',
          title: 'Sin compras activas',
          message:
            'No encontramos suscripciones ni pases de viaje activos asociados a esta cuenta.',
        });
      }
      return activeNow;
    } catch (e: any) {
      setPaywallFeedback({
        type: 'error',
        title: 'Error al restaurar',
        message: mapPurchaseErrorToSpanish(e),
      });
      return false;
    } finally {
      setRestoring(false);
    }
  }, [sdkConfigured, user?.id, applySdkCustomerInfo, syncWithBackend, toast]);

  return (
    <SubscriptionContext.Provider
      value={{
        isPro,
        planTier,
        expiresAt,
        activeProductId,
        limits,
        loading,
        purchasing,
        restoring,
        sdkConfigured,
        packages,
        paywallFeedback,
        clearPaywallFeedback,
        refreshStatus,
        openPaywall,
        closePaywall,
        purchasePackage,
        restorePurchases,
      }}
    >
      {children}
      <PaywallScreen
        visible={paywallVisible}
        featureKey={paywallFeature}
        onClose={closePaywall}
      />
    </SubscriptionContext.Provider>
  );
};

export function useSubscription(): SubscriptionContextData {
  return useContext(SubscriptionContext);
}
