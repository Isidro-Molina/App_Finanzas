import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { ShortcutsSettingsScreen } from '../ShortcutsSettingsScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockOpenPaywall = jest.fn();
const mockToast = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockShowConfirm = jest.fn().mockResolvedValue(true);
let mockIsPro = false;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  API_URL: 'http://localhost:3000/api/v1',
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      bgSubtle: '#F1F5F9',
      brand: '#2563EB',
      brandLight: '#EFF6FF',
      border: '#E2E8F0',
      borderSubtle: '#F1F5F9',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    showConfirm: mockShowConfirm,
    toast: mockToast,
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: mockIsPro,
    openPaywall: mockOpenPaywall,
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  awaitDashboardRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  KeyRound: () => null,
  Copy: () => null,
  RefreshCw: () => null,
  Trash2: () => null,
  Zap: () => null,
  CreditCard: () => null,
  Mail: () => null,
  Lock: () => null,
  ExternalLink: () => null,
  Play: () => null,
  ShieldCheck: () => null,
}));

describe('ShortcutsSettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPro = false;
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: { hasToken: false, isPro: false },
    });
  });

  it('genera, copia y revoca el token personal y bloquea Apple Pay / Mails en Gratis', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { token: 'sc_generated_token_1234567890abcdef' },
    });
    (apiClient.delete as jest.Mock).mockResolvedValueOnce({
      data: { revoked: true },
    });

    await render(<ShortcutsSettingsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('shortcut-rotate-token-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('shortcut-rotate-token-button'));

    await waitFor(() => {
      expect(screen.getByTestId('shortcut-visible-token')).toBeTruthy();
      expect(
        screen.getByText('sc_generated_token_1234567890abcdef'),
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('shortcut-copy-token-button'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
      'sc_generated_token_1234567890abcdef',
    );

    // En plan Gratis, Apple Pay y Mails abren el Paywall
    await fireEvent.press(screen.getByTestId('shortcut-install-apple-pay-button'));
    expect(mockOpenPaywall).toHaveBeenCalledWith('shortcuts');

    await fireEvent.press(screen.getByTestId('shortcut-install-email-button'));
    expect(mockOpenPaywall).toHaveBeenCalledTimes(2);

    // Revocar token
    await fireEvent.press(screen.getByTestId('shortcut-revoke-token-button'));
    await waitFor(() => {
      expect(apiClient.delete).toHaveBeenCalledWith(
        '/integrations/shortcut-token',
      );
      expect(screen.queryByTestId('shortcut-visible-token')).toBeNull();
    });
  });
});
