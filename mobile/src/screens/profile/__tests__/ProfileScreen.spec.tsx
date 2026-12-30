import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ProfileScreen } from '../ProfileScreen';
import apiClient from '../../../api/client';

let mockIsDark = false;
let mockUser: any = {
  id: 'user-1',
  name: 'Isidro Molina',
  email: 'isidro@finova.app',
  avatarUrl: 'data:image/jpeg;base64,AAAABBBB',
};

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate }),
    useFocusEffect: (cb: () => void) => {
      ReactLib.useEffect(() => {
        cb();
      }, [cb]);
    },
  };
});

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return {
    LinearGradient: ({ children, colors, testID, style }: any) => (
      <View testID={testID} style={style} accessibilityHint={JSON.stringify(colors)}>
        {children}
      </View>
    ),
  };
});

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: mockIsDark,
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

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  Award: () => null,
  BarChart2: () => null,
  CheckCircle2: () => null,
  Crown: () => null,
  Flame: () => null,
  Globe: () => null,
  ShieldCheck: () => null,
  Sliders: () => null,
  Sparkles: () => null,
  Tag: () => null,
  Target: () => null,
  TrendingUp: () => null,
  Trophy: () => null,
  UserPlus: () => null,
  Users: () => null,
  X: () => null,
  Zap: () => null,
}));

describe('ProfileScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsDark = false;
    mockUser = {
      id: 'user-1',
      name: 'Isidro Molina',
      email: 'isidro@finova.app',
      avatarUrl: 'data:image/jpeg;base64,AAAABBBB',
    };

    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/groups') return Promise.resolve({ data: [{ id: 'g1' }, { id: 'g2' }] });
      if (url === '/users/me/achievements') {
        return Promise.resolve({
          data: [
            {
              code: 'FIRST_STEP',
              title: 'Primer Paso',
              description: 'Registrá tu primer movimiento.',
              category: 'HABIT',
              icon: 'Sparkles',
              color: '#3B82F6',
              unlocked: true,
              unlockedAt: '2026-12-10T12:00:00.000Z',
              progress: 1,
              target: 1,
              progressLabel: 'Completado',
            },
            {
              code: 'CONSTANT_MONTH',
              title: 'Constante',
              description: 'Registrá al menos 15 gastos en un mismo mes.',
              category: 'HABIT',
              icon: 'BarChart2',
              color: '#2563EB',
              unlocked: false,
              unlockedAt: null,
              progress: 4,
              target: 15,
              progressLabel: '4 / 15',
            },
          ],
        });
      }
      return Promise.resolve({
        data: {
          totalIncome: 200000,
          totalExpense: 85000,
          balance: 115000,
          expenseCount: 9,
        },
      });
    });
  });

  it('usa paleta azul oficial, muestra foto sin edicion directa, Ahorrado con mes en curso y abre logros al instante', async () => {
    await render(<ProfileScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('profile-hero-gradient')).toBeTruthy();
    });

    const gradientColors = JSON.parse(
      screen.getByTestId('profile-hero-gradient').props.accessibilityHint,
    );
    expect(gradientColors).toEqual(['#1D4ED8', '#2563EB', '#3B82F6']);
    expect(gradientColors).not.toContain('#7C3AED');

    // Muestra foto de perfil en solo lectura (la edicion queda en Ajustes -> Editar perfil)
    expect(screen.getByTestId('profile-avatar-image')).toBeTruthy();
    expect(screen.queryByTestId('profile-avatar-button')).toBeNull();

    const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const currentShortMonth = SHORT_MONTHS[new Date().getMonth()];

    expect(screen.getByTestId('profile-stat-saved-label').props.children).toBe(
      `Ahorrado (${currentShortMonth})`,
    );
    expect(screen.getByTestId('profile-stat-saved-value').props.children).toBe('En curso');

    // No hace llamada redundante a /transactions?month=...
    const getUrls = (apiClient.get as jest.Mock).mock.calls.map((c) => c[0]);
    expect(getUrls.some((u: string) => u.startsWith('/transactions?'))).toBe(false);

    // Tocar logro abre el modal local instantaneo con detalle
    await fireEvent.press(screen.getByTestId('achievement-row-FIRST_STEP'));
    expect(screen.getByTestId('achievement-detail-modal')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('achievement-detail-close'));
    expect(screen.queryByTestId('achievement-detail-modal')).toBeNull();
  });
});
