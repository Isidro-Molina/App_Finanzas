import type { CurrencyCode } from './exchangeRates';

export type PaymentMethodCurrency = 'ALL' | CurrencyCode;

export interface PaymentMethod {
  id: string;
  bank: string;
  alias: string;
  currency?: PaymentMethodCurrency;
  isDefault?: boolean;
}

export interface PaymentUserLike {
  regionCode?: string | null;
  paymentAlias?: string | null;
  paymentBank?: string | null;
  paymentMethods?: PaymentMethod[] | null;
}

export interface BankAppMeta {
  label: string;
  schemeUrl: string | null;
}

const KNOWN_BANK_SCHEMES: Array<{ match: string[]; label: string; schemeUrl: string }> = [
  { match: ['mercado pago', 'mercadopago', 'mp'], label: 'Mercado Pago', schemeUrl: 'mercadopago://' },
  { match: ['brubank'], label: 'Brubank', schemeUrl: 'brubank://' },
  { match: ['uala'], label: 'Ualá', schemeUrl: 'uala://' },
  { match: ['modo'], label: 'MODO', schemeUrl: 'modo://' },
  { match: ['galicia', 'banco galicia'], label: 'Galicia', schemeUrl: 'bancogalicia://' },
  { match: ['santander', 'santander rio'], label: 'Santander', schemeUrl: 'santander://' },
  { match: ['bbva', 'frances'], label: 'BBVA', schemeUrl: 'bbva://' },
  { match: ['naranja x', 'naranjax'], label: 'Naranja X', schemeUrl: 'naranjax://' },
  { match: ['personal pay', 'personalpay'], label: 'Personal Pay', schemeUrl: 'personalpay://' },
  { match: ['nubank'], label: 'Nubank', schemeUrl: 'nubank://' },
  { match: ['revolut'], label: 'Revolut', schemeUrl: 'revolut://' },
  { match: ['wise'], label: 'Wise', schemeUrl: 'wise://' },
];

function normalizeBankName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function getBankAppMeta(bankName?: string | null): BankAppMeta {
  const clean = bankName?.trim() ?? '';
  if (!clean) {
    return { label: 'Mercado Pago', schemeUrl: 'mercadopago://' };
  }

  const normalized = normalizeBankName(clean);
  for (const entry of KNOWN_BANK_SCHEMES) {
    if (entry.match.some((m) => normalized === m || normalized.includes(m))) {
      return { label: clean, schemeUrl: entry.schemeUrl };
    }
  }

  return { label: clean, schemeUrl: null };
}

export function getUserPaymentMethods(user?: PaymentUserLike | null): PaymentMethod[] {
  if (!user) return [];

  if (Array.isArray(user.paymentMethods) && user.paymentMethods.length > 0) {
    return user.paymentMethods
      .filter((m) => Boolean(m && (m.alias?.trim() || m.bank?.trim())))
      .map((m, idx) => ({
        id: m.id || `pm-${idx + 1}`,
        bank: m.bank?.trim() || '',
        alias: m.alias?.trim() || '',
        currency: m.currency ?? 'ALL',
        isDefault: Boolean(m.isDefault),
      }));
  }

  const alias = user.paymentAlias?.trim() ?? '';
  const bank = user.paymentBank?.trim() ?? '';
  if (alias || bank) {
    return [
      {
        id: 'default',
        bank,
        alias,
        currency: 'ALL',
        isDefault: true,
      },
    ];
  }

  return [];
}

/**
 * Devuelve la lista de bancos/billeteras propios del deudor (sin duplicados, principal primero)
 * para construir el boton dinamico "Copiar Alias y abrir <Mi Banco>".
 */
export function getDebtorBankOptions(user?: PaymentUserLike | null): BankAppMeta[] {
  const methods = getUserPaymentMethods(user);
  const sorted = [...methods].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));

  const seen = new Set<string>();
  const banks: BankAppMeta[] = [];

  for (const m of sorted) {
    if (!m.bank) continue;
    const key = normalizeBankName(m.bank);
    if (seen.has(key)) continue;
    seen.add(key);
    banks.push(getBankAppMeta(m.bank));
  }

  if (banks.length === 0 && user?.paymentBank?.trim()) {
    banks.push(getBankAppMeta(user.paymentBank.trim()));
  }

  if (banks.length === 0 && (!user?.regionCode || user.regionCode === 'AR')) {
    banks.push({ label: 'Mercado Pago', schemeUrl: 'mercadopago://' });
  }

  return banks;
}
