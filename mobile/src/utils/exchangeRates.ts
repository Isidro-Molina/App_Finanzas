import apiClient from '../api/client';

export type CurrencyCode =
  | 'ARS'
  | 'USD'
  | 'EUR'
  | 'BRL'
  | 'GBP'
  | 'JPY'
  | 'CHF'
  | 'CAD'
  | 'AUD'
  | 'CLP'
  | 'UYU'
  | 'MXN'
  | 'COP'
  | 'PEN';

export type ForeignCurrencyCode = Exclude<CurrencyCode, 'ARS'>;

export type RateOptionCode =
  | 'ARS'
  | 'TARJETA'
  | 'BLUE'
  | 'MEP'
  | 'OFICIAL'
  | 'EUR'
  | 'BRL'
  | 'GBP'
  | 'JPY'
  | 'CHF'
  | 'CAD'
  | 'AUD'
  | 'CLP'
  | 'UYU'
  | 'MXN'
  | 'COP'
  | 'PEN';

export const FREE_MAX_VISIBLE_CURRENCIES = 3;

export interface CurrencyOptionMeta {
  code: CurrencyCode;
  name: string;
  shortLabel: string;
  symbol: string;
  description: string;
}

export const SUPPORTED_CURRENCIES: CurrencyOptionMeta[] = [
  {
    code: 'ARS',
    name: 'Peso Argentino',
    shortLabel: 'Pesos (ARS)',
    symbol: '$',
    description: 'Moneda base para balances y totales mensuales',
  },
  {
    code: 'USD',
    name: 'Dólar Estadounidense',
    shortLabel: 'Dólar (USD)',
    symbol: 'USD',
    description: 'En Argentina incluye Tarjeta, Blue, MEP y Oficial',
  },
  {
    code: 'EUR',
    name: 'Euro',
    shortLabel: 'Euro (EUR)',
    symbol: 'EUR',
    description: 'Europa y compras internacionales',
  },
  {
    code: 'BRL',
    name: 'Real Brasileño',
    shortLabel: 'Real (BRL)',
    symbol: 'BRL',
    description: 'Viajes y consumos en Brasil',
  },
  {
    code: 'GBP',
    name: 'Libra Esterlina',
    shortLabel: 'Libra (GBP)',
    symbol: 'GBP',
    description: 'Reino Unido',
  },
  {
    code: 'JPY',
    name: 'Yen Japonés',
    shortLabel: 'Yen (JPY)',
    symbol: 'JPY',
    description: 'Japón',
  },
  {
    code: 'CHF',
    name: 'Franco Suizo',
    shortLabel: 'Franco (CHF)',
    symbol: 'CHF',
    description: 'Suiza',
  },
  {
    code: 'CAD',
    name: 'Dólar Canadiense',
    shortLabel: 'CAD',
    symbol: 'CAD',
    description: 'Canadá',
  },
  {
    code: 'AUD',
    name: 'Dólar Australiano',
    shortLabel: 'AUD',
    symbol: 'AUD',
    description: 'Australia',
  },
  {
    code: 'CLP',
    name: 'Peso Chileno',
    shortLabel: 'CLP',
    symbol: 'CLP',
    description: 'Chile',
  },
  {
    code: 'UYU',
    name: 'Peso Uruguayo',
    shortLabel: 'UYU',
    symbol: 'UYU',
    description: 'Uruguay',
  },
  {
    code: 'MXN',
    name: 'Peso Mexicano',
    shortLabel: 'MXN',
    symbol: 'MXN',
    description: 'México',
  },
  {
    code: 'COP',
    name: 'Peso Colombiano',
    shortLabel: 'COP',
    symbol: 'COP',
    description: 'Colombia',
  },
  {
    code: 'PEN',
    name: 'Sol Peruano',
    shortLabel: 'PEN',
    symbol: 'PEN',
    description: 'Perú',
  },
];

export interface ExchangeRateItem {
  rateType: Exclude<RateOptionCode, 'ARS'>;
  label: string;
  currency: ForeignCurrencyCode;
  buy: number;
  sell: number;
  updatedAt: string;
}

export interface RateOptionMeta {
  code: RateOptionCode;
  label: string;
  shortLabel: string;
  badge: string;
  currency: CurrencyCode;
  symbol: string;
}

