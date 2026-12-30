import { NotificationsService } from './notifications.service';

describe('NotificationsService - Push Notifications via Expo Push API', () => {
  const originalFetch = global.fetch;
  const originalEnablePush = process.env.ENABLE_PUSH_IN_TESTS;

  const mockPrisma = {
    notification: {
      create: jest.fn(),
      createMany: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: {
      findMany: jest.fn(),
    },
    groupMember: {
      findMany: jest.fn(),
    },
  };

  let service: NotificationsService;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ENABLE_PUSH_IN_TESTS = 'true';
    service = new NotificationsService(mockPrisma as any);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalEnablePush === undefined) {
      delete process.env.ENABLE_PUSH_IN_TESTS;
    } else {
      process.env.ENABLE_PUSH_IN_TESTS = originalEnablePush;
    }
  });

  it('despacha push a Expo Push API para usuarios habilitados con token válido e incluye groupId', async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: 'user-2',
        expoPushToken: 'ExponentPushToken[abc123token]',
      },
      {
        id: 'user-invalid',
        expoPushToken: 'not-a-valid-token',
      },
    ]);

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ status: 'ok' }] }),
    });
    global.fetch = fetchMock;

    const result = await service.dispatchPushNotifications([
      {
        userId: 'user-2',
        title: 'Nuevo gasto en Viaje',
        message: 'Juan agregó Cena ($12.000)',
        type: 'GROUP_EXPENSE',
        relatedId: 'group-99',
      },
      {
        userId: 'user-invalid',
        title: 'Nuevo gasto en Viaje',
        message: 'No debería enviarse',
        type: 'GROUP_EXPENSE',
        relatedId: 'group-99',
      },
    ]);

    expect(result).toEqual({ sent: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual([
      {
        to: 'ExponentPushToken[abc123token]',
        sound: 'default',
        title: 'Nuevo gasto en Viaje',
        body: 'Juan agregó Cena ($12.000)',
        data: {
          type: 'GROUP_EXPENSE',
          relatedId: 'group-99',
          groupId: 'group-99',
        },
      },
    ]);
  });

  it('no llama a Expo Push API si ningún usuario tiene token habilitado', async () => {
    mockPrisma.user.findMany.mockResolvedValue([]);
    const fetchMock = jest.fn();
    global.fetch = fetchMock;

    const result = await service.dispatchPushNotifications([
      {
        userId: 'user-muted',
        title: 'Alerta',
        message: 'Sin token',
        type: 'BUDGET_ALERT',
      },
    ]);

    expect(result).toEqual({ sent: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
