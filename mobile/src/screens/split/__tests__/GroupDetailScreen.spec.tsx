import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react-native';
import { GroupDetailScreen } from '../GroupDetailScreen';
import apiClient from '../../../api/client';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockShowConfirm = jest.fn().mockResolvedValue(true);
const mockToast = jest.fn();

let mockCurrentUser = { id: 'u1', name: 'Ana', email: 'ana@test.com' };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: { groupId: 'group-1' } }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => cb(), [cb]);
  },
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true }),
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

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockCurrentUser }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    showConfirm: mockShowConfirm,
    toast: mockToast,
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  registerGroupDetailRefresh: jest.fn(() => () => {}),
  wasGroupJustSynced: jest.fn(() => false),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  UserPlus: () => null,
  Receipt: () => null,
  Scale: () => null,
  ArrowRight: () => null,
  CheckCircle2: () => null,
  Users: () => null,
  Plus: () => null,
  X: () => null,
  Pencil: () => null,
  LogOut: () => null,
  Crown: () => null,
  Trash2: () => null,
  Send: () => null,
  Camera: () => null,
  ImagePlus: () => null,
  Check: () => null,
  Clock: () => null,
  Eye: () => null,
  Wallet: () => null,
  List: () => null,
  Percent: () => null,
  RotateCcw: () => null,
}));

const sampleGroup = {
  id: 'group-1',
  name: 'Viaje a Brasil',
  description: 'Gastos compartidos',
  isSettled: false,
  strictPayments: false,
  createdBy: { id: 'u1', name: 'Ana', email: 'ana@test.com' },
  members: [
    {
      userId: 'u1',
      role: 'ADMIN',
      user: {
        id: 'u1',
        name: 'Ana',
        email: 'ana@test.com',
        paymentAlias: 'ana.mp',
        paymentBank: 'Mercado Pago',
      },
    },
    {
      userId: 'u2',
      role: 'MEMBER',
      user: {
        id: 'u2',
        name: 'Luis',
        email: 'luis@test.com',
      },
    },
  ],
};

const sampleForeignExpense = {
  id: 'exp-brl',
  description: 'Cena en la playa',
  amount: '40000.00',
  currency: 'BRL',
  originalAmount: '200.00',
  exchangeRate: '200.00',
  rateType: 'BRL',
  date: '2026-12-27T20:00:00Z',
  paidById: 'u1',
  categoryId: 'cat-comida',
  category: { id: 'cat-comida', name: 'Comida', icon: '#2563EB', type: 'EXPENSE' },
  paidBy: {
    id: 'u1',
    name: 'Ana',
    paymentAlias: 'ana.mp',
    paymentBank: 'Mercado Pago',
  },
  splits: [
    {
      id: 'split-u1',
      userId: 'u1',
      amountOwed: '20000.00',
      isPaid: true,
      paidCurrency: 'BRL',
      user: { id: 'u1', name: 'Ana' },
    },
    {
      id: 'split-u2',
      userId: 'u2',
      amountOwed: '20000.00',
      isPaid: false,
      paidCurrency: null,
      user: { id: 'u2', name: 'Luis' },
    },
  ],
  items: [],
};

const sampleBalance = {
  isSettled: false,
  balances: [
    { userId: 'u1', name: 'Ana', net: 20000 },
    { userId: 'u2', name: 'Luis', net: -20000 },
  ],
  transactions: [
    {
      from: { id: 'u2', name: 'Luis' },
      to: { id: 'u1', name: 'Ana', paymentAlias: 'ana.mp' },
      amount: 20000,
    },
  ],
};

