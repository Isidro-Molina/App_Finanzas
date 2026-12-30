import React from 'react';
import { Animated, AppState, AppStateStatus } from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { NotificationsScreen } from '../NotificationsScreen';
import apiClient from '../../../api/client';
import { AppNotification } from '../../../utils/notifications';

const mockNavigate = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockShowConfirm = jest.fn().mockResolvedValue(true);
const mockToast = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => cb(), [cb]);
  },
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light' },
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
  useDialog: () => ({
    showAlert: mockShowAlert,
    showConfirm: mockShowConfirm,
    toast: mockToast,
  }),
}));

jest.mock('lucide-react-native', () => ({
  AlertCircle: () => null,
  AlertTriangle: () => null,
  BellOff: () => null,
  Check: () => null,
  CheckCheck: () => null,
  ChevronRight: () => null,
  MoreHorizontal: () => null,
  Receipt: () => null,
  RefreshCw: () => null,
  Trash2: () => null,
  Trophy: () => null,
  Users: () => null,
}));

const hoursAgoIso = (hours: number) =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

const daysAgoIso = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const createFixtures = (): AppNotification[] => [
  {
    id: 'n-invite',
    title: 'Te invitaron a un grupo',
    message: 'Ana te invitó al grupo "Viaje Sur".',
    isRead: false,
    type: 'GROUP_INVITE',
    relatedId: 'group-1',
    createdAt: new Date().toISOString(),
    inviteStatus: 'PENDING',
  },
  {
    id: 'n-expense',
    title: 'Nuevo gasto en Casa',
    message: 'Luis cargó Supermercado por $25.000.',
    isRead: false,
    type: 'GROUP_EXPENSE',
    relatedId: 'group-2',
    createdAt: daysAgoIso(3),
  },
  {
    id: 'n-budget',
    title: 'Presupuesto superado',
    message: 'Superaste el límite mensual de Salidas.',
    isRead: true,
    type: 'BUDGET_ALERT',
    relatedId: null,
    createdAt: daysAgoIso(14),
  },
];