export const RATE_OPTIONS: RateOptionMeta[] = [
  {
    code: 'ARS',
    label: 'Pesos (ARS)',
    shortLabel: 'Pesos',
    badge: 'ARS',
    currency: 'ARS',
    symbol: '$',
  },
  {
    code: 'TARJETA',
    label: 'Tarjeta Internacional (Dólar Tarjeta)',
    shortLabel: 'Dólar Tarjeta',
    badge: 'Dólar Tarjeta',
    currency: 'USD',
    symbol: 'USD',
  },
  {
    code: 'BLUE',
    label: 'Dólar Blue',
    shortLabel: 'Dólar Blue',
    badge: 'Dólar Blue',
    currency: 'USD',
    symbol: 'USD',
  },
  {
    code: 'MEP',
    label: 'Dólar MEP',
    shortLabel: 'Dólar MEP',
    badge: 'Dólar MEP',
    currency: 'USD',
    symbol: 'USD',
  },
  {
    code: 'OFICIAL',
    label: 'Dólar Oficial',
    shortLabel: 'Dólar Oficial',
    badge: 'Dólar Oficial',
    currency: 'USD',
    symbol: 'USD',
  },
  {
    code: 'EUR',
    label: 'Euro',
    shortLabel: 'Euro',
    badge: 'Euro',
    currency: 'EUR',
    symbol: 'EUR',
  },
  {
    code: 'BRL',
    label: 'Real Brasileño',
    shortLabel: 'Real',
    badge: 'Real',
    currency: 'BRL',
    symbol: 'BRL',
  },
  {
    code: 'GBP',
    label: 'Libra Esterlina',
    shortLabel: 'Libra',
    badge: 'GBP',
    currency: 'GBP',
    symbol: 'GBP',
  },
  {
    code: 'JPY',
    label: 'Yen Japonés',
    shortLabel: 'Yen',
    badge: 'JPY',
    currency: 'JPY',
    symbol: 'JPY',
  },
  {
    code: 'CHF',
    label: 'Franco Suizo',
    shortLabel: 'Franco',
    badge: 'CHF',
    currency: 'CHF',
    symbol: 'CHF',
  },
  {
    code: 'CAD',
    label: 'Dólar Canadiense',
    shortLabel: 'CAD',
    badge: 'CAD',
    currency: 'CAD',
    symbol: 'CAD',
  },
  {
    code: 'AUD',
    label: 'Dólar Australiano',
    shortLabel: 'AUD',
    badge: 'AUD',
    currency: 'AUD',
    symbol: 'AUD',
  },
  {
    code: 'CLP',
    label: 'Peso Chileno',
    shortLabel: 'CLP',
    badge: 'CLP',
    currency: 'CLP',
    symbol: 'CLP',
  },
  {
    code: 'UYU',
    label: 'Peso Uruguayo',
    shortLabel: 'UYU',
    badge: 'UYU',
    currency: 'UYU',
    symbol: 'UYU',
  },
  {
    code: 'MXN',
    label: 'Peso Mexicano',
    shortLabel: 'MXN',
    badge: 'MXN',
    currency: 'MXN',
    symbol: 'MXN',
  },
  {
    code: 'COP',
    label: 'Peso Colombiano',
    shortLabel: 'COP',
    badge: 'COP',
    currency: 'COP',
    symbol: 'COP',
  },
  {
    code: 'PEN',
    label: 'Sol Peruano',
    shortLabel: 'Sol',
    badge: 'PEN',
    currency: 'PEN',
    symbol: 'PEN',
  },
];

export function getVisibleRateOptions(
  visibleCurrencies?: string[] | null,
  regionCode?: string | null,
  includeCode?: RateOptionCode,
): RateOptionMeta[] {
  const activeSet = new Set<string>(
    Array.isArray(visibleCurrencies) && visibleCurrencies.length > 0
      ? visibleCurrencies
      : ['ARS', 'USD', 'EUR'],
  );
  const isArgentina = !regionCode || regionCode === 'AR';

  const filtered: RateOptionMeta[] = [];
  for (const opt of RATE_OPTIONS) {
    const isForced = includeCode !== undefined && opt.code === includeCode;
    if (!activeSet.has(opt.currency) && !isForced) {
      continue;
    }

    if (!isArgentina && opt.currency === 'USD') {
      if (isForced) {
        filtered.push(opt);
      } else if (opt.code === 'OFICIAL') {
        filtered.push({
          ...opt,
          label: 'Dólar (USD)',
          shortLabel: 'Dólar',
          badge: 'USD',
        });
      }
      continue;
    }

    filtered.push(opt);
  }

  return filtered.length > 0 ? filtered : [RATE_OPTIONS[0]];
}

export function getRateMeta(rateType?: string | null, currency?: string | null): RateOptionMeta {
  if (rateType) {
    const found = RATE_OPTIONS.find((r) => r.code === rateType);
    if (found) return found;
  }
  if (currency === 'USD') {
    return RATE_OPTIONS.find((r) => r.code === 'TARJETA')!;
  }
  if (currency) {
    const byCurrency = RATE_OPTIONS.find((r) => r.currency === currency);
    if (byCurrency) return byCurrency;
  }
  return RATE_OPTIONS[0];
}

