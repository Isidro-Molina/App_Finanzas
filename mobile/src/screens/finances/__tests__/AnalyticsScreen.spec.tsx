import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { AnalyticsScreen } from '../AnalyticsScreen';
import apiClient from '../../../api/client';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 20, left: 0, right: 0 }),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn() }),
  useRoute: () => ({ params: { month: 12, year: 2026 } }),
}));

jest.mock('react-native-svg', () => {
  const { View, Text } = require('react-native');
  return {
    __esModule: true,
    default: View,
    Rect: View,
    Line: View,
    Text,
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

jest.mock('../../../utils/analytics', () => ({
  captureEvent: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  ChevronLeft: () => null,
  ChevronRight: () => null,
  TrendingUp: () => null,
  TrendingDown: () => null,
  BarChart3: () => null,
  AlertCircle: () => null,
}));

const MOCK_ANALYTICS = {
  year: 2026,
  month: 12,
  monthlyEvolution: Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    label: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][idx],
    income: idx === 11 ? 500000 : 400000,
    expense: idx === 11 ? 120000 : 100000,
    balance: idx === 11 ? 380000 : 300000,
    transactionCount: 5,
  })),
  monthComparison: {
    currentMonth: 12,
    currentYear: 2026,
    previousMonth: 11,
    previousYear: 2026,
    currentExpense: 120000,
    previousExpense: 100000,
    expenseDeltaPct: 20,
    currentIncome: 500000,
    previousIncome: 400000,
    incomeDeltaPct: 25,
    currentBalance: 380000,
    previousBalance: 300000,
  },
  annualTotals: {
    income: 4900000,
    expense: 1220000,
    balance: 3680000,
    avgMonthlyExpense: 101666.67,
    avgMonthlyIncome: 408333.33,
    savingsRatePct: 75.1,
  },
  monthlyCategories: [
    {
      categoryId: 'cat-1',
      name: 'Supermercado',
      icon: '#2563EB',
      total: 80000,
      count: 4,
      avgPerTx: 20000,
      sharePct: 66.7,
      previousMonthTotal: 60000,
      deltaPct: 33.3,
    },
  ],
  annualCategories: [
    {
      categoryId: 'cat-1',
      name: 'Supermercado',
      icon: '#2563EB',
      total: 900000,
      count: 48,
      avgPerTx: 18750,
      sharePct: 73.8,
      previousMonthTotal: null,
      deltaPct: null,
    },
    {
      categoryId: 'cat-2',
      name: 'Transporte',
      icon: '#10B981',
      total: 320000,
      count: 40,
      avgPerTx: 8000,
      sharePct: 26.2,
      previousMonthTotal: null,
      deltaPct: null,
    },
  ],
};

describe('AnalyticsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.get as jest.Mock).mockResolvedValue({ data: MOCK_ANALYTICS });
  });

  it('renderiza comparativa mensual, evolución anual y alterna tabla entre Mes y Año', async () => {
    await render(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('analytics-month-comparison')).toBeTruthy();
      expect(screen.getByTestId('analytics-annual-chart')).toBeTruthy();
      expect(screen.getByTestId('analytics-category-table')).toBeTruthy();
    });

    expect(screen.getByText('Supermercado')).toBeTruthy();
    expect(screen.queryByText('Transporte')).toBeNull();

    await fireEvent.press(screen.getByTestId('analytics-scope-year'));

    expect(screen.getByText('Transporte')).toBeTruthy();
  });
});
