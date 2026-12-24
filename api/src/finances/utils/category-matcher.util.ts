import { TransactionType } from '@prisma/client';

export interface MatchableCategory {
  id: string;
  name: string;
  type: TransactionType;
  userId?: string | null;
}

interface KeywordRule {
  preferredCategoryNames: string[];
  keywords: string[];
  type: TransactionType;
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    type: 'EXPENSE',
    preferredCategoryNames: ['Supermercado', 'Comida', 'Alimentos'],
    keywords: [
      'carrefour',
      'coto',
      'jumbo',
      'disco',
      'dia ',
      'supermercado',
      'super ',
      'vea',
      'changomas',
      'walmart',
      'makro',
      'almacen',
      'verduleria',
      'carniceria',
      'panaderia',
      'pedidosya',
      'rappi',
      'mcdonald',
      'burger',
      'mostaza',
      'starbucks',
      'cafe',
      'cafeteria',
      'heladeria',
      'pizzeria',
      'empanada',
      'restaurante',
      'resto',
      'parrilla',
      'sushi',
      'grido',
      'havanna',
      'freddo',
      'cena',
      'almuerzo',
      'desayuno',
      'merienda',
      'comida',
      'delivery',
      'pizza',
      'asado',
      'bebidas',
    ],
  },
  {
    type: 'EXPENSE',
    preferredCategoryNames: ['Servicios', 'Suscripciones', 'Hogar'],
    keywords: [
      'edesur',
      'edenor',
      'metrogas',
      'aysa',
      'naturgy',
      'ecogas',
      'personal',
      'movistar',
      'claro',
      'telecentro',
      'fibertel',
      'flow',
      'netflix',
      'spotify',
      'youtube',
      'disney',
      'hbo',
      'max ',
      'prime video',
      'amazon prime',
      'icloud',
      'apple.com/bill',
      'google *',
      'google ',
      'linkedin',
      'iibb',
      'iva rg',
      'db.rg',
      'renaper',
      'openai',
      'chatgpt',
      'expensas',
      'alquiler',
      'abl',
      'arba',
      'agip',
      'seguro',
      'osde',
      'swiss medical',
      'galeno',
      'farmacia',
      'farmacity',
      'internet',
      'luz',
      'gas',
      'agua',
      'telefono',
    ],
  },
  {
    type: 'EXPENSE',
    preferredCategoryNames: ['Transporte', 'Viajes', 'Servicios', 'Otros'],
    keywords: [
      'uber',
      'ubr ',
      'cabify',
      'didi',
      'sube',
      'ypf',
      'shell',
      'axion',
      'puma energy',
      'nafta',
      'combustible',
      'peaje',
      'autopista',
      'telepase',
      'estacionamiento',
      'cochera',
      'aerolineas',
      'jetsmart',
      'flybondi',
      'despegar',
      'booking',
      'airbnb',
    ],
  },
  {
    type: 'EXPENSE',
    preferredCategoryNames: ['Salidas', 'Entretenimiento', 'Ocio'],
    keywords: [
      'cine',
      'cinemark',
      'hoyts',
      'showcase',
      'teatro',
      'recital',
      'ticketek',
      'allaccess',
      'entrada',
      'cerveceria',
      'bar ',
      'pub ',
      'boliche',
      'club ',
      'antares',
      'temple',
      'patagonia',
      'bowling',
      'steam',
      'playstation',
      'xbox',
      'nintendo',
    ],
  },
  {
    type: 'INCOME',
    preferredCategoryNames: ['Sueldo', 'Ingresos', 'Honorarios'],
    keywords: [
      'sueldo',
      'haberes',
      'salario',
      'acreditacion',
      'honorarios',
      'reintegro',
      'devolucion',
      'transferencia recibida',
      'cobro',
      'deposito',
    ],
  },
];

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeTextField(value: string, maxLength = 200): string {
  // Remove control characters, collapse whitespace, strip leading formula chars
  const withoutControls = Array.from(value)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 || code === 0xfffd ? ' ' : ch;
    })
    .join('');
  const cleaned = withoutControls
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[=+\-@]+/, '')
    .trim();
  return cleaned.slice(0, maxLength);
}

