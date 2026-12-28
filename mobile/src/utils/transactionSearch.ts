export interface SearchableTransaction {
  amount: string | number;
  currency?: string;
  originalAmount?: string | number | null;
  description?: string | null;
  notes?: string | null;
  category?: {
    name?: string | null;
  } | null;
  expenseSplit?: {
    groupExpense?: {
      group?: {
        name?: string | null;
      } | null;
    } | null;
  } | null;
}

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function matchesAmountQuery(
  rawAmount: string | number | null | undefined,
  normalizedQuery: string,
  digitsQuery: string,
): boolean {
  if (rawAmount === null || rawAmount === undefined) return false;
  const num = Math.abs(Number(rawAmount));
  if (!Number.isFinite(num)) return false;

  const fixedStr = num.toFixed(2);
  const intStr = Math.trunc(num).toString();
  const formattedAr = num.toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  if (
    fixedStr.includes(normalizedQuery) ||
    intStr.includes(normalizedQuery) ||
    formattedAr.toLowerCase().includes(normalizedQuery)
  ) {
    return true;
  }

  if (digitsQuery.length > 0) {
    const cleanedFormatted = formattedAr.replace(/\./g, '').replace(',', '.');
    if (
      intStr.includes(digitsQuery) ||
      fixedStr.includes(digitsQuery) ||
      cleanedFormatted.includes(digitsQuery)
    ) {
      return true;
    }
  }

  return false;
}

export function filterTransactions<T extends SearchableTransaction>(
  transactions: T[],
  query: string,
): T[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return transactions;

  const cleanedNumeric = normalized.replace(/[$\s]/g, '');
  const numericNormalized = cleanedNumeric.includes(',')
    ? cleanedNumeric.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(cleanedNumeric)
      ? cleanedNumeric.replace(/\./g, '')
      : cleanedNumeric;
  const digitsQuery = /^\d+(\.\d+)?$/.test(numericNormalized)
    ? numericNormalized
    : '';

  return transactions.filter((tx) => {
    const description = normalizeSearchText(tx.description ?? '');
    if (description.includes(normalized)) return true;

    const notes = normalizeSearchText(tx.notes ?? '');
    if (notes.includes(normalized)) return true;

    const categoryName = normalizeSearchText(tx.category?.name ?? '');
    if (categoryName.includes(normalized)) return true;

    const groupName = normalizeSearchText(
      tx.expenseSplit?.groupExpense?.group?.name ?? '',
    );
    if (groupName && groupName.includes(normalized)) return true;

    const currency = normalizeSearchText(tx.currency ?? '');
    if (currency && currency.includes(normalized)) return true;

    if (matchesAmountQuery(tx.amount, normalized, digitsQuery)) return true;
    if (matchesAmountQuery(tx.originalAmount, normalized, digitsQuery)) {
      return true;
    }

    return false;
  });
}
