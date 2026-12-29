import React from 'react';
import { Platform } from 'react-native';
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

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1', name: 'Isidro' } }),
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
  Check: () => null,
  X: () => null,
  ChevronRight: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
}));

describe('ShortcutsSettingsScreen', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPro = false;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'ios',
    });
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: { hasToken: false, isPro: false },
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalOS,
    });
  });

  it('en iOS muestra Automatizaciones con Apple Pay, genera/copia clave y permite desconectar', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { token: 'sc_generated_token_1234567890abcdef' },
    });
    (apiClient.delete as jest.Mock).mockResolvedValueOnce({
      data: { revoked: true },
    });

    await render(<ShortcutsSettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Automatizaciones')).toBeTruthy();
      expect(screen.getByTestId('shortcut-card-manual')).toBeTruthy();
      expect(screen.getByTestId('shortcut-card-applePay')).toBeTruthy();
      expect(screen.getByText('Conexión con tu iPhone')).toBeTruthy();
    });

    // En Gratis, Apple Pay y Mails abren Paywall
    await fireEvent.press(screen.getByTestId('shortcut-card-applePay'));
    expect(mockOpenPaywall).toHaveBeenCalledWith('shortcuts');

    await fireEvent.press(screen.getByTestId('shortcut-card-email'));
    expect(mockOpenPaywall).toHaveBeenCalledTimes(2);

    // Abrir configuracion guiada de Gasto rapido -> genera token automaticamente
    await fireEvent.press(screen.getByTestId('shortcut-card-manual'));

    await waitFor(() => {
      expect(screen.getByText('Configurar Gasto rápido')).toBeTruthy();
      expect(screen.getByTestId('shortcut-open-ios-button')).toBeTruthy();
      expect(apiClient.post).toHaveBeenCalledWith(
        '/integrations/shortcut-token/rotate',
      );
    });

    await fireEvent.press(screen.getByTestId('shortcut-copy-token-button'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
      'sc_generated_token_1234567890abcdef',
    );

    // Cerrar modal y desconectar desde tarjeta de conexion
    await fireEvent.press(screen.getByTestId('shortcut-modal-close'));
    await fireEvent.press(screen.getByTestId('shortcut-revoke-token-button'));

    await waitFor(() => {
      expect(apiClient.delete).toHaveBeenCalledWith(
        '/integrations/shortcut-token',
      );
    });
  });

  it('en Android adapta el contenido sin Apple Pay y expone la URL HTTP para apps de automatizacion', async () => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { token: 'sc_android_token_123456' },
    });

    await render(<ShortcutsSettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Automatizaciones')).toBeTruthy();
      expect(screen.getByText('Conexión en Android')).toBeTruthy();
      expect(screen.getByTestId('shortcut-card-manual')).toBeTruthy();
      expect(screen.getByTestId('shortcut-card-email')).toBeTruthy();
    });

    expect(screen.queryByTestId('shortcut-card-applePay')).toBeNull();

    await fireEvent.press(screen.getByTestId('shortcut-card-manual'));

    await waitFor(() => {
      expect(screen.getByTestId('shortcut-copy-url-android-button')).toBeTruthy();
      expect(screen.queryByTestId('shortcut-open-ios-button')).toBeNull();
    });

    await fireEvent.press(screen.getByTestId('shortcut-copy-url-android-button'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/integrations/shortcuts/manual',
    );
  });
});
