export const PLAN_TIERS = ['FREE', 'PRO'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const FREE_LIMITS = {
  maxActiveGroups: 3,
  maxCustomCategories: 3,
  maxBudgetsPerMonth: 2,
  maxVisibleCurrencies: 3,
  maxReceiptScansPerMonth: 3,
  maxVoiceEntriesPerMonth: 3,
} as const;

export const PLAN_LIMIT_CODES = {
  GROUPS: 'PLAN_LIMIT_GROUPS',
  CATEGORIES: 'PLAN_LIMIT_CATEGORIES',
  BUDGETS: 'PLAN_LIMIT_BUDGETS',
  CURRENCIES: 'PLAN_LIMIT_CURRENCIES',
  CSV_RANGE: 'PLAN_LIMIT_CSV_RANGE',
  RECEIPT_SCANS: 'PLAN_LIMIT_RECEIPT_SCANS',
  VOICE_ENTRIES: 'PLAN_LIMIT_VOICE_ENTRIES',
  PDF_IMPORT: 'PLAN_LIMIT_PDF_IMPORT',
  SHORTCUTS_PRO: 'PLAN_LIMIT_SHORTCUTS_PRO',
} as const;

export type PlanLimitCode =
  (typeof PLAN_LIMIT_CODES)[keyof typeof PLAN_LIMIT_CODES];

export function resolveTravelPassDays(
  productId?: string | null,
): number | null {
  if (!productId) return null;
  const normalized = productId.toLowerCase();
  if (
    normalized.includes('30d') ||
    normalized.includes('30_day') ||
    normalized.includes('30day') ||
    normalized.includes('travel_30') ||
    normalized.includes('viaje_30')
  ) {
    return 30;
  }
  if (
    normalized.includes('15d') ||
    normalized.includes('15_day') ||
    normalized.includes('15day') ||
    normalized.includes('travel_15') ||
    normalized.includes('viaje_15')
  ) {
    return 15;
  }
  if (
    normalized.includes('7d') ||
    normalized.includes('7_day') ||
    normalized.includes('7day') ||
    normalized.includes('travel_7') ||
    normalized.includes('viaje_7') ||
    normalized.includes('weekly') ||
    normalized.includes('semanal')
  ) {
    return 7;
  }
  return null;
}

export function getMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}
