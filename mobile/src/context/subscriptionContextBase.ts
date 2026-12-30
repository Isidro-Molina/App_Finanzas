import { createContext, useContext } from 'react';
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
  voiceUsed?: number;
  voiceMax?: number | null;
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

export interface SubscriptionContextData {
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

export const DEFAULT_FREE_LIMITS: BillingLimits = {
  groupsUsed: 0,
  groupsMax: 3,
  categoriesUsed: 0,
  categoriesMax: 3,
  budgetsUsed: 0,
  budgetsMax: 2,
  scansUsed: 0,
  scansMax: 3,
  voiceUsed: 0,
  voiceMax: 3,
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

export const SubscriptionContext =
  createContext<SubscriptionContextData>(DEFAULT_CONTEXT_VALUE);

export function useSubscription(): SubscriptionContextData {
  return useContext(SubscriptionContext);
}
