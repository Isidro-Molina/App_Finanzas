import {
  AppNotification,
  countUnreadNotifications,
  formatNotificationTime,
  getNotificationPeriod,
  groupNotificationsByPeriod,
  isActionableGroupInvite,
  isMemberSuggestionNotification,
  restoreNotificationInList,
} from '../notifications';

const makeNotification = (
  overrides: Partial<AppNotification>,
): AppNotification => ({
  id: 'n-1',
  title: 'Nuevo gasto en el grupo',
  message: 'Ana cargó $12.000',
  isRead: false,
  type: 'GROUP_EXPENSE',
  relatedId: 'g-1',
  createdAt: '2026-12-28T15:00:00.000Z',
  ...overrides,
});

describe('notifications utils', () => {
  const now = new Date(2026, 11, 28, 18, 0, 0); // 28 dic 2026 18:00 local

  describe('getNotificationPeriod y groupNotificationsByPeriod', () => {
    it('agrupa en Hoy, Esta semana y Anteriores omitiendo secciones vacías', () => {
      const todayItem = makeNotification({
        id: 'n-today',
        createdAt: new Date(2026, 11, 28, 10, 30, 0).toISOString(),
      });
      const weekItem = makeNotification({
        id: 'n-week',
        createdAt: new Date(2026, 11, 25, 12, 0, 0).toISOString(),
      });
      const olderItem = makeNotification({
        id: 'n-older',
        createdAt: new Date(2026, 11, 10, 9, 0, 0).toISOString(),
      });

      const sections = groupNotificationsByPeriod(
        [todayItem, weekItem, olderItem],
        now,
      );

      expect(sections.map((s) => s.key)).toEqual([
        'today',
        'this_week',
        'older',
      ]);
      expect(sections.map((s) => s.title)).toEqual([
        'Hoy',
        'Esta semana',
        'Anteriores',
      ]);
      expect(sections[0].data).toEqual([todayItem]);
      expect(sections[1].data).toEqual([weekItem]);
      expect(sections[2].data).toEqual([olderItem]);

      const onlyToday = groupNotificationsByPeriod([todayItem], now);
      expect(onlyToday).toHaveLength(1);
      expect(onlyToday[0].key).toBe('today');
    });

    it('clasifica fechas inválidas en Anteriores', () => {
      expect(getNotificationPeriod('fecha-invalida', now)).toBe('older');
    });
  });

  describe('formatNotificationTime', () => {
    it('formatea tiempos relativos recientes, ayer y fechas anteriores', () => {
      expect(
        formatNotificationTime(
          new Date(2026, 11, 28, 17, 59, 40).toISOString(),
          now,
        ),
      ).toBe('Ahora');

      expect(
        formatNotificationTime(
          new Date(2026, 11, 28, 17, 45, 0).toISOString(),
          now,
        ),
      ).toBe('Hace 15 min');

      expect(
        formatNotificationTime(
          new Date(2026, 11, 28, 14, 0, 0).toISOString(),
          now,
        ),
      ).toBe('Hace 4 h');

      expect(
        formatNotificationTime(
          new Date(2026, 11, 27, 20, 0, 0).toISOString(),
          now,
        ),
      ).toBe('Ayer');

      expect(
        formatNotificationTime(
          new Date(2026, 11, 24, 10, 0, 0).toISOString(),
          now,
        ),
      ).toBe('Hace 4 d');

      expect(
        formatNotificationTime(
          new Date(2026, 11, 14, 10, 0, 0).toISOString(),
          now,
        ),
      ).toBe('14 dic');

      expect(
        formatNotificationTime(
          new Date(2025, 10, 5, 10, 0, 0).toISOString(),
          now,
        ),
      ).toBe('5 nov 2025');
    });
  });

  describe('helpers de tipo, conteo y rollback', () => {
    it('distingue invitaciones accionables de sugerencias de miembro', () => {
      const invite = makeNotification({
        type: 'GROUP_INVITE',
        title: 'Te invitaron a un grupo',
        inviteStatus: 'PENDING',
      });
      const suggestion = makeNotification({
        type: 'MEMBER_SUGGESTION',
        title: 'Sugerencia de miembro',
      });

      expect(isActionableGroupInvite(invite)).toBe(true);
      expect(isMemberSuggestionNotification(invite)).toBe(false);
      expect(isMemberSuggestionNotification(suggestion)).toBe(true);
      expect(isActionableGroupInvite(suggestion)).toBe(false);
    });

    it('cuenta notificaciones no leídas', () => {
      expect(
        countUnreadNotifications([
          makeNotification({ id: '1', isRead: false }),
          makeNotification({ id: '2', isRead: true }),
          makeNotification({ id: '3', isRead: false }),
        ]),
      ).toBe(2);
    });

    it('restaura una notificación sin duplicarla y manteniendo orden descendente', () => {
      const n1 = makeNotification({
        id: '1',
        createdAt: '2026-12-28T16:00:00.000Z',
      });
      const n2 = makeNotification({
        id: '2',
        createdAt: '2026-12-28T14:00:00.000Z',
      });
      const n3 = makeNotification({
        id: '3',
        createdAt: '2026-12-28T12:00:00.000Z',
      });

      const restored = restoreNotificationInList([n1, n3], n2, 1);
      expect(restored.map((n) => n.id)).toEqual(['1', '2', '3']);

      const noDup = restoreNotificationInList(restored, n2, 1);
      expect(noDup.map((n) => n.id)).toEqual(['1', '2', '3']);
    });
  });
});
