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
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockOpenPaywall = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: { groupId: 'group-1' } }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({
      data: {
        members: [
          { user: { id: 'u1', name: 'Ana', email: 'ana@test.com' }, role: 'ADMIN' },
          { user: { id: 'u2', name: 'Luis', email: 'luis@test.com' }, role: 'MEMBER' },
        ],
      },
    }),
    post: jest.fn().mockResolvedValue({ data: { id: 'exp-1' } }),
  },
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
  useDialog: () => ({ showAlert: mockShowAlert }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      { id: 'cat-otros', name: 'Otros', icon: '#64748B', type: 'EXPENSE' },
    ],
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({ openPaywall: mockOpenPaywall }),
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
}));

describe('AddGroupExpenseScreen (consistencia visual)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('usa el hero compacto de monto/moneda y envía el gasto grupal dividido por igual', async () => {
    await render(<AddGroupExpenseScreen />);

    await waitFor(() => {
      expect(screen.getByText('Ana')).toBeTruthy();
    });

    expect(screen.getByTestId('currency-selector-trigger')).toBeTruthy();
    expect(screen.queryByTestId('foreign-currency-conversion-box')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('amount-hero-input'), '10000');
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
});
