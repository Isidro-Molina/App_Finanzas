import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { SettleDebtScreen, MP_REDIRECT_DELAY_MS } from '../SettleDebtScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
let mockRouteParams: any = {};
let mockAuthUser: any = {
  id: 'user-1',
  name: 'Isidro',
  regionCode: 'AR',
  paymentBank: 'Mercado Pago',
  paymentAlias: 'isidro.mp',
  paymentMethods: [
    { id: 'u1-pm1', bank: 'Mercado Pago', alias: 'isidro.mp', currency: 'ALL', isDefault: true },
  ],
};
const mockToast = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    patch: jest.fn(),
  },
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockAuthUser }),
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

jest.mock('../../../utils/syncEvents', () => ({
  awaitGroupDetailRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Copy: () => null,
  ExternalLink: () => null,
  CheckCircle2: () => null,
  Landmark: () => null,
  AlertCircle: () => null,
  Lock: () => null,
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

describe('SettleDebtScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockAuthUser = {
      id: 'user-1',
      name: 'Isidro',
      regionCode: 'AR',
      paymentBank: 'Mercado Pago',
      paymentAlias: 'isidro.mp',
      paymentMethods: [
        { id: 'u1-pm1', bank: 'Mercado Pago', alias: 'isidro.mp', currency: 'ALL', isDefault: true },
      ],
    };
    mockRouteParams = {
      groupId: 'group-1',
      groupName: 'Asado Finde',
      strictPayments: false,
      creditor: {
        id: 'user-2',
        name: 'Lucia',
        paymentAlias: 'lucia.mp',
        paymentBank: 'Mercado Pago',
      },
      amountArs: 12500,
      splits: [
        {
          expenseId: 'exp-1',
          splitId: 'split-1',
          description: 'Carniceria',
          amountOwed: 12500,
          currency: 'ARS',
        },
      ],
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('copia el alias, muestra toast de aviso y redirige al banco configurado del deudor tras 800ms', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);

    await render(<SettleDebtScreen />);

    expect(screen.getByText('lucia.mp')).toBeTruthy();
    expect(screen.getByText('Mercado Pago')).toBeTruthy();

    await fireEvent.press(screen.getByText('Copiar Alias y abrir Mercado Pago'));

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('lucia.mp');
    expect(mockToast).toHaveBeenCalledWith(
      'Alias copiado — redirigiendo a Mercado Pago...',
      expect.any(Object),
    );
    expect(openUrlSpy).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(MP_REDIRECT_DELAY_MS);
    });

    expect(openUrlSpy).toHaveBeenCalledWith('mercadopago://');
  });

  it('adapta dinamicamente el boton y el scheme al banco elegido por el deudor (ej: Brubank)', async () => {
    mockAuthUser = {
      id: 'user-1',
      name: 'Isidro',
      regionCode: 'AR',
      paymentBank: 'Brubank',
      paymentAlias: 'isidro.bru',
      paymentMethods: [
        { id: 'u1-pm1', bank: 'Brubank', alias: 'isidro.bru', currency: 'ALL', isDefault: true },
      ],
    };
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);

    await render(<SettleDebtScreen />);

    await fireEvent.press(screen.getByText('Copiar Alias y abrir Brubank'));

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('lucia.mp');
    expect(mockToast).toHaveBeenCalledWith(
      'Alias copiado — redirigiendo a Brubank...',
      expect.any(Object),
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(MP_REDIRECT_DELAY_MS);
    });

    expect(openUrlSpy).toHaveBeenCalledWith('brubank://');
  });

  it('permite elegir entre multiples cuentas del acreedor y copia el alias seleccionado', async () => {
    mockRouteParams.creditor.paymentMethods = [
      { id: 'c1', bank: 'Mercado Pago', alias: 'lucia.mp', currency: 'ARS', isDefault: true },
      { id: 'c2', bank: 'Galicia', alias: 'lucia.galicia', currency: 'USD', isDefault: false },
    ];

    await render(<SettleDebtScreen />);

    expect(screen.getByText('lucia.mp')).toBeTruthy();

    await fireEvent.press(screen.getByText('Galicia (USD)'));
    expect(screen.getByText('lucia.galicia')).toBeTruthy();

    await fireEvent.press(screen.getByText('Copiar'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('lucia.galicia');
  });

  it('muestra aviso claro sin crashear si la app bancaria no esta instalada', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('Unable to open URL'));

    await render(<SettleDebtScreen />);

    await fireEvent.press(screen.getByText('Copiar Alias y abrir Mercado Pago'));

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('lucia.mp');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(MP_REDIRECT_DELAY_MS);
    });

    expect(mockShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'No se pudo abrir Mercado Pago' }),
    );
  });

  it('copia el monto y permite marcar la deuda como pagada', async () => {
    (apiClient.patch as jest.Mock).mockResolvedValue({ data: { isPaid: true } });

    await render(<SettleDebtScreen />);

    await fireEvent.press(screen.getByText('Copiar monto'));
    await waitFor(() => {
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith('12500.00');
    });

    await fireEvent.press(screen.getByText('Ya transferí — Marcar como pagado'));
    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        '/groups/group-1/expenses/exp-1/splits/split-1/toggle-paid',
        { paidCurrency: 'ARS' },
      );
      expect(mockGoBack).toHaveBeenCalled();
    });
  });

  it('avisa cuando el acreedor no cargo Alias/CVU y permite marcar pagado manualmente', async () => {
    mockRouteParams.creditor.paymentAlias = null;
    mockRouteParams.creditor.paymentBank = null;
    mockRouteParams.creditor.paymentMethods = [];

    await render(<SettleDebtScreen />);

    expect(
      screen.getByText(/Lucia todavía no cargó su Alias o CVU/),
    ).toBeTruthy();
    expect(screen.queryByText('Copiar Alias y abrir Mercado Pago')).toBeNull();
    expect(screen.getByText('Ya transferí — Marcar como pagado')).toBeTruthy();
  });
});
