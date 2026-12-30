import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { AddGroupExpenseScreen } from '../AddGroupExpenseScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockToast = jest.fn();
const mockOpenPaywall = jest.fn();
const mockRefreshStatus = jest.fn().mockResolvedValue(undefined);
let mockRouteParams: Record<string, any> = { groupId: 'group-1' };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, navigate: mockNavigate }),
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({
      data: {
        members: [
          {
            user: { id: 'u1', name: 'Ana', email: 'ana@test.com' },
            role: 'ADMIN',
          },
          {
            user: { id: 'u2', name: 'Luis', email: 'luis@test.com' },
            role: 'MEMBER',
          },
        ],
      },
    }),
    post: jest.fn().mockResolvedValue({ data: { id: 'exp-1' } }),
    patch: jest.fn().mockResolvedValue({ data: { id: 'exp-1' } }),
  },
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  requestMediaLibraryPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  launchCameraAsync: jest.fn().mockResolvedValue({ canceled: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

jest.mock('@react-native-community/datetimepicker', () => () => null);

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
      income: '#059669',
      expense: '#EF4444',
    },
  }),
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      regionCode: 'AR',
      visibleCurrencies: ['ARS', 'USD'],
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({ showAlert: mockShowAlert, toast: mockToast }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      { id: 'cat-otros', name: 'Otros', icon: '#64748B', type: 'EXPENSE' },
      { id: 'cat-comida', name: 'Comida', icon: '#2563EB', type: 'EXPENSE' },
    ],
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: false,
    limits: { scansUsed: 0, scansMax: 3 },
    openPaywall: mockOpenPaywall,
    refreshStatus: mockRefreshStatus,
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  awaitGroupDetailRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../utils/exchangeRates', () => {
  const actual = jest.requireActual('../../../utils/exchangeRates');
  return {
    ...actual,
    fetchExchangeRates: jest.fn().mockResolvedValue({
      TARJETA: {
        rateType: 'TARJETA',
        label: 'Dólar Tarjeta',
        currency: 'USD',
        buy: 1400,
        sell: 1450,
        updatedAt: '2026-12-27T12:00:00Z',
      },
    }),
  };
});

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Calendar: () => null,
  Clock: () => null,
  Users: () => null,
  Check: () => null,
  Store: () => null,
  X: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  RefreshCw: () => null,
  List: () => null,
  Plus: () => null,
  Trash2: () => null,
  ScanLine: () => null,
  Camera: () => null,
  Image: () => null,
  Lock: () => null,
}));

