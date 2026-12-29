export type NotificationType =
  | 'GROUP_INVITE'
  | 'GROUP_EXPENSE'
  | 'MEMBER_SUGGESTION'
  | 'BUDGET_ALERT'
  | 'SYSTEM';

export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  type: NotificationType;
  relatedId: string | null;
  createdAt: string;
  /** Solo en GROUP_INVITE: estado actual de la invitación */
  inviteStatus?: InviteStatus;
}

export type NotificationPeriodKey = 'today' | 'this_week' | 'older';

export interface NotificationSection {
  key: NotificationPeriodKey;
  title: string;
  data: AppNotification[];
}

const SHORT_MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isMemberSuggestionNotification(
  n: Pick<AppNotification, 'type' | 'title'>,
): boolean {
  return (
    n.type === 'MEMBER_SUGGESTION' ||
    n.title.toLowerCase().includes('sugerencia')
  );
}

export function isActionableGroupInvite(
  n: Pick<AppNotification, 'type' | 'title' | 'inviteStatus'>,
): boolean {
  return (
    n.type === 'GROUP_INVITE' &&
    !isMemberSuggestionNotification(n) &&
    n.inviteStatus === 'PENDING'
  );
}

export function getNotificationPeriod(
  iso: string,
  now: Date = new Date(),
): NotificationPeriodKey {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'older';
  }

  const targetDay = startOfLocalDay(parsed);
  const today = startOfLocalDay(now);
  const diffDays = Math.round(
    (today.getTime() - targetDay.getTime()) / MS_PER_DAY,
  );

  if (diffDays <= 0) {
    return 'today';
  }
  if (diffDays < 7) {
    return 'this_week';
  }
  return 'older';
}

export function groupNotificationsByPeriod(
  items: AppNotification[],
  now: Date = new Date(),
): NotificationSection[] {
  const buckets: Record<NotificationPeriodKey, AppNotification[]> = {
    today: [],
    this_week: [],
    older: [],
  };

  for (const item of items) {
    const period = getNotificationPeriod(item.createdAt, now);
    buckets[period].push(item);
  }

  const ordered: Array<{ key: NotificationPeriodKey; title: string }> = [
    { key: 'today', title: 'Hoy' },
    { key: 'this_week', title: 'Esta semana' },
    { key: 'older', title: 'Anteriores' },
  ];

  return ordered
    .filter(({ key }) => buckets[key].length > 0)
    .map(({ key, title }) => ({
      key,
      title,
      data: buckets[key],
    }));
}

export function formatNotificationTime(
  iso: string,
  now: Date = new Date(),
): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const diffMs = now.getTime() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Ahora';
  if (diffMin < 60) return `Hace ${diffMin} min`;

  const targetDay = startOfLocalDay(parsed);
  const today = startOfLocalDay(now);
  const diffDays = Math.round(
    (today.getTime() - targetDay.getTime()) / MS_PER_DAY,
  );

  if (diffDays <= 0) {
    const hours = Math.max(1, Math.floor(diffMin / 60));
    return `Hace ${hours} h`;
  }
  if (diffDays === 1) {
    return 'Ayer';
  }
  if (diffDays < 7) {
    return `Hace ${diffDays} d`;
  }

  const day = parsed.getDate();
  const month = SHORT_MONTHS_ES[parsed.getMonth()];
  if (parsed.getFullYear() === now.getFullYear()) {
    return `${day} ${month}`;
  }
  return `${day} ${month} ${parsed.getFullYear()}`;
}

export function countUnreadNotifications(
  items: ReadonlyArray<Pick<AppNotification, 'isRead'>>,
): number {
  let count = 0;
  for (const item of items) {
    if (!item.isRead) count += 1;
  }
  return count;
}

/**
 * Reinserta una notificación eliminada optimísticamente si la API falla,
 * conservando su posición aproximada u orden cronológico descendente.
 */
export function restoreNotificationInList(
  current: AppNotification[],
  restored: AppNotification,
  originalIndex: number,
): AppNotification[] {
  if (current.some((item) => item.id === restored.id)) {
    return current;
  }
  const next = [...current];
  const clampedIndex = Math.max(0, Math.min(originalIndex, next.length));
  next.splice(clampedIndex, 0, restored);
  next.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  return next;
}
