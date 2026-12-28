import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { DashboardScreen } from '../DashboardScreen';
import apiClient from '../../../api/client';

const mockNavigate = jest.fn();
const mockOpenPaywall = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, []);
  },
}));

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return {
    LinearGradient: ({ children, style }: any) => (
      <View style={style}>{children}</View>
    ),
  };
});

jest.mock('react-native-svg', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: View,
    G: View,
    Path: View,
    Circle: View,
  };
});

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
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
      income: '#059669',
      expense: '#EF4444',
    },
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: true,
    limits: { budgetsMax: null },
    openPaywall: mockOpenPaywall,
    refreshStatus: jest.fn(),
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: jest.fn(),
    showConfirm: jest.fn(),
    toast: jest.fn(),
  }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [],
    refreshCategories: jest.fn(),
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  registerDashboardRefresh: () => () => {},
  wasDashboardJustSynced: () => false,
}));

jest.mock('lucide-react-native', () => ({
  X: () => null,
  ChevronLeft: () => null,
  ChevronRight: () => null,
  ChevronDown: () => null,
  AlertCircle: () => null,
  RefreshCw: () => null,
  Search: () => null,
  Upload: () => null,
  List: () => null,
  Plus: () => null,
  AlignLeft: () => null,
  Pencil: () => null,
  Trash2: () => null,
  Lock: () => null,
  Users: () => null,
}));

const MOCK_SUMMARY = {
  month: 12,
  year: 2026,
  totalIncome: 500000,
  totalExpense: 44000,
  balance: 456000,
  expenseCount: 2,
  byCategory: [
    { name: 'Supermercado', icon: '#2563EB', total: 15000, type: 'EXPENSE' },
    { name: 'Servicios', icon: '#10B981', total: 29000, type: 'EXPENSE' },
  ],
};

const MOCK_TXS = [
  {
    id: 'tx-1',
    amount: '15000.00',
    currency: 'ARS',
    originalAmount: null,
    exchangeRate: null,
    rateType: null,
    description: 'Carrefour Express',
    notes: 'Compras de la semana',
    type: 'EXPENSE',
    date: '2026-12-27T14:30:00.000Z',
    category: { id: 'cat-1', name: 'Supermercado', icon: '#2563EB' },
    items: [
      { id: 'i1', name: 'Leche', quantity: 2, unitPrice: 2500, total: 5000 },
      { id: 'i2', name: 'Café', quantity: 1, unitPrice: 10000, total: 10000 },
    ],
  },
  {
    id: 'tx-2',
    amount: '29000.00',
    currency: 'USD',
    originalAmount: '20.00',
    exchangeRate: '1450.00',
    rateType: 'TARJETA',
    description: 'Spotify Premium (Casa Compartida)',
    notes: null,
    type: 'EXPENSE',
    date: '2026-12-27T10:00:00.000Z',
    category: { id: 'cat-2', name: 'Servicios', icon: '#10B981' },
    items: [],
    expenseSplit: {
      id: 'split-2',
      paidCurrency: 'USD',
      groupExpense: {
        id: 'ge-2',
        group: { id: 'g-1', name: 'Casa Compartida' },
      },
    },
  },
  {
    id: 'tx-3',
    amount: '500000.00',
    currency: 'ARS',
    originalAmount: null,
    exchangeRate: null,
    rateType: null,
    description: null,
    notes: null,
    type: 'INCOME',
    date: '2026-12-26T09:00:00.000Z',
    category: { id: 'cat-3', name: 'Sueldo', icon: '#059669' },
    items: [],
  },
];

describe('DashboardScreen (rediseño)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url.startsWith('/transactions/summary')) {
        return Promise.resolve({ data: MOCK_SUMMARY });
      }
      if (url.startsWith('/transactions')) {
        return Promise.resolve({ data: MOCK_TXS });
      }
      if (url.startsWith('/budgets')) {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: [] });
    });
  });

  it('muestra gastos, ingresos y balance del mes y diferencia título real del gasto, categoría, ítems y moneda extranjera', async () => {
    await render(<DashboardScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-total-spent')).toBeTruthy();
    });

    expect(screen.getByTestId('dashboard-total-income')).toBeTruthy();
    expect(screen.getByTestId('dashboard-balance')).toBeTruthy();

    // Título real del gasto vs categoría separada
    expect(screen.getByTestId('tx-title-tx-1').props.children).toBe(
      'Carrefour Express',
    );
    expect(screen.getByTestId('tx-category-badge-tx-1')).toBeTruthy();
    expect(screen.getByTestId('tx-items-badge-tx-1')).toBeTruthy();
    expect(screen.getByTestId('tx-notes-badge-tx-1')).toBeTruthy();

    // Moneda extranjera + gasto proveniente de grupo (limpia paréntesis y muestra tag + cinta)
    expect(screen.getByTestId('tx-title-tx-2').props.children).toBe(
      'Spotify Premium',
    );
    expect(screen.getByTestId('tx-currency-badge-tx-2')).toBeTruthy();
    expect(screen.getByTestId('tx-group-badge-tx-2')).toBeTruthy();
    expect(screen.getByTestId('tx-group-ribbon-tx-2')).toBeTruthy();

    // Sin descripción propia: usa categoría como título sin duplicar badge
    expect(screen.getByTestId('tx-title-tx-3').props.children).toBe('Sueldo');
    expect(screen.queryByTestId('tx-category-badge-tx-3')).toBeNull();
  });

  it('filtra movimientos por tipo y por búsqueda en texto o notas', async () => {
    await render(<DashboardScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('tx-row-tx-1')).toBeTruthy();
    });

    // Filtro por Ingresos
    await fireEvent.press(screen.getByTestId('filter-type-INCOME'));
    expect(screen.queryByTestId('tx-row-tx-1')).toBeNull();
    expect(screen.getByTestId('tx-row-tx-3')).toBeTruthy();

    // Volver a Todos y buscar por nota
    await fireEvent.press(screen.getByTestId('filter-type-ALL'));
    await fireEvent.changeText(
      screen.getByTestId('dashboard-search-input'),
      'semana',
    );
    expect(screen.getByTestId('tx-row-tx-1')).toBeTruthy();
    expect(screen.queryByTestId('tx-row-tx-2')).toBeNull();
  });
});
