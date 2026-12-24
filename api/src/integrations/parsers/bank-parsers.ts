import { TransactionType } from '@prisma/client';
import {
  normalizeSearchText,
  parseLocalizedAmount,
  sanitizeTextField,
} from 'src/finances/utils/category-matcher.util';

export interface ParsedBankEmail {
  bank: string;
  merchant: string;
  amount: number;
  currency: string;
  installments: number | null;
  type: TransactionType;
}

interface BankDefinition {
  name: string;
  senderPatterns: string[];
  textPatterns: string[];
}

const KNOWN_BANKS: BankDefinition[] = [
  {
    name: 'Mercado Pago',
    senderPatterns: ['mercadopago', 'mercadolibre'],
    textPatterns: ['mercado pago', 'mercadopago', 'merpago'],
  },
  {
    name: 'Galicia',
    senderPatterns: ['galicia', 'bancogalicia'],
    textPatterns: ['banco galicia', 'galicia'],
  },
  {
    name: 'Santander',
    senderPatterns: ['santander'],
    textPatterns: ['santander', 'supercuenta'],
  },
  {
    name: 'BBVA',
    senderPatterns: ['bbva'],
    textPatterns: ['bbva', 'frances'],
  },
  {
    name: 'Brubank',
    senderPatterns: ['brubank'],
    textPatterns: ['brubank'],
  },
  {
    name: 'Ualá',
    senderPatterns: ['uala'],
    textPatterns: ['uala'],
  },
  {
    name: 'Naranja X',
    senderPatterns: ['naranjax', 'naranja.com'],
    textPatterns: ['naranja x', 'tarjeta naranja'],
  },
  {
    name: 'MODO',
    senderPatterns: ['modo.com.ar'],
    textPatterns: ['pagaste con modo', 'modo'],
  },
  {
    name: 'Visa',
    senderPatterns: ['visa.com', 'prismamediosdepago'],
    textPatterns: ['visa', 'prisma'],
  },
  {
    name: 'Mastercard',
    senderPatterns: ['mastercard', 'masterconsultas'],
    textPatterns: ['mastercard', 'master'],
  },
  {
    name: 'American Express',
    senderPatterns: ['americanexpress', 'aexp.com'],
    textPatterns: ['american express', 'amex'],
  },
];

export function detectBankName(
  sender: string,
  subject: string,
  body: string,
): string {
  const normSender = normalizeSearchText(sender);
  const normContent = normalizeSearchText(`${subject} ${body}`);

  for (const bank of KNOWN_BANKS) {
    if (bank.senderPatterns.some((p) => normSender.includes(p))) {
      return bank.name;
    }
  }
  for (const bank of KNOWN_BANKS) {
    if (bank.textPatterns.some((p) => normContent.includes(p))) {
      return bank.name;
    }
  }
  return 'Banco';
}

export function extractAmountAndCurrency(
  text: string,
): { amount: number; currency: string } | null {
  // Ordered patterns prioritizing explicit currency symbols/codes near numbers
  const patterns: Array<{ regex: RegExp; currency?: string }> = [
    {
      regex: /(?:U\$S|US\$|USD)\s*\$?\s*(\d[\d.,]*\d|\d)/i,
      currency: 'USD',
    },
    {
      regex: /(?:EUR|€)\s*(\d[\d.,]*\d|\d)/i,
      currency: 'EUR',
    },
    {
      regex: /(?:BRL|R\$)\s*(\d[\d.,]*\d|\d)/i,
      currency: 'BRL',
    },
    {
      regex: /(?:ARS|AR\$|\$)\s*(\d[\d.,]*\d|\d)/i,
      currency: 'ARS',
    },
    {
      regex:
        /(?:importe|monto|total|pagaste|consumo|compra|transferiste|recibiste)\s*(?:de|:)?\s*(?:ARS|USD|EUR|BRL|U\$S|US\$|\$)?\s*(\d[\d.,]*\d|\d)/i,
    },
  ];

  for (const { regex, currency } of patterns) {
    const match = regex.exec(text);
    if (!match) continue;
    const val = parseLocalizedAmount(match[1]);
    if (val !== null && Math.abs(val) > 0) {
      let resolvedCurrency = currency ?? 'ARS';
      if (!currency) {
        const snippet = match[0].toUpperCase();
        if (
          snippet.includes('USD') ||
          snippet.includes('US$') ||
          snippet.includes('U$S')
        ) {
          resolvedCurrency = 'USD';
        } else if (snippet.includes('EUR') || snippet.includes('€')) {
          resolvedCurrency = 'EUR';
        } else if (snippet.includes('BRL') || snippet.includes('R$')) {
          resolvedCurrency = 'BRL';
        }
      }
      return {
        amount: +Math.abs(val).toFixed(2),
        currency: resolvedCurrency,
      };
    }
  }

  return null;
}

