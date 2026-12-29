import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { SettingsScreen } from '../SettingsScreen';

const mockNavigate = jest.fn();
const mockLogout = jest.fn();
const mockToggleTheme = jest.fn();
const mockToggleNotifications = jest.fn().mockResolvedValue(true);
const mockOpenPaywall = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Isidro Molina',
      email: 'isidro@finova.app',
      avatarUrl: 'data:image/jpeg;base64,AAAA',
      regionCode: 'AR',
      paymentBank: 'Mercado Pago',
      paymentAlias: 'isidro.mp',
      visibleCurrencies: ['ARS', 'USD', 'EUR'],
    },
    logout: mockLogout,
  }),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    toggleTheme: mockToggleTheme,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      bgSubtle: '#EFF6FF',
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
  useDialog: () => ({ toast: jest.fn() }),
}));

jest.mock('../../../context/NotificationPrefsContext', () => ({
  useNotificationPrefs: () => ({
    notificationsEnabled: true,
    toggleNotifications: mockToggleNotifications,
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: false,
    openPaywall: mockOpenPaywall,
  }),
}));

jest.mock('../../../components/settings/SupportSheets', () => ({
  HelpCenterModal: () => null,
  TermsPrivacyModal: () => null,
}));

jest.mock('../../../components/settings/RateAppModal', () => ({
  RateAppModal: () => null,
}));

jest.mock('lucide-react-native', () => ({
  Lock: () => null,
  Bell: () => null,
  Moon: () => null,
  Tag: () => null,
  BarChart2: () => null,
  HelpCircle: () => null,
  Star: () => null,
  FileText: () => null,
  LogOut: () => null,
  ChevronRight: () => null,
  Trash2: () => null,
  Landmark: () => null,
  Coins: () => null,
  Crown: () => null,
  Upload: () => null,
  Zap: () => null,
}));

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('muestra tarjeta compacta de perfil en Cuenta sin fila redundante de Email, limpia Preferencias y renombra Automatizaciones', async () => {
    await render(<SettingsScreen />);

    // Tarjeta compacta de perfil con foto, nombre y email clickeable a EditProfile
    expect(screen.getByTestId('settings-profile-card')).toBeTruthy();
    expect(screen.getByTestId('settings-profile-avatar-image')).toBeTruthy();
    expect(screen.getByText('Isidro Molina')).toBeTruthy();
    expect(screen.getByText('isidro@finova.app')).toBeTruthy();

    // No existe la fila redundante "Email" ni la fila separada "Editar perfil"
    expect(screen.queryByText('Email')).toBeNull();
    expect(screen.queryByText('Editar perfil')).toBeNull();
    expect(screen.getByText('Cambiar contraseña')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('settings-profile-card'));
    expect(mockNavigate).toHaveBeenCalledWith('EditProfile');

    // En Preferencias no se muestra texto sobrante a la derecha de Datos de cobro ni Monedas visibles
    expect(screen.getByText('Datos de cobro y región')).toBeTruthy();
    expect(screen.getByText('Monedas visibles')).toBeTruthy();
    expect(screen.queryByText('Mercado Pago')).toBeNull();
    expect(screen.queryByText('ARS · USD · EUR')).toBeNull();

    // Renombrado de "Atajos de iOS" a "Automatizaciones"
    expect(screen.queryByText('Atajos de iOS')).toBeNull();
    expect(screen.getByText('Automatizaciones')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('settings-automations-row'));
    expect(mockNavigate).toHaveBeenCalledWith('ShortcutsSettings');
  });
});