export function matchCategoryForText(
  text: string,
  type: TransactionType,
  categories: MatchableCategory[],
  explicitHint?: string | null,
): MatchableCategory | null {
  const candidates = categories.filter((c) => c.type === type);
  if (candidates.length === 0) return null;

  const findByName = (targetName: string): MatchableCategory | undefined => {
    const normTarget = normalizeSearchText(targetName);
    // Prefer exact match, preferring custom user categories if tied
    const exact = candidates.find(
      (c) => normalizeSearchText(c.name) === normTarget,
    );
    if (exact) return exact;
    return candidates.find((c) =>
      normalizeSearchText(c.name).includes(normTarget),
    );
  };

  // 1. Explicit hint (e.g., category name from shortcut or OCR provider)
  if (explicitHint && explicitHint.trim().length > 0) {
    const matched = findByName(explicitHint);
    if (matched) return matched;
  }

  const normalized = ` ${normalizeSearchText(text)} `;

  // 2. Direct match against any user category name inside the text
  for (const cat of candidates) {
    const normCat = normalizeSearchText(cat.name);
    if (normCat.length >= 4 && normalized.includes(normCat)) {
      return cat;
    }
  }

  // 3. Keyword rules
  for (const rule of KEYWORD_RULES) {
    if (rule.type !== type) continue;
    const hit = rule.keywords.some((kw) => normalized.includes(kw));
    if (hit) {
      for (const preferred of rule.preferredCategoryNames) {
        const found = findByName(preferred);
        if (found) return found;
      }
    }
  }

  // 4. Fallback: "Otros" for EXPENSE, "Sueldo" for INCOME, or first matching category
  if (type === 'EXPENSE') {
    return findByName('Otros') ?? candidates[0];
  }
  return findByName('Sueldo') ?? candidates[0];
}

/**
 * Parses monetary numbers in Argentine/EU ("12.345,67"), US ("12,345.67"),
 * or plain ("12345.67" / "12345") format, stripping currency symbols.
 */
export function parseLocalizedAmount(raw: string | number): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;

  let text = raw.trim();
  if (!text) return null;

  const isNegative =
    text.startsWith('-') ||
    text.endsWith('-') ||
    (text.startsWith('(') && text.endsWith(')'));

  // Remove currency prefixes/symbols, spaces, parentheses, leading/trailing signs and trailing punctuation
  text = text
    .replace(
      /(?:ARS|USD|US\$|U\$S|EUR|BRL|GBP|MXN|CLP|UYU|COP|PEN|\$|€|R\$)/gi,
      '',
    )
    .replace(/[()+\-\s]/g, '')
    .replace(/[.,]+$/, '')
    .trim();

  if (!text || !/\d/.test(text)) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');

  let normalized = text;
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // 12.345,67 -> decimal is comma
      normalized = text.replace(/\./g, '').replace(',', '.');
    } else {
      // 12,345.67 -> decimal is dot
      normalized = text.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = text.length - lastComma - 1;
    if (decimals === 1 || decimals === 2) {
      normalized = text.replace(',', '.');
    } else {
      normalized = text.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const dotCount = (text.match(/\./g) ?? []).length;
    const decimals = text.length - lastDot - 1;
    if (dotCount > 1 || decimals === 3) {
      // 1.250 or 1.250.000 -> thousand separator
      normalized = text.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return isNegative ? -Math.abs(parsed) : Math.abs(parsed);
}

/**
 * Parses common dates: YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY, DD/MM
 */
export function parseFlexibleDate(
  raw: string,
  referenceDate: Date = new Date(),
): Date | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  // ISO YYYY-MM-DD (optionally with time)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    return buildSafeDate(y, m, d);
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(trimmed);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) {
      y += y >= 70 ? 1900 : 2000;
    }
    return buildSafeDate(y, m, d);
  }

  // DD/MM without year -> assume referenceDate year (or previous year if future)
  const dmMatch = /^(\d{1,2})[/-](\d{1,2})$/.exec(trimmed);
  if (dmMatch) {
    const d = Number(dmMatch[1]);
    const m = Number(dmMatch[2]);
    let y = referenceDate.getFullYear();
    const candidate = buildSafeDate(y, m, d);
    if (!candidate) return null;
    if (candidate.getTime() > referenceDate.getTime() + 7 * 86400000) {
      y -= 1;
      return buildSafeDate(y, m, d);
    }
    return candidate;
  }

  return null;
}

function buildSafeDate(year: number, month: number, day: number): Date | null {
  if (year < 2000 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}
