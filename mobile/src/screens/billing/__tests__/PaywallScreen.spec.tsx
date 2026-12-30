import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import { PaywallScreen } from '../PaywallScreen';
import { FALLBACK_PACKAGES } from '../../../context/SubscriptionContext';

const mockPurchasePackage = jest.fn();
const mockRestorePurchases = jest.fn();
let mockSubscriptionState: any;

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../context/subscriptionContextBase', () => {
  const actual = jest.requireActual('../../../context/subscriptionContextBase');
  return {
    ...actual,
    useSubscription: () => mockSubscriptionState,
  };
});

jest.mock('../../../context/SubscriptionContext', () => {
  const actual = jest.requireActual('../../../context/SubscriptionContext');
  return {
    ...actual,
    useSubscription: () => mockSubscriptionState,
  };
});

jest.mock('../../../context/ThemeContext', () => ({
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

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

describe('PaywallScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPurchasePackage.mockResolvedValue(true);
    mockRestorePurchases.mockResolvedValue(true);
    mockSubscriptionState = {
      isPro: false,
      planTier: 'FREE',
      expiresAt: null,
      activeProductId: null,
      packages: FALLBACK_PACKAGES,
      purchasing: false,
      restoring: false,
      paywallFeedback: null,
      clearPaywallFeedback: jest.fn(),
      purchasePackage: mockPurchasePackage,
      restorePurchases: mockRestorePurchases,
    };
  });

  it('muestra Plan Pro por defecto, permite cambiar a Plan Viaje (7 dias) y muestra Restaurar compras + links legales', async () => {
    const onClose = jest.fn();
    await render(
      <PaywallScreen visible featureKey="groups" onClose={onClose} />,
    );

    expect(screen.getByText('Creá grupos sin límites')).toBeTruthy();
    expect(screen.getByText('Plan Pro Anual')).toBeTruthy();
    expect(screen.getByText('Plan Pro Mensual')).toBeTruthy();
    expect(screen.getByText('Restaurar compras')).toBeTruthy();
    expect(screen.getByText('Política de Privacidad')).toBeTruthy();
    expect(screen.getByText('Términos de Uso (EULA)')).toBeTruthy();

    // Cambiar a Plan Viaje (semanal / 7 dias)
    await fireEvent.press(screen.getByTestId('paywall-tab-travel'));

    expect(screen.getByText('Plan Viaje (7 días)')).toBeTruthy();

    // Seleccionar pase semanal y comprar
    await fireEvent.press(screen.getByTestId('paywall-package-weekly'));
    await fireEvent.press(screen.getByTestId('paywall-purchase-button'));

    await waitFor(() => {
      expect(mockPurchasePackage).toHaveBeenCalledWith('weekly');
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('ejecuta restorePurchases al tocar Restaurar compras y abre el link de EULA', async () => {
    const onClose = jest.fn();
    await render(
      <PaywallScreen visible featureKey="general" onClose={onClose} />,
    );

    await fireEvent.press(screen.getByTestId('paywall-eula-link'));
    await waitFor(() => {
      expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
        'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/',
      );
    });

    await fireEvent.press(screen.getByTestId('paywall-restore-button'));
    await waitFor(() => {
      expect(mockRestorePurchases).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('muestra feedback inline dentro del Paywall y estado activo cuando isPro es true', async () => {
    mockSubscriptionState = {
      ...mockSubscriptionState,
      isPro: true,
      planTier: 'PRO',
      expiresAt: '2027-01-31T23:59:59.000Z',
      activeProductId: 'monthly',
      paywallFeedback: {
        type: 'info',
        title: 'Sin compras activas',
        message: 'No encontramos suscripciones activas.',
      },
    };

    await render(
      <PaywallScreen visible featureKey="general" onClose={jest.fn()} />,
    );

    expect(screen.getByTestId('paywall-pro-active-card')).toBeTruthy();
    expect(screen.getByText('Tu Plan Pro está activo')).toBeTruthy();
    expect(screen.getByText('Tu plan actual')).toBeTruthy();
    expect(screen.getByText('Incluido en tu plan')).toBeTruthy();
    expect(screen.getByTestId('paywall-feedback-banner')).toBeTruthy();
    expect(screen.getByText('Sin compras activas')).toBeTruthy();
  });
});
