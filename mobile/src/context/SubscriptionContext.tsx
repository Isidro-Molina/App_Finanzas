import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import apiClient from '../api/client';
import { useAuth } from './AuthContext';
import { useDialog } from './DialogContext';
import { PaywallScreen } from '../screens/billing/PaywallScreen';
import type { PaywallFeatureKey } from '../utils/billingErrors';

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
    id: 'pro_annual',
    productId: 'finova_pro_annual',
    tab: 'PRO',
    title: 'Plan Pro Anual',
    subtitle: 'Acceso total todo el año con renovación anual',
    badge: 'Mejor valor',
    priceLabel: 'Precio App Store',
    periodNote: 'facturación anual',
    isDynamicPrice: false,
  },
  {
    id: 'pro_monthly',
    productId: 'finova_pro_monthly',
    tab: 'PRO',
    title: 'Plan Pro Mensual',
    subtitle: 'Todas las funciones Pro con renovación mensual',
    priceLabel: 'Precio App Store',
    periodNote: 'por mes',
    isDynamicPrice: false,
  },
  {
    id: 'travel_7d',
    productId: 'finova_travel_7d',
    tab: 'TRAVEL',
    title: 'Pase Viaje 7 días',
    subtitle: '7 días de acceso total sin suscripción',
    priceLabel: 'Precio App Store',
    periodNote: 'pago único',
    isDynamicPrice: false,
  },
  {
    id: 'travel_15d',
    productId: 'finova_travel_15d',
    tab: 'TRAVEL',
    title: 'Pase Viaje 15 días',
    subtitle: 'Ideal para vacaciones de dos semanas',
    badge: 'Más elegido',
    priceLabel: 'Precio App Store',
    periodNote: 'pago único',
    isDynamicPrice: false,
  },
  {
    id: 'travel_30d',
    productId: 'finova_travel_30d',
    tab: 'TRAVEL',
    title: 'Pase Viaje 30 días',
    subtitle: 'Un mes completo sin renovación automática',
    priceLabel: 'Precio App Store',
    periodNote: 'pago único',
    isDynamicPrice: false,
  },
];

