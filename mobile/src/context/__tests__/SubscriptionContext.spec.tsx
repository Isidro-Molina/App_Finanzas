import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import {
  extractSdkEntitlement,
  mapOfferingsToPackages,
  mapPurchaseErrorToSpanish,
  PRO_ENTITLEMENT_ID,
  SubscriptionProvider,
  useSubscription,
} from '../SubscriptionContext';
import apiClient from '../../api/client';

jest.mock('../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

let mockAuthUser: any = { id: 'user-1', name: 'Isidro', email: 'isidro@finova.app' };
let mockAuthToken: string | null = 'jwt-token';

jest.mock('../AuthContext', () => ({
  useAuth: () => ({
    user: mockAuthUser,
    token: mockAuthToken,
  }),
}));

const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockToast = jest.fn();

jest.mock('../DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    showConfirm: jest.fn().mockResolvedValue(true),
    toast: mockToast,
  }),
}));

jest.mock('../ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      bgSubtle: '#EFF6FF',
      brand: '#2563EB',
      brandLight: '#EFF6FF',
      border: '#E2E8F0',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
    },
  }),
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: any) => children,
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'opened' }),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

jest.mock('lucide-react-native', () => ({
  X: () => null,
  Check: () => null,
  Crown: () => null,
  Plane: () => null,
  RefreshCw: () => null,
  ShieldCheck: () => null,
  ExternalLink: () => null,
  Sparkles: () => null,
  Info: () => null,
  AlertCircle: () => null,
  HelpCircle: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  Mail: () => null,
}));

jest.mock('../../components/Spinner', () => ({
  Spinner: () => null,
}));

const ConsumerProbe = () => {
  const { isPro, planTier, limits, sdkConfigured, openPaywall, restorePurchases } =
    useSubscription();
  return (
    <View>
      <Text testID="probe-plan">{`${planTier}:${isPro ? 'PRO' : 'FREE'}`}</Text>
      <Text testID="probe-groups">{`${limits.groupsUsed}/${limits.groupsMax ?? 'INF'}`}</Text>
      <Text testID="probe-voice">{`${limits.voiceUsed ?? 0}/${limits.voiceMax ?? 'INF'}`}</Text>
      <Text testID="probe-sdk">{sdkConfigured ? 'CONFIGURED' : 'FALLBACK'}</Text>
      <TouchableOpacity testID="probe-open-paywall" onPress={() => openPaywall('groups')}>
        <Text>Abrir Paywall</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="probe-restore" onPress={() => void restorePurchases()}>
        <Text>Restaurar</Text>
      </TouchableOpacity>
    </View>
  );
};

