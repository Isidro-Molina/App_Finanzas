export type PaywallFeatureKey =
  | 'groups'
  | 'categories'
  | 'budgets'
  | 'currencies'
  | 'csv_range'
  | 'receipt_scans'
  | 'voice_entries'
  | 'pdf_import'
  | 'shortcuts'
  | 'general';

export const PLAN_LIMIT_TO_FEATURE: Record<string, PaywallFeatureKey> = {
  PLAN_LIMIT_GROUPS: 'groups',
  PLAN_LIMIT_CATEGORIES: 'categories',
  PLAN_LIMIT_BUDGETS: 'budgets',
  PLAN_LIMIT_CURRENCIES: 'currencies',
  PLAN_LIMIT_CSV_RANGE: 'csv_range',
  PLAN_LIMIT_RECEIPT_SCANS: 'receipt_scans',
  PLAN_LIMIT_VOICE_ENTRIES: 'voice_entries',
  PLAN_LIMIT_PDF_IMPORT: 'pdf_import',
  PLAN_LIMIT_SHORTCUTS_PRO: 'shortcuts',
};

export function extractPlanLimitFeature(error: unknown): PaywallFeatureKey | null {
  const err = error as {
    response?: {
      status?: number;
      data?: { code?: string };
    };
  };
  if (err?.response?.status !== 403) return null;
  const code = err?.response?.data?.code;
  if (typeof code === 'string' && code in PLAN_LIMIT_TO_FEATURE) {
    return PLAN_LIMIT_TO_FEATURE[code];
  }
  return null;
}