const DEFAULT_CONTEXT_VALUE: SubscriptionContextData = {
  isPro: false,
  planTier: 'FREE',
  expiresAt: null,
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

function getRevenueCatApiKey(): string | null {
  const key =
    Platform.OS === 'ios'
      ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
      : Platform.OS === 'android'
        ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
        : undefined;
  return key && key.trim().length > 0 ? key.trim() : null;
}

function mapOfferingsToPackages(offerings: any): SubscriptionPackageOption[] {
  const allPackages: any[] = [];
  if (offerings?.current?.availablePackages) {
    allPackages.push(...offerings.current.availablePackages);
  }
  if (offerings?.all) {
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
    const priceLabel: string = pkg.product?.priceString || 'Precio App Store';

    const isTravel =
      lower.includes('travel') ||
      lower.includes('viaje') ||
      lower.includes('7d') ||
      lower.includes('15d') ||
      lower.includes('30d');

    if (isTravel) {
      const days = lower.includes('30') ? 30 : lower.includes('15') ? 15 : 7;
      return {
        id: pkg.identifier || productId,
        productId,
        tab: 'TRAVEL',
        title: `Pase Viaje ${days} días`,
        subtitle: `${days} días de acceso completo sin renovación automática`,
        badge: days === 15 ? 'Más elegido' : undefined,
        priceLabel,
        periodNote: 'pago único',
        isDynamicPrice: Boolean(pkg.product?.priceString),
        rcPackage: pkg,
      };
    }

    const isAnnual =
      pkg.packageType === 'ANNUAL' ||
      lower.includes('annual') ||
      lower.includes('yearly') ||
      lower.includes('anual');

    return {
      id: pkg.identifier || productId,
      productId,
      tab: 'PRO',
      title: isAnnual ? 'Plan Pro Anual' : 'Plan Pro Mensual',
      subtitle: isAnnual
        ? 'Acceso total todo el año con renovación anual'
        : 'Todas las funciones Pro con renovación mensual',
      badge: isAnnual ? 'Mejor valor' : undefined,
      priceLabel,
      periodNote: isAnnual ? 'por año' : 'por mes',
      isDynamicPrice: Boolean(pkg.product?.priceString),
      rcPackage: pkg,
    };
  });

  const hasPro = mapped.some((m) => m.tab === 'PRO');
  const hasTravel = mapped.some((m) => m.tab === 'TRAVEL');

  return [
    ...(hasPro ? mapped.filter((m) => m.tab === 'PRO') : FALLBACK_PACKAGES.filter((m) => m.tab === 'PRO')),
    ...(hasTravel ? mapped.filter((m) => m.tab === 'TRAVEL') : FALLBACK_PACKAGES.filter((m) => m.tab === 'TRAVEL')),
  ];
}

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, token } = useAuth();
  const { toast } = useDialog();

  const [isPro, setIsPro] = useState(false);
  const [planTier, setPlanTier] = useState<PlanTier>('FREE');
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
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
  const lastRefreshAtRef = useRef(0);

  const applyStatusResponse = useCallback((data: any) => {
    if (!data) return;
    setIsPro(Boolean(data.isPro));
    setPlanTier(data.planTier === 'PRO' ? 'PRO' : 'FREE');
    setExpiresAt(typeof data.expiresAt === 'string' ? data.expiresAt : null);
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

  const refreshStatus = useCallback(async () => {
    if (!token || !user) return;
    lastRefreshAtRef.current = Date.now();
    setLoading(true);
    try {
      const res = await apiClient.get('/billing/status');
      applyStatusResponse(res.data);
    } catch {
      // Mantener último estado conocido si hay error de red temporal
    } finally {
      setLoading(false);
    }
  }, [token, user, applyStatusResponse]);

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

    const initBilling = async () => {
      if (!user || !token) {
        setIsPro(false);
        setPlanTier('FREE');
        setExpiresAt(null);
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

        if (typeof Purchases.getOfferings === 'function') {
          const offerings = await Purchases.getOfferings();
          if (active) {
            setPackages(mapOfferingsToPackages(offerings));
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
    };
  }, [user, token, refreshStatus]);

  const clearPaywallFeedback = useCallback(() => {
    setPaywallFeedback(null);
  }, []);

  const openPaywall = useCallback(
    (featureKey: PaywallFeatureKey = 'general') => {
      setPaywallFeedback(null);
      setPaywallFeature(featureKey);
      setPaywallVisible(true);
      void refreshStatus();
    },
    [refreshStatus],
  );

  const closePaywall = useCallback(() => {
    setPaywallFeedback(null);
    setPaywallVisible(false);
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

  const purchasePackage = useCallback(
    async (packageId: string): Promise<boolean> => {
      setPaywallFeedback(null);
      const selected = packages.find((p) => p.id === packageId);
      const Purchases = loadPurchasesModule();

      if (!sdkConfigured || !selected?.rcPackage || !Purchases?.purchasePackage) {
        setPaywallFeedback({
          type: 'info',
          title: 'Compras en modo desarrollo',
          message:
            'Todavía no están vinculadas las claves de RevenueCat / App Store Connect. Cuando se configure la tienda, aquí se abrirá la hoja de pago nativa con el precio exacto en tu moneda.',
        });
        return false;
      }

      setPurchasing(true);
      try {
        const result = await Purchases.purchasePackage(selected.rcPackage);
        const rcUserId = result?.customerInfo?.originalAppUserId || user?.id;
        const activeNow = await syncWithBackend(rcUserId);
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
          message:
            e?.message || 'Ocurrió un error al procesar la compra con la tienda.',
        });
        return false;
      } finally {
        setPurchasing(false);
      }
    },
    [packages, sdkConfigured, user?.id, syncWithBackend, toast],
  );

  const restorePurchases = useCallback(async (): Promise<boolean> => {
    setPaywallFeedback(null);
    setRestoring(true);
    try {
      const Purchases = loadPurchasesModule();
      let rcUserId = user?.id;

      if (sdkConfigured && Purchases?.restorePurchases) {
        const customerInfo = await Purchases.restorePurchases();
        rcUserId = customerInfo?.originalAppUserId || user?.id;
      }

      const activeNow = await syncWithBackend(rcUserId);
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
        message:
          e?.message || 'No pudimos verificar tus compras en este momento.',
      });
      return false;
    } finally {
      setRestoring(false);
    }
  }, [sdkConfigured, user?.id, syncWithBackend, toast]);

  return (
    <SubscriptionContext.Provider
      value={{
        isPro,
        planTier,
        expiresAt,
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