export function extractInstallments(text: string): number | null {
  const patterns = [
    /en\s+(\d{1,2})\s+cuotas?/i,
    /(\d{1,2})\s+cuotas?\s+(?:sin\s+inter[eé]s|fijas)?/i,
    /cuota\s+\d{1,2}\s*(?:de|\/)\s*(\d{1,2})/i,
  ];

  for (const regex of patterns) {
    const match = regex.exec(text);
    if (!match) continue;
    const n = Number(match[1]);
    if (Number.isInteger(n) && n >= 2 && n <= 48) {
      return n;
    }
  }
  return null;
}

export function extractMerchant(subject: string, body: string): string {
  const combined = `${subject}\n${body}`;

  const patterns = [
    /(?:comercio|establecimiento|local|destino|beneficiario)\s*:\s*([^\n\r.;,]+)/i,
    /(?:pagaste|compraste)\s+(?:(?:ARS|USD|EUR|BRL|U\$S|US\$|\$)\s*\d[\d.,]*\s+)?(?:a|en)\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ*._\-&' ]{2,60}?)(?:\s+(?:por|con|el|en\s+\d+\s+cuotas|usando|desde)|\s*[$.,\n\r]|$)/i,
    /(?:compra|consumo|pago)\s+(?:con\s+\w+\s+)?(?:a|en)\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ*._\-&' ]{2,60}?)(?:\s+(?:por|con|el|en\s+\d+\s+cuotas|usando|desde)|\s*[$.,\n\r]|$)/i,
    /(?:transferiste|enviaste)\s+.*?\s+a\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ*._\-&' ]{2,60}?)(?:\s+(?:por|con|el|desde)|\s*[$.,\n\r]|$)/i,
    /(?:recibiste)\s+.*?\s+de\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ*._\-&' ]{2,60}?)(?:\s+(?:por|con|el)|\s*[$.,\n\r]|$)/i,
  ];

  for (const regex of patterns) {
    const match = regex.exec(combined);
    if (!match || !match[1]) continue;
    const candidate = sanitizeTextField(match[1], 100);
    if (candidate.length >= 2 && !/^\d[\d.,]*$/.test(candidate)) {
      return candidate;
    }
  }

  const cleanSubject = sanitizeTextField(subject, 100);
  return cleanSubject || 'Consumo bancario';
}

export function detectEmailTransactionType(
  subject: string,
  body: string,
): TransactionType {
  const norm = normalizeSearchText(`${subject} ${body}`);
  if (
    norm.includes('recibiste una transferencia') ||
    norm.includes('recibiste dinero') ||
    norm.includes('te transfirio') ||
    norm.includes('acreditacion de haberes') ||
    norm.includes('te devolvieron') ||
    norm.includes('reintegro acreditado')
  ) {
    return 'INCOME';
  }
  return 'EXPENSE';
}

export function parseBankEmail(input: {
  subject: string;
  body: string;
  sender?: string;
}): ParsedBankEmail | null {
  const subject = input.subject || '';
  const body = input.body || '';
  const sender = input.sender || '';

  const amountInfo =
    extractAmountAndCurrency(subject) ??
    extractAmountAndCurrency(body) ??
    extractAmountAndCurrency(`${subject} ${body}`);

  if (!amountInfo || amountInfo.amount <= 0) {
    return null;
  }

  const bank = detectBankName(sender, subject, body);
  const merchant = extractMerchant(subject, body);
  const installments = extractInstallments(`${subject} ${body}`);
  const type = detectEmailTransactionType(subject, body);

  return {
    bank,
    merchant,
    amount: amountInfo.amount,
    currency: amountInfo.currency,
    installments,
    type,
  };
}
