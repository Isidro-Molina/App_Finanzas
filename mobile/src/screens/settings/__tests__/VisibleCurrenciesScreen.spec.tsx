import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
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
      visibleCurrencies: ['USD', 'ARS'],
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

  it('separa Monedas activas y Monedas para elegir en orden alfabetico y muestra Guardar cambios flotante al editar', async () => {
    (apiClient.patch as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 'user-1',
        name: 'Isidro',
        email: 'isidro@finova.app',
        visibleCurrencies: ['USD', 'ARS', 'BRL'],
      },
    });

    await render(<VisibleCurrenciesScreen />);

    expect(screen.getByText('Monedas activas')).toBeTruthy();
    expect(screen.getByText('Monedas para elegir')).toBeTruthy();

    // Seccion activas ordenada alfabeticamente: ARS, USD
    const activeRows = within(
      screen.getByTestId('active-currencies-section'),
    ).getAllByTestId(/^currency-row-/);
    expect(
      activeRows.map((r) => String(r.props.testID).replace('currency-row-', '')),
    ).toEqual(['ARS', 'USD']);

    // Seccion disponibles ordenada alfabeticamente (sin ARS ni USD)
    const availableRows = within(
      screen.getByTestId('available-currencies-section'),
    ).getAllByTestId(/^currency-row-/);
    const availableCodes = availableRows.map((r) =>
      String(r.props.testID).replace('currency-row-', ''),
    );
    const expectedAvailable = SUPPORTED_CURRENCIES.map((c) => c.code)
      .filter((c) => c !== 'ARS' && c !== 'USD')
      .sort((a, b) => a.localeCompare(b));
    expect(availableCodes).toEqual(expectedAvailable);

    // Sin cambios -> no aparece el boton flotante
    expect(screen.queryByTestId('visible-currencies-save-popup')).toBeNull();

    // Tocar BRL -> mantiene su lugar en la seccion hasta guardar y aparece "Guardar cambios"
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    expect(screen.getByTestId('visible-currencies-save-popup')).toBeTruthy();
    expect(screen.getByText('Guardar cambios')).toBeTruthy();

    const activeRowsWhileEditing = within(
      screen.getByTestId('active-currencies-section'),
    ).getAllByTestId(/^currency-row-/);
    expect(
      activeRowsWhileEditing.map((r) =>
        String(r.props.testID).replace('currency-row-', ''),
      ),
    ).toEqual(['ARS', 'USD']);
    expect(
      within(screen.getByTestId('available-currencies-section')).getByTestId(
        'currency-row-BRL',
      ),
    ).toBeTruthy();

    // Deshacer el cambio -> desaparece el boton flotante
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    expect(screen.queryByTestId('visible-currencies-save-popup')).toBeNull();

    // Volver a activar BRL y guardar
    await fireEvent.press(screen.getByTestId('currency-row-BRL'));
    await fireEvent.press(screen.getByTestId('save-visible-currencies-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith('/users/me', {
        visibleCurrencies: ['USD', 'ARS', 'BRL'],
      });
      expect(mockSetUserData).toHaveBeenCalled();
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