describe('GroupDetailScreen (rediseño Bloque 4B)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentUser = { id: 'u1', name: 'Ana', email: 'ana@test.com' };
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/groups/group-1') return Promise.resolve({ data: sampleGroup });
      if (url === '/groups/group-1/expenses')
        return Promise.resolve({ data: [sampleForeignExpense] });
      if (url === '/groups/group-1/balance')
        return Promise.resolve({ data: sampleBalance });
      return Promise.resolve({ data: [] });
    });
  });

  it('muestra indicador de progreso de pago por gasto y evita doble loader en pull-to-refresh', async () => {
    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByText('Cena en la playa')).toBeTruthy();
    });

    expect(screen.getByTestId('expense-progress-exp-brl')).toBeTruthy();
    expect(screen.getByText('1/2 pagados')).toBeTruthy();

    // Disparar pull-to-refresh y verificar que no aparece el banner duplicado
    const scroll = screen.getByTestId('group-detail-scroll');
    const refreshControl = scroll.props.refreshControl;
    await act(async () => {
      refreshControl.props.onRefresh();
    });

    expect(screen.queryByTestId('group-updating-banner')).toBeNull();
  });

  it('simplifica el flujo de cobro en moneda extranjera para el pagador con Confirmar cobro y selector limpio', async () => {
    (apiClient.patch as jest.Mock).mockResolvedValue({
      data: { isPaid: true, paidCurrency: 'BRL' },
    });

    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('expense-card-exp-brl')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('expense-card-exp-brl'));

    // Bottom sheet scrolleable y botones viejos confusos eliminados
    expect(screen.getByTestId('expense-detail-scrollview')).toBeTruthy();
    expect(screen.queryByText(/Pagó en ARS/)).toBeNull();
    expect(screen.queryByText(/Pagó en BRL/)).toBeNull();

    // Botón de editar visible para quien cargó el gasto
    expect(screen.getByTestId('edit-expense-button')).toBeTruthy();

    // Tocar Confirmar cobro abre selector limpio de moneda dentro del sheet
    await fireEvent.press(
      screen.getByTestId('confirm-collection-button-split-u2'),
    );
    expect(screen.getByTestId('confirm-payment-currency-panel')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('confirm-currency-option-BRL'));
    await fireEvent.press(screen.getByTestId('confirm-payment-submit-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        '/groups/group-1/expenses/exp-brl/splits/split-u2/toggle-paid',
        { paidCurrency: 'BRL' },
      );
    });
  });

  it('muestra flujo único "Saldar" al deudor y oculta "Editar gasto" a quien no lo cargó', async () => {
    mockCurrentUser = { id: 'u2', name: 'Luis', email: 'luis@test.com' };

    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('expense-card-exp-brl')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('expense-card-exp-brl'));

    expect(screen.queryByTestId('edit-expense-button')).toBeNull();
    expect(screen.queryByText(/Pagó en ARS/)).toBeNull();
    expect(screen.queryByText(/Pagó en BRL/)).toBeNull();

    await fireEvent.press(screen.getByTestId('settle-split-button-split-u2'));

    expect(mockNavigate).toHaveBeenCalledWith(
      'SettleDebt',
      expect.objectContaining({
        groupId: 'group-1',
        amountArs: 20000,
      }),
    );
  });

  it('muestra tarjeta de resumen personal y explicación de transferencias sugeridas en la pestaña Saldos', async () => {
    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('tab-balance')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('tab-balance'));

    expect(screen.getByTestId('personal-balance-summary-card')).toBeTruthy();
    expect(screen.getByText(/Te deben/)).toBeTruthy();
    expect(
      screen.getByTestId('suggested-transfers-explanation'),
    ).toBeTruthy();
  });

  it('quita placeholders innecesarios en modales de invitar y editar grupo', async () => {
    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('invite-member-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('invite-member-button'));
    expect(
      screen.getByTestId('invite-member-email-input').props.placeholder,
    ).toBeUndefined();

    await fireEvent.press(screen.getByTestId('edit-group-button'));
    expect(
      screen.getByTestId('edit-group-name-input').props.placeholder,
    ).toBeUndefined();
    expect(
      screen.getByTestId('edit-group-desc-input').props.placeholder,
    ).toBeUndefined();
  });

  it('bloquea las demás acciones y el cierre del sheet mientras un pedido de pago está en curso', async () => {
    const expenseWithTwoPaid = {
      ...sampleForeignExpense,
      id: 'exp-ars-paid',
      currency: 'ARS',
      originalAmount: null,
      exchangeRate: null,
      rateType: null,
      splits: [
        {
          id: 'split-u1',
          userId: 'u1',
          amountOwed: '10000.00',
          isPaid: true,
          paidCurrency: 'ARS',
          user: { id: 'u1', name: 'Ana' },
        },
        {
          id: 'split-u2',
          userId: 'u2',
          amountOwed: '10000.00',
          isPaid: true,
          paidCurrency: 'ARS',
          user: { id: 'u2', name: 'Luis' },
        },
        {
          id: 'split-u3',
          userId: 'u3',
          amountOwed: '10000.00',
          isPaid: true,
          paidCurrency: 'ARS',
          user: { id: 'u3', name: 'Carla' },
        },
      ],
    };

    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/groups/group-1') return Promise.resolve({ data: sampleGroup });
      if (url === '/groups/group-1/expenses')
        return Promise.resolve({ data: [expenseWithTwoPaid] });
      if (url === '/groups/group-1/balance')
        return Promise.resolve({ data: sampleBalance });
      return Promise.resolve({ data: [] });
    });

    let resolvePatch!: (v: any) => void;
    (apiClient.patch as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePatch = resolve;
        }),
    );

    await render(<GroupDetailScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('expense-card-exp-ars-paid')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('expense-card-exp-ars-paid'));

    // Iniciar desmarcado del primer split (queda pendiente la promesa)
    const pendingPress = fireEvent.press(
      screen.getByTestId('mark-pending-button-split-u2'),
    );

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledTimes(1);
      expect(
        screen.getByTestId('mark-pending-button-split-u3').props
          .accessibilityState?.disabled,
      ).toBe(true);
      expect(
        screen.getByTestId('edit-expense-button').props.accessibilityState
          ?.disabled,
      ).toBe(true);
      expect(
        screen.getByTestId('expense-detail-close-button').props
          .accessibilityState?.disabled,
      ).toBe(true);
      expect(
        screen.getByTestId('expense-detail-backdrop').props.accessibilityState
          ?.disabled,
      ).toBe(true);
    });

    expect(screen.getByTestId('expense-detail-sheet')).toBeTruthy();

    await act(async () => {
      resolvePatch({ data: { isPaid: false, paidCurrency: null } });
      await pendingPress;
    });
  });

  it('actualiza el detalle del grupo automáticamente al volver la app a primer plano (AppState)', async () => {
    let appStateHandler: ((nextState: AppStateStatus) => void) | null = null;
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateHandler = handler;
        return { remove: jest.fn() };
      });

    try {
      await render(<GroupDetailScreen />);

      await waitFor(() => {
        expect(screen.getByText('Cena en la playa')).toBeTruthy();
      });

      const initialCalls = (apiClient.get as jest.Mock).mock.calls.length;

      await act(async () => {
        appStateHandler?.('background');
        appStateHandler?.('active');
      });

      await waitFor(() => {
        expect((apiClient.get as jest.Mock).mock.calls.length).toBeGreaterThan(
          initialCalls,
        );
      });
    } finally {
      spy.mockRestore();
    }
  });
});
