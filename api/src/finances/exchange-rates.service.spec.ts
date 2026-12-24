import { ExchangeRatesService } from './exchange-rates.service';

describe('ExchangeRatesService - Cotizaciones (Dólar Tarjeta, Blue, MEP, Oficial, Euro, Real)', () => {
  let service: ExchangeRatesService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    service = new ExchangeRatesService();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('debe obtener y mapear correctamente Dólar Tarjeta, Blue, MEP, Oficial, Euro y Real', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve([
            {
              casa: 'tarjeta',
              compra: 1400,
              venta: 1450,
              fechaActualizacion: '2026-11-07T14:00:00Z',
            },
            {
              casa: 'blue',
              compra: 1200,
              venta: 1220,
              fechaActualizacion: '2026-11-07T14:00:00Z',
            },
            {
              casa: 'bolsa',
              compra: 1180,
              venta: 1190,
              fechaActualizacion: '2026-11-07T14:00:00Z',
            },
            {
              casa: 'oficial',
              compra: 1050,
              venta: 1090,
              fechaActualizacion: '2026-11-07T14:00:00Z',
            },
          ]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            moneda: 'EUR',
            compra: 1150,
            venta: 1210,
            fechaActualizacion: '2026-11-07T14:00:00Z',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            moneda: 'BRL',
            compra: 205,
            venta: 215,
            fechaActualizacion: '2026-11-07T14:00:00Z',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            result: 'success',
            rates: {
              GBP: 0.78,
              JPY: 150,
              CHF: 0.88,
              CAD: 1.4,
              AUD: 1.54,
              CLP: 950,
              UYU: 42,
              MXN: 20,
              COP: 4200,
              PEN: 3.7,
            },
          }),
      });

    const result = await service.getRates();

    expect(result.source).toBe('live');
    expect(result.rates).toHaveLength(16);
    expect(result.rates.find((r) => r.rateType === 'TARJETA')?.sell).toBe(1450);
    expect(result.rates.find((r) => r.rateType === 'BLUE')?.sell).toBe(1220);
    expect(result.rates.find((r) => r.rateType === 'EUR')?.currency).toBe(
      'EUR',
    );
    expect(result.rates.find((r) => r.rateType === 'BRL')?.currency).toBe(
      'BRL',
    );
    expect(result.rates.find((r) => r.rateType === 'BRL')?.sell).toBe(215);
    expect(result.rates.find((r) => r.rateType === 'GBP')?.currency).toBe(
      'GBP',
    );
    expect(result.rates.find((r) => r.rateType === 'JPY')?.currency).toBe(
      'JPY',
    );
  });

  it('debe retornar cotizaciones de respaldo si la API externa falla', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network down'));

    const result = await service.getRates();

    expect(result.source).toBe('fallback');
    expect(result.rates.some((r) => r.rateType === 'TARJETA')).toBe(true);
    expect(result.rates.some((r) => r.rateType === 'BRL')).toBe(true);
    expect(result.rates.some((r) => r.rateType === 'GBP')).toBe(true);
    expect(result.rates.some((r) => r.rateType === 'JPY')).toBe(true);
  });
});
