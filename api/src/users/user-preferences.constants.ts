export const SUPPORTED_REGIONS = ['AR', 'LATAM', 'GLOBAL'] as const;
export type RegionCode = (typeof SUPPORTED_REGIONS)[number];

export const SUPPORTED_CURRENCIES = [
  'AED',
  'ARS',
  'AUD',
  'BOB',
  'BRL',
  'CAD',
  'CHF',
  'CLP',
  'CNY',
  'COP',
  'CRC',
  'CZK',
  'DKK',
  'DOP',
  'EUR',
  'GBP',
  'ILS',
  'INR',
  'JPY',
  'KRW',
  'MXN',
  'NOK',
  'NZD',
  'PEN',
  'PLN',
  'PYG',
  'SEK',
  'SGD',
  'THB',
  'TRY',
  'USD',
  'UYU',
  'ZAR',
] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export const SUPPORTED_RATE_TYPES = [
  'TARJETA',
  'BLUE',
  'MEP',
  'OFICIAL',
  'AED',
  'AUD',
  'BOB',
  'BRL',
  'CAD',
  'CHF',
  'CLP',
  'CNY',
  'COP',
  'CRC',
  'CZK',
  'DKK',
  'DOP',
  'EUR',
  'GBP',
  'ILS',
  'INR',
  'JPY',
  'KRW',
  'MXN',
  'NOK',
  'NZD',
  'PEN',
  'PLN',
  'PYG',
  'SEK',
  'SGD',
  'THB',
  'TRY',
  'UYU',
  'ZAR',
  'CUSTOM',
] as const;
export type SupportedRateType = (typeof SUPPORTED_RATE_TYPES)[number];

export const FREE_MAX_VISIBLE_CURRENCIES = 3;

export function getDefaultCurrenciesForRegion(
  regionCode: RegionCode,
): CurrencyCode[] {
  switch (regionCode) {
    case 'LATAM':
      return ['ARS', 'USD', 'BRL'];
    case 'GLOBAL':
      return ['USD', 'EUR', 'GBP'];
    case 'AR':
    default:
      return ['ARS', 'USD', 'EUR'];
  }
}