describe('NotificationsScreen (rediseño Bloque 4C)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Ejecutar animaciones de forma inmediata en tests
    jest.spyOn(Animated, 'timing').mockImplementation(
      () =>
        ({
          start: (cb?: (result: { finished: boolean }) => void) => {
            cb?.({ finished: true });
          },
          stop: jest.fn(),
          reset: jest.fn(),
        }) as any,
    );
    jest.spyOn(Animated, 'spring').mockImplementation(
      () =>
        ({
          start: (cb?: (result: { finished: boolean }) => void) => {
            cb?.({ finished: true });
          },
          stop: jest.fn(),
          reset: jest.fn(),
        }) as any,
    );
    (apiClient.get as jest.Mock).mockResolvedValue({ data: createFixtures() });
    (apiClient.patch as jest.Mock).mockResolvedValue({ data: {} });
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: {} });
    (apiClient.post as jest.Mock).mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('agrupa por Hoy / Esta semana / Anteriores, distingue no leídas y reemplaza botones del header por menú limpio', async () => {
    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('notifications-section-today')).toBeTruthy();
    });

    expect(screen.getByText('Hoy')).toBeTruthy();
    expect(screen.getByText('Esta semana')).toBeTruthy();
    expect(screen.getByText('Anteriores')).toBeTruthy();

    // Jerarquía visual: no leídas muestran barra y punto; leídas no
    expect(screen.getByTestId('notification-unread-bar-n-invite')).toBeTruthy();
    expect(screen.getByTestId('notification-unread-dot-n-invite')).toBeTruthy();
    expect(screen.queryByTestId('notification-unread-bar-n-budget')).toBeNull();
    expect(screen.queryByTestId('notification-unread-dot-n-budget')).toBeNull();

    // Header limpio sin botón "Vaciar", subtítulo redundante ni disclaimer de swipe
    expect(screen.queryByText('Vaciar')).toBeNull();
    expect(screen.queryByText('Marcar leídas')).toBeNull();
    expect(screen.queryByText('2 sin leer')).toBeNull();
    expect(
      screen.queryByText(
        'Deslizá una notificación hacia la izquierda para eliminarla',
      ),
    ).toBeNull();
    expect(screen.getByTestId('notifications-actions-button')).toBeTruthy();
    expect(screen.getByText('Sin leer (2)')).toBeTruthy();
    expect(onUnreadChange).toHaveBeenCalledWith(2);

    // Filtro Sin leer oculta notificaciones leídas
    await fireEvent.press(screen.getByTestId('notifications-filter-unread'));
    expect(screen.getByTestId('notification-card-n-invite')).toBeTruthy();
    expect(screen.queryByTestId('notification-card-n-budget')).toBeNull();
  });

  it('elimina una notificación por swipe de forma optimista y sin diálogo de confirmación', async () => {
    let resolveDelete: (() => void) | null = null;
    (apiClient.delete as jest.Mock).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('swipe-delete-btn-n-expense')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('swipe-delete-btn-n-expense'));

    // Desaparece al instante antes de que responda la API y sin confirmar
    expect(mockShowConfirm).not.toHaveBeenCalled();
    expect(screen.queryByTestId('notification-card-n-expense')).toBeNull();
    expect(apiClient.delete).toHaveBeenCalledWith('/notifications/n-expense');
    expect(onUnreadChange).toHaveBeenLastCalledWith(1);

    await act(async () => {
      resolveDelete?.();
    });
  });

  it('revierte la eliminación optimista y notifica si falla la API', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (apiClient.delete as jest.Mock).mockRejectedValueOnce(
      new Error('Network error'),
    );

    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('swipe-delete-btn-n-expense')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('swipe-delete-btn-n-expense'));

    await waitFor(() => {
      expect(screen.getByTestId('notification-card-n-expense')).toBeTruthy();
    });

    expect(mockToast).toHaveBeenCalledWith(
      'No se pudo eliminar la notificación',
    );
    expect(onUnreadChange).toHaveBeenLastCalledWith(2);
  });

  it('marca todas como leídas optimísticamente desde el menú de acciones', async () => {
    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('notifications-actions-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('notifications-actions-button'));
    expect(screen.getByTestId('notifications-actions-sheet')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('action-mark-all-read'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith('/notifications/read-all');
    });

    expect(screen.queryByTestId('notification-unread-bar-n-invite')).toBeNull();
    expect(onUnreadChange).toHaveBeenLastCalledWith(0);
    expect(mockToast).toHaveBeenCalledWith('Todas marcadas como leídas');
  });

  it('revierte el marcado masivo como leídas si falla la API', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (apiClient.patch as jest.Mock).mockRejectedValueOnce(
      new Error('Server down'),
    );

    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('notifications-actions-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('notifications-actions-button'));
    await fireEvent.press(screen.getByTestId('action-mark-all-read'));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        'No se pudieron marcar como leídas',
      );
    });

    expect(screen.getByTestId('notification-unread-bar-n-invite')).toBeTruthy();
    expect(onUnreadChange).toHaveBeenLastCalledWith(2);
  });

  it('elimina todas tras confirmar y revierte si falla la API', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (apiClient.delete as jest.Mock).mockRejectedValueOnce(new Error('Fail'));

    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('notifications-actions-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('notifications-actions-button'));
    await fireEvent.press(screen.getByTestId('action-clear-all'));

    await waitFor(() => {
      expect(mockShowConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Eliminar todas',
          destructive: true,
        }),
      );
      expect(mockToast).toHaveBeenCalledWith(
        'No se pudieron eliminar las notificaciones',
      );
    });

    expect(screen.getByTestId('notification-card-n-invite')).toBeTruthy();
    expect(onUnreadChange).toHaveBeenLastCalledWith(2);
  });

  it('elimina notificaciones leídas optimísticamente desde el menú de acciones', async () => {
    await render(<NotificationsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('notifications-actions-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('notifications-actions-button'));
    await fireEvent.press(screen.getByTestId('action-clear-read'));

    expect(screen.queryByTestId('notification-card-n-budget')).toBeNull();
    expect(screen.getByTestId('notification-card-n-invite')).toBeTruthy();
    expect(apiClient.delete).toHaveBeenCalledWith(
      '/notifications?onlyRead=true',
    );
  });

  it('acepta una invitación optimísticamente sin recarga bloqueante y abre el grupo', async () => {
    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('invite-accept-n-invite')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('invite-accept-n-invite'));

    // Cambia inmediatamente a estado aceptado y actualiza badge
    expect(
      screen.getByTestId('invite-status-accepted-n-invite'),
    ).toBeTruthy();
    expect(screen.queryByTestId('invite-accept-n-invite')).toBeNull();
    expect(onUnreadChange).toHaveBeenLastCalledWith(1);

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/groups/group-1/invitations/accept',
      );
      expect(mockNavigate).toHaveBeenCalledWith('Grupos', {
        screen: 'GroupDetail',
        params: { groupId: 'group-1' },
      });
    });

    // No hace una recarga GET bloqueante adicional tras aceptar
    expect(apiClient.get).toHaveBeenCalledTimes(1);
  });

  it('revierte el rechazo de invitación si falla la API y muestra el error', async () => {
    (apiClient.post as jest.Mock).mockRejectedValueOnce({
      response: { data: { message: 'La invitación ya venció' } },
    });

    await render(<NotificationsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('invite-reject-n-invite')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('invite-reject-n-invite'));

    await waitFor(() => {
      expect(mockShowAlert).toHaveBeenCalledWith({
        title: 'Error',
        message: 'La invitación ya venció',
      });
    });

    // Se restauraron los botones de invitación pendiente
    expect(screen.getByTestId('invite-accept-n-invite')).toBeTruthy();
    expect(screen.getByTestId('invite-reject-n-invite')).toBeTruthy();
  });

  it('marca como leída optimísticamente al tocar una notificación y navega al destino', async () => {
    const onUnreadChange = jest.fn();
    await render(<NotificationsScreen onUnreadChange={onUnreadChange} />);

    await waitFor(() => {
      expect(screen.getByTestId('notification-card-n-expense')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('notification-card-n-expense'));

    expect(
      screen.queryByTestId('notification-unread-bar-n-expense'),
    ).toBeNull();
    expect(onUnreadChange).toHaveBeenLastCalledWith(1);
    expect(apiClient.patch).toHaveBeenCalledWith(
      '/notifications/n-expense/read',
    );
    expect(mockNavigate).toHaveBeenCalledWith('Grupos', {
      screen: 'GroupDetail',
      params: expect.objectContaining({ groupId: 'group-2' }),
    });
  });

  it('actualiza en silencio al volver la app a primer plano (AppState)', async () => {
    let appStateHandler: ((nextState: AppStateStatus) => void) | null = null;
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateHandler = handler;
        return { remove: jest.fn() };
      });

    await render(<NotificationsScreen />);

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

  it('muestra alerta de límite de grupos si un usuario Gratis intenta aceptar invitación con 3 grupos activos (AUD3-18)', async () => {
    (apiClient.post as jest.Mock).mockRejectedValueOnce({
      response: {
        status: 403,
        data: {
          code: 'PLAN_LIMIT_GROUPS',
          message: 'El plan Gratis permite hasta 3 grupos activos.',
        },
      },
    });
    mockShowConfirm.mockResolvedValueOnce(false);

    await render(<NotificationsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('invite-accept-n-invite')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('invite-accept-n-invite'));

    await waitFor(() => {
      expect(mockShowConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Límite de grupos alcanzado',
          confirmText: 'Ver planes Pro',
        }),
      );
    });

    // La invitación vuelve a estado pendiente
    expect(screen.getByTestId('invite-accept-n-invite')).toBeTruthy();
  });
});
