import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react-native';
import { GroupsScreen } from '../GroupsScreen';
import apiClient from '../../../api/client';

const mockNavigate = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockOpenPaywall = jest.fn();
const mockRefreshStatus = jest.fn().mockResolvedValue(undefined);

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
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

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({ showAlert: mockShowAlert }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: false,
    limits: { groupsMax: 3 },
    openPaywall: mockOpenPaywall,
    refreshStatus: mockRefreshStatus,
  }),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  Users: () => null,
  Plus: () => null,
  X: () => null,
  Lock: () => null,
  ChevronRight: () => null,
}));

describe('GroupsScreen (rediseño Bloque 4B)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 'g-1',
          name: 'Viaje a Bariloche',
          isSettled: false,
          createdAt: '2026-12-20T10:00:00Z',
          members: [
            { user: { id: 'u1', name: 'Ana' } },
            { user: { id: 'u2', name: 'Luis' } },
          ],
        },
      ],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reemplaza el totalizador y el "+" del header por el botón principal "Nuevo grupo" y mantiene renglones limpios', async () => {
    await render(<GroupsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Viaje a Bariloche')).toBeTruthy();
    });

    expect(screen.queryByText('Grupos activos')).toBeNull();
    expect(screen.queryByText('Participantes totales')).toBeNull();
    expect(screen.getByTestId('new-group-button')).toBeTruthy();
    expect(screen.getByText('Nuevo grupo')).toBeTruthy();
    expect(screen.getByText('2 miembros')).toBeTruthy();
  });

  it('crea un grupo desde el modal sin placeholders innecesarios', async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { id: 'g-new' } });

    await render(<GroupsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('new-group-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('new-group-button'));

    const input = screen.getByTestId('create-group-name-input');
    expect(input.props.placeholder).toBeUndefined();

    await fireEvent.changeText(input, 'Asado del sábado');
    await fireEvent.press(screen.getByTestId('confirm-create-group-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/groups', {
        name: 'Asado del sábado',
      });
      expect(mockNavigate).toHaveBeenCalledWith('GroupDetail', {
        groupId: 'g-new',
      });
    });
  });

  it('hace auto-refresh al volver la app a primer plano (AppState)', async () => {
    let appStateHandler: ((nextState: AppStateStatus) => void) | null = null;
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateHandler = handler;
        return { remove: jest.fn() };
      });

    await render(<GroupsScreen />);

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      appStateHandler?.('background');
      appStateHandler?.('active');
    });

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledTimes(2);
    });
  });
});
