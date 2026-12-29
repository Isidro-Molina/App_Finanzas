import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { VisibleCurrenciesScreen } from '../VisibleCurrenciesScreen';
import apiClient from '../../../api/client';
import { SUPPORTED_CURRENCIES } from '../../../utils/exchangeRates';

const mockGoBack = jest.fn();
const mockSetUserData = jest.fn().mockResolvedValue(undefined);
const mockRefreshStatus = jest.fn().mockResolvedValue(undefined);
const mockOpenPaywall = jest.fn();
const mockToast = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    patch: jest.fn(),
  },
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Isidro',
      email: 'isidro@finova.app',
      visibleCurrencies: ['ARS', 'USD'],
    },
    setUserData: mockSetUserData,
  }),
}));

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
    toast: mockToast,
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: false,
    openPaywall: mockOpenPaywall,
    refreshStatus: mockRefreshStatus,
  }),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Check: () => null,
  Coins: () => null,
  Lock: () => null,
}));

describe('VisibleCurrenciesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lista las monedas en orden alfabetico y muestra el pop-up flotante de guardar apenas hay cambios', async () => {
    (apiClient.patch as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 'user-1',
        name: 'Isidro',
        email: 'isidro@finova.app',
        visibleCurrencies: ['ARS', 'USD', 'BRL'],
      },
    });

    await render(<VisibleCurrenciesScreen />);

    // Verificar orden alfabetico estricto de los codigos
    const rows = screen.getAllByTestId(/^currency-row-/);
    const renderedCodes = rows.map((r) =>
      String(r.props.testID).replace('currency-row-', ''),
    );
    const expectedSorted = [...SUPPORTED_CURRENCIES]
      .map((c) => c.code)
      .sort((a, b) => a.localeCompare(b));
    expect(renderedCodes).toEqual(expectedSorted);

    // Sin cambios -> no aparece el pop-up flotante
    expect(screen.queryByTestId('visible-currencies-save-popup')).toBeNull();

    // Tocar BRL -> aparece el pop-up flotante de guardar al instante
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    expect(screen.getByTestId('visible-currencies-save-popup')).toBeTruthy();

    // Si deshacemos el cambio -> el pop-up desaparece
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    expect(screen.queryByTestId('visible-currencies-save-popup')).toBeNull();

    // Volvemos a activar BRL y guardamos desde el pop-up flotante
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    await fireEvent.press(screen.getByTestId('save-visible-currencies-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith('/users/me', {
        visibleCurrencies: ['ARS', 'USD', 'BRL'],
      });
      expect(mockSetUserData).toHaveBeenCalled();
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