describe('SubscriptionContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
    delete process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
    mockAuthUser = { id: 'user-1', name: 'Isidro', email: 'isidro@finova.app' };
    mockAuthToken = 'jwt-token';
  });

  it('sincroniza /billing/status con fallback seguro sin keys de RevenueCat y abre Paywall contextual', async () => {
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        isPro: false,
        planTier: 'FREE',
        expiresAt: null,
        limits: {
          groupsUsed: 3,
          groupsMax: 3,
          categoriesUsed: 1,
          categoriesMax: 3,
          budgetsUsed: 0,
          budgetsMax: 2,
          scansUsed: 1,
          scansMax: 3,
          voiceUsed: 2,
          voiceMax: 3,
          visibleCurrenciesUsed: 3,
          visibleCurrenciesMax: 3,
        },
      },
    });

    await render(
      <SubscriptionProvider>
        <ConsumerProbe />
      </SubscriptionProvider>,
    );

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledWith('/billing/status');
      expect(screen.getByTestId('probe-plan').props.children).toBe('FREE:FREE');
      expect(screen.getByTestId('probe-groups').props.children).toBe('3/3');
      expect(screen.getByTestId('probe-voice').props.children).toBe('2/3');
      expect(screen.getByTestId('probe-sdk').props.children).toBe('FALLBACK');
    });

    await fireEvent.press(screen.getByTestId('probe-open-paywall'));
    await waitFor(() => {
      expect(screen.getByText('Creá grupos sin límites')).toBeTruthy();
    });
  });

  it('restorePurchases llama a POST /billing/sync y actualiza a PRO si el backend confirma acceso activo', async () => {
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        isPro: false,
        planTier: 'FREE',
        expiresAt: null,
        limits: {
          groupsUsed: 2,
          groupsMax: 2,
          categoriesUsed: 0,
          categoriesMax: 3,
          budgetsUsed: 0,
          budgetsMax: 2,
          scansUsed: 0,
          scansMax: 3,
          visibleCurrenciesUsed: 3,
          visibleCurrenciesMax: 3,
        },
      },
    });

    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: {
        isPro: true,
        planTier: 'PRO',
        expiresAt: '2027-01-23T00:00:00.000Z',
        limits: {
          groupsUsed: 2,
          groupsMax: null,
          categoriesUsed: 0,
          categoriesMax: null,
          budgetsUsed: 0,
          budgetsMax: null,
          scansUsed: 0,
          scansMax: null,
          visibleCurrenciesUsed: 4,
          visibleCurrenciesMax: null,
        },
      },
    });

    await render(
      <SubscriptionProvider>
        <ConsumerProbe />
      </SubscriptionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-plan').props.children).toBe('FREE:FREE');
    });

    await fireEvent.press(screen.getByTestId('probe-restore'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/billing/sync', {
        revenueCatAppUserId: 'user-1',
      });
      expect(screen.getByTestId('probe-plan').props.children).toBe('PRO:PRO');
      expect(screen.getByTestId('probe-groups').props.children).toBe('2/INF');
      expect(mockToast).toHaveBeenCalledWith('Compras restauradas correctamente');
    });
  });

  it('extractSdkEntitlement detecta app_finanzas_pro y mapOfferingsToPackages separa weekly, monthly y yearly con precios dinamicos', () => {
    const parsed = extractSdkEntitlement({
      entitlements: {
        active: {
          [PRO_ENTITLEMENT_ID]: {
            isActive: true,
            expirationDate: '2027-02-01T00:00:00.000Z',
            productIdentifier: 'monthly',
          },
        },
      },
    });

    expect(parsed).toEqual({
      isPro: true,
      expiresAt: '2027-02-01T00:00:00.000Z',
      activeProductId: 'monthly',
    });

    const mapped = mapOfferingsToPackages({
      current: {
        availablePackages: [
          {
            identifier: '$rc_monthly',
            packageType: 'MONTHLY',
            product: { identifier: 'monthly', priceString: '$4.99' },
          },
          {
            identifier: '$rc_annual',
            packageType: 'ANNUAL',
            product: {
              identifier: 'yearly',
              priceString: '$24.99',
              pricePerMonthString: '$2.08',
              introPrice: {
                price: 0,
                priceString: '$0.00',
                cycles: 1,
                period: 'P7D',
                periodUnit: 'DAY',
                periodNumberOfUnits: 7,
              },
            },
          },
          {
            identifier: '$rc_weekly',
            packageType: 'WEEKLY',
            product: { identifier: 'weekly', priceString: '$1.99' },
          },
        ],
      },
    });

    expect(mapped.map((p) => [p.tab, p.productId, p.priceLabel])).toEqual([
      ['PRO', 'yearly', '$24.99'],
      ['PRO', 'monthly', '$4.99'],
      ['TRAVEL', 'weekly', '$1.99'],
    ]);
    expect(mapped[0].introTrialLabel).toBe('7 días gratis');
    expect(mapped[0].monthlyEquivalentLabel).toBe('$2.08/mes');
  });

  it('usa exclusivamente offerings.current cuando existe para respetar Targeting (Latam vs Global)', () => {
    const mapped = mapOfferingsToPackages({
      current: {
        identifier: 'latam',
        availablePackages: [
          {
            identifier: '$rc_annual',
            packageType: 'ANNUAL',
            product: { identifier: 'yearly_latam', priceString: '$24.99' },
          },
          {
            identifier: '$rc_monthly',
            packageType: 'MONTHLY',
            product: { identifier: 'monthly_latam', priceString: '$2.99' },
          },
          {
            identifier: '$rc_weekly',
            packageType: 'WEEKLY',
            product: { identifier: 'weekly_latam', priceString: '$1.99' },
          },
        ],
      },
      all: {
        default: {
          identifier: 'default',
          availablePackages: [
            {
              identifier: 'global_extra_pkg',
              packageType: 'ANNUAL',
              product: { identifier: 'yearly', priceString: '$34.99' },
            },
          ],
        },
      },
    });

    expect(mapped.map((p) => p.productId)).toEqual([
      'yearly_latam',
      'monthly_latam',
      'weekly_latam',
    ]);

    // Si el usuario ya uso su prueba gratis (INELIGIBLE = 1), oculta introTrialLabel
    const ineligibleMapped = mapOfferingsToPackages(
      {
        current: {
          availablePackages: [
            {
              identifier: '$rc_annual',
              packageType: 'ANNUAL',
              product: {
                identifier: 'yearly_latam',
                priceString: '$24.99',
                introPrice: {
                  price: 0,
                  priceString: '$0.00',
                  cycles: 1,
                  period: 'P7D',
                  periodUnit: 'DAY',
                  periodNumberOfUnits: 7,
                },
              },
            },
          ],
        },
      },
      { yearly_latam: { status: 1 } },
    );

    expect(ineligibleMapped[0].introTrialLabel).toBeUndefined();
  });

  it('mapPurchaseErrorToSpanish traduce errores en ingles del SDK / Test Store a espanol limpio', () => {
    const testFailure = mapPurchaseErrorToSpanish({
      code: '2',
      message: 'Test purchase failure: no real transaction occurred',
    });
    expect(testFailure).toContain('No se pudo procesar el pago con la tienda');

    const travelSimFailure = mapPurchaseErrorToSpanish({
      code: '2',
      message: 'Purchase failure simulated successfully in Test Store.',
    });
    expect(travelSimFailure).toBe(testFailure);

    const networkErr = mapPurchaseErrorToSpanish({
      code: 'NETWORK_ERROR',
      message: 'Error performing request.',
    });
    expect(networkErr).toContain('Sin conexión a internet');
  });
});
