export interface DisplayableTransaction {
  id: string;
  description?: string | null;
  notes?: string | null;
  date: string;
  category?: {
    name?: string | null;
    icon?: string | null;
  } | null;
}

export interface TransactionTitleMeta {
  title: string;
  categoryName: string;
  hasCustomTitle: boolean;
}

export interface TransactionDayGroup<T extends DisplayableTransaction> {
  key: string;
  label: string;
  items: T[];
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

const LONG_MONTHS_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTransactionDisplayTitle(
  tx: Pick<DisplayableTransaction, 'description' | 'category'>,
): TransactionTitleMeta {
  const cleanTitle = (tx.description ?? '').trim();
  const categoryName = (tx.category?.name ?? '').trim() || 'Sin categoría';

  if (cleanTitle.length > 0) {
    return {
      title: cleanTitle,
      categoryName,
      hasCustomTitle: true,
    };
  }

  return {
    title: categoryName,
    categoryName,
    hasCustomTitle: false,
  };
}

export function formatShortDateChip(date: Date, now: Date = new Date()): string {
  const targetDay = startOfDay(date);
  const today = startOfDay(now);
  const diffDays = Math.round(
    (today.getTime() - targetDay.getTime()) / (24 * 60 * 60 * 1000),
  );
  const dayNum = date.getDate();
  const shortMonth = SHORT_MONTHS_ES[date.getMonth()];

  if (diffDays === 0) {
    return `Hoy, ${dayNum} ${shortMonth}`;
  }
  if (diffDays === 1) {
    return `Ayer, ${dayNum} ${shortMonth}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${dayNum} ${shortMonth}`;
  }
  return `${dayNum} ${shortMonth} ${date.getFullYear()}`;
}

export function formatDaySectionLabel(
  date: Date,
  now: Date = new Date(),
): string {
  const targetDay = startOfDay(date);
  const today = startOfDay(now);
  const diffDays = Math.round(
    (today.getTime() - targetDay.getTime()) / (24 * 60 * 60 * 1000),
  );
  const dayNum = date.getDate();
  const longMonth = LONG_MONTHS_ES[date.getMonth()];

  if (diffDays === 0) return 'Hoy';
  if (diffDays === 1) return 'Ayer';
  if (date.getFullYear() === now.getFullYear()) {
    return `${dayNum} de ${longMonth}`;
  }
  return `${dayNum} de ${longMonth} ${date.getFullYear()}`;
}

export function formatCompactTime(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function groupTransactionsByDay<T extends DisplayableTransaction>(
  transactions: T[],
  now: Date = new Date(),
): TransactionDayGroup<T>[] {
  const groups: TransactionDayGroup<T>[] = [];
  const indexByKey = new Map<string, number>();

  for (const tx of transactions) {
    const parsed = new Date(tx.date);
    const validDate = isNaN(parsed.getTime()) ? now : parsed;
    const key = getLocalDayKey(validDate);
    const existingIdx = indexByKey.get(key);

    if (existingIdx !== undefined) {
      groups[existingIdx].items.push(tx);
    } else {
      indexByKey.set(key, groups.length);
      groups.push({
        key,
        label: formatDaySectionLabel(validDate, now),
        items: [tx],
      });
    }
  }

  return groups;
}