describe('AddGroupExpenseScreen (consistencia visual, edición, OCR y categoría rápida)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { groupId: 'group-1' };
  });

  it('usa el hero compacto de monto/moneda y envía el gasto grupal dividido por igual', async () => {
    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('Ana')).toBeTruthy();
    });

    expect(screen.getByTestId('currency-selector-trigger')).toBeTruthy();
    expect(screen.queryByTestId('foreign-currency-conversion-box')).toBeNull();

    await fireEvent.changeText(
      screen.getByTestId('amount-hero-input'),
      '10000',
    );
    await fireEvent.changeText(
      screen.getByTestId('group-expense-title-input'),
      'Asado del sábado',
    );
    await fireEvent.press(screen.getByTestId('save-group-expense-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/groups/group-1/expenses',
        expect.objectContaining({
          description: 'Asado del sábado',
          amount: '10000.00',
          currency: 'ARS',
          splits: [
            { userId: 'u1', amount: '5000.00' },
            { userId: 'u2', amount: '5000.00' },
          ],
        }),
      );
    });
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('permite escanear un ticket de prueba DEV y precargar los campos del gasto grupal', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: {
        merchant: 'Supermercado Día',
        amount: 18500,
        currency: 'ARS',
        suggestedCategoryId: 'cat-comida',
        items: [{ name: 'Fernet', quantity: 1, unitPrice: 18500 }],
      },
    });

    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('scan-receipt-open-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('scan-receipt-open-button'));
    await fireEvent.press(screen.getByTestId('scan-receipt-sample-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/transactions/scan-receipt/sample',
        {},
        { timeout: 30000 },
      );
      expect(
        screen.getByTestId('group-expense-title-input').props.value,
      ).toBe('Supermercado Día');
    });
  });

  it('navega a creación rápida de categoría de tipo EXPENSE desde "+ Nueva"', async () => {
    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('quick-add-category-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('quick-add-category-button'));
    expect(mockNavigate).toHaveBeenCalledWith('AddCategory', {
      defaultType: 'EXPENSE',
      lockType: true,
    });
  });

  it('permite editar un gasto grupal enviando PATCH al endpoint correspondiente', async () => {
    mockRouteParams = {
      groupId: 'group-1',
      expense: {
        id: 'exp-edit-1',
        description: 'Pizza inicial',
        amount: '12000.00',
        currency: 'ARS',
        date: '2026-12-27T21:00:00.000Z',
        categoryId: 'cat-comida',
        splits: [
          { userId: 'u1', amountOwed: '6000.00', isPaid: true },
          { userId: 'u2', amountOwed: '6000.00', isPaid: false },
        ],
        items: [],
      },
    };

    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('Editar gasto grupal')).toBeTruthy();
      expect(screen.getByText('Ana')).toBeTruthy();
    });

    expect(screen.queryByTestId('scan-receipt-open-button')).toBeNull();

    await fireEvent.changeText(
      screen.getByTestId('group-expense-title-input'),
      'Pizza y empanadas',
    );
    await fireEvent.press(screen.getByTestId('save-group-expense-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        '/groups/group-1/expenses/exp-edit-1',
        expect.objectContaining({
          description: 'Pizza y empanadas',
          amount: '12000.00',
          splits: [
            { userId: 'u1', amount: '6000.00' },
            { userId: 'u2', amount: '6000.00' },
          ],
        }),
      );
    });
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('bloquea edición de monto y splits cuando ya hay pagos confirmados por otros miembros', async () => {
    mockRouteParams = {
      groupId: 'group-1',
      expense: {
        id: 'exp-paid-1',
        description: 'Asado pago',
        amount: '20000.00',
        currency: 'ARS',
        date: '2026-12-27T21:00:00.000Z',
        categoryId: 'cat-comida',
        splits: [
          { userId: 'u1', amountOwed: '10000.00', isPaid: true },
          { userId: 'u2', amountOwed: '10000.00', isPaid: true },
        ],
        items: [],
      },
    };

    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('paid-splits-lock-banner')).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId('group-expense-title-input'),
      'Asado corregido',
    );
    await fireEvent.press(screen.getByTestId('save-group-expense-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        '/groups/group-1/expenses/exp-paid-1',
        expect.not.objectContaining({
          splits: expect.anything(),
          amount: expect.anything(),
        }),
      );
    });
  });

  it('precarga porcentajes por defecto del grupo y calcula los splits automáticamente al ingresar monto', async () => {
    mockRouteParams = { groupId: 'group-1' };
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        defaultSplitConfig: {
          mode: 'PERCENTAGE',
          participants: [
            { userId: 'u1', included: true, percentage: 70 },
            { userId: 'u2', included: true, percentage: 30 },
          ],
        },
        members: [
          {
            user: { id: 'u1', name: 'Ana', email: 'ana@test.com' },
            role: 'ADMIN',
          },
          {
            user: { id: 'u2', name: 'Luis', email: 'luis@test.com' },
            role: 'MEMBER',
          },
        ],
      },
    });

    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('default-split-applied-banner')).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId('group-expense-title-input'),
      'Alquiler',
    );
    await fireEvent.changeText(screen.getByTestId('amount-hero-input'), '10000');
    await fireEvent.press(screen.getByTestId('save-group-expense-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/groups/group-1/expenses',
        expect.objectContaining({
          description: 'Alquiler',
          amount: '10000.00',
          splits: [
            { userId: 'u1', amount: '7000.00' },
            { userId: 'u2', amount: '3000.00' },
          ],
        }),
      );
    });
  });
});
