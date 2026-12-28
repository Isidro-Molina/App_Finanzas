export interface DisplayableTransactionGroupSplit {
  id?: string;
  paidCurrency?: string | null;
  groupExpense?: {
    id?: string;
    group?: {
      id?: string;
      name?: string | null;
    } | null;
  } | null;
}

export interface DisplayableTransaction {
  id: string;
  description?: string | null;
  notes?: string | null;
  date: string;
  category?: {
    name?: string | null;
    icon?: string | null;
  } | null;
  expenseSplit?: DisplayableTransactionGroupSplit | null;
}

export interface TransactionTitleMeta {
  title: string;
  categoryName: string;
  hasCustomTitle: boolean;
  groupName: string | null;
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getTransactionGroupName(
  tx: Pick<DisplayableTransaction, 'expenseSplit'>,
): string | null {
  const raw = (tx.expenseSplit?.groupExpense?.group?.name ?? '').trim();
  return raw.length > 0 ? raw : null;
}

function stripLegacyGroupSuffix(title: string, groupName: string | null): string {
  if (!title || !groupName) return title;
  const escaped = escapeRegExp(groupName);
  const suffixRegex = new RegExp(`\\s*\\(${escaped}(?:\\s*·[^)]+)?\\)\\s*$`, 'i');
  return title.replace(suffixRegex, '').trim();
}

export function getTransactionDisplayTitle(
  tx: Pick<DisplayableTransaction, 'description' | 'category' | 'expenseSplit'>,
): TransactionTitleMeta {
  const groupName = getTransactionGroupName(tx);
  const rawTitle = (tx.description ?? '').trim();
  const cleanTitle = stripLegacyGroupSuffix(rawTitle, groupName);
  const categoryName = (tx.category?.name ?? '').trim() || 'Sin categoría';

  if (cleanTitle.length > 0) {
    return {
      title: cleanTitle,
      categoryName,
      hasCustomTitle: true,
      groupName,
    };
  }

  return {
    title: categoryName,
    categoryName,
    hasCustomTitle: false,
    groupName,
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