export function formatForeignAmount(
  amount: number | string | null | undefined,
  currency = 'USD',
): string {
  const num = Number(amount) || 0;
  const formatted = num.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formatted}`;
}

export async function fetchExchangeRates(): Promise<Record<string, ExchangeRateItem>> {
  try {
    const res = await apiClient.get<{ rates: ExchangeRateItem[] }>('/exchange-rates');
    if (res.data?.rates && Array.isArray(res.data.rates)) {
      const map: Record<string, ExchangeRateItem> = {};
      for (const r of res.data.rates) {
        map[r.rateType] = r;
      }
      return map;
    }
  } catch {
    // Fallback directo a APIs públicas si el backend local no está disponible
  }

  try {
    const [dolaresRes, euroRes, brlRes, worldRes] = await Promise.all([
      fetch('https://dolarapi.com/v1/dolares'),
      fetch('https://dolarapi.com/v1/cotizaciones/eur').catch(() => null),
      fetch('https://dolarapi.com/v1/cotizaciones/brl').catch(() => null),
      fetch('https://open.er-api.com/v6/latest/USD').catch(() => null),
    ]);
    const dolares = dolaresRes.ok ? await dolaresRes.json() : [];
    const euro = euroRes && euroRes.ok ? await euroRes.json() : null;
    const brl = brlRes && brlRes.ok ? await brlRes.json() : null;
    const world = worldRes && worldRes.ok ? await worldRes.json() : null;

    const map: Record<string, ExchangeRateItem> = {};
    const findCasa = (casa: string) =>
      Array.isArray(dolares)
        ? dolares.find((d: any) => d.casa?.toLowerCase() === casa.toLowerCase())
        : null;

    const tarjeta = findCasa('tarjeta');
    const blue = findCasa('blue');
    const mep = findCasa('bolsa');
    const oficial = findCasa('oficial');
    const nowIso = new Date().toISOString();

    if (tarjeta?.venta) {
      map.TARJETA = {
        rateType: 'TARJETA',
        label: 'Dólar Tarjeta',
        currency: 'USD',
        buy: Number(tarjeta.compra || tarjeta.venta),
        sell: Number(tarjeta.venta),
        updatedAt: tarjeta.fechaActualizacion || nowIso,
      };
    }
    if (blue?.venta) {
      map.BLUE = {
        rateType: 'BLUE',
        label: 'Dólar Blue',
        currency: 'USD',
        buy: Number(blue.compra || blue.venta),
        sell: Number(blue.venta),
        updatedAt: blue.fechaActualizacion || nowIso,
      };
    }
    if (mep?.venta) {
      map.MEP = {
        rateType: 'MEP',
        label: 'Dólar MEP',
        currency: 'USD',
        buy: Number(mep.compra || mep.venta),
        sell: Number(mep.venta),
        updatedAt: mep.fechaActualizacion || nowIso,
      };
    }
    if (oficial?.venta) {
      map.OFICIAL = {
        rateType: 'OFICIAL',
        label: 'Dólar Oficial',
        currency: 'USD',
        buy: Number(oficial.compra || oficial.venta),
        sell: Number(oficial.venta),
        updatedAt: oficial.fechaActualizacion || nowIso,
      };
    }
    if (euro?.venta) {
      map.EUR = {
        rateType: 'EUR',
        label: 'Euro',
        currency: 'EUR',
        buy: Number(euro.compra || euro.venta),
        sell: Number(euro.venta),
        updatedAt: euro.fechaActualizacion || nowIso,
      };
    }
    if (brl?.venta) {
      map.BRL = {
        rateType: 'BRL',
        label: 'Real Brasileño',
        currency: 'BRL',
        buy: Number(brl.compra || brl.venta),
        sell: Number(brl.venta),
        updatedAt: brl.fechaActualizacion || nowIso,
      };
    }

    const usdBaseSell = Number(oficial?.venta || mep?.venta || blue?.venta || 1090);
    const usdBaseBuy = Number(oficial?.compra || mep?.compra || blue?.compra || usdBaseSell);
    const worldRates = world?.rates as Record<string, number> | undefined;
    if (worldRates) {
      const worldCodes: Array<Exclude<ForeignCurrencyCode, 'USD'>> = [
        'GBP',
        'JPY',
        'CHF',
        'CAD',
        'AUD',
        'CLP',
        'UYU',
        'MXN',
        'COP',
        'PEN',
      ];
      for (const code of worldCodes) {
        const perUsd = worldRates[code];
        if (typeof perUsd === 'number' && perUsd > 0) {
          const meta = RATE_OPTIONS.find((r) => r.code === code);
          map[code] = {
            rateType: code,
            label: meta?.label ?? code,
            currency: code,
            buy: +(usdBaseBuy / perUsd).toFixed(4),
            sell: +(usdBaseSell / perUsd).toFixed(4),
            updatedAt: nowIso,
          };
        }
      }
    }

    return map;
  } catch {
    return {};
  }
}
