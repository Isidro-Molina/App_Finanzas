import {
  RATE_OPTIONS,
  SUPPORTED_CURRENCIES,
  getRateMeta,
  formatForeignAmount,
  getVisibleRateOptions,
} from '../exchangeRates';

describe('exchangeRates utils', () => {
  it('mantiene SUPPORTED_CURRENCIES ordenado alfabeticamente e incluye divisas regionales y de viaje', () => {
    const codes = SUPPORTED_CURRENCIES.map((c) => c.code);
    expect(codes).toEqual([...codes].sort((a, b) => a.localeCompare(b)));
    expect(codes).toEqual(
      expect.arrayContaining(['ARS', 'BOB', 'BRL', 'DOP', 'PYG', 'THB', 'USD', 'ZAR']),
    );
  });
  it('incluye Real Brasileño (BRL) en RATE_OPTIONS', () => {
    const brl = RATE_OPTIONS.find((r) => r.code === 'BRL');
    expect(brl).toBeDefined();
    expect(brl?.currency).toBe('BRL');
    expect(brl?.label).toBe('Real Brasileño');
  });

  it('resuelve metadata de BRL por rateType o por currency', () => {
    expect(getRateMeta('BRL', 'BRL').code).toBe('BRL');
    expect(getRateMeta(null, 'BRL').code).toBe('BRL');
  });

  it('formatea montos en BRL correctamente', () => {
    expect(formatForeignAmount(150.5, 'BRL')).toMatch(/^BRL 150[,.]50$/);
  });

  it('filtra opciones segun visibleCurrencies en Argentina', () => {
    const opts = getVisibleRateOptions(['ARS', 'BRL'], 'AR');
    expect(opts.map((o) => o.code)).toEqual(['ARS', 'BRL']);
  });

  it('simplifica variantes argentinas de dolar fuera de AR', () => {
    const opts = getVisibleRateOptions(['USD', 'EUR'], 'GLOBAL');
    expect(opts.map((o) => o.code)).toEqual(['OFICIAL', 'EUR']);
    expect(opts[0].shortLabel).toBe('Dólar');
  });

  it('mantiene la moneda original al editar una transaccion aunque este oculta', () => {
    const opts = getVisibleRateOptions(['ARS', 'USD'], 'AR', 'BRL');
    expect(opts.some((o) => o.code === 'BRL')).toBe(true);
  });

  it('incluye principales monedas mundiales como GBP y JPY y resuelve su metadata', () => {
    expect(getRateMeta('GBP', 'GBP').label).toBe('Libra Esterlina');
    expect(getRateMeta(null, 'JPY').code).toBe('JPY');
    expect(getRateMeta(null, 'CHF').code).toBe('CHF');
    const opts = getVisibleRateOptions(['ARS', 'GBP', 'JPY'], 'AR');
    expect(opts.map((o) => o.code)).toEqual(['ARS', 'GBP', 'JPY']);
  });
});
