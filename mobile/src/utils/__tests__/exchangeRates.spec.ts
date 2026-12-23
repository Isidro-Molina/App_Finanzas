import { RATE_OPTIONS, getRateMeta, formatForeignAmount } from '../exchangeRates';

describe('exchangeRates utils', () => {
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
});
