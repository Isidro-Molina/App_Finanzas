import { filterTransactions } from '../transactionSearch';

const SAMPLE_TXS = [
  {
    id: '1',
    amount: '15000.00',
    currency: 'ARS',
    originalAmount: null,
    description: 'Café con medialunas',
    category: { name: 'Salidas' },
  },
  {
    id: '2',
    amount: '29000.00',
    currency: 'USD',
    originalAmount: '20.00',
    description: 'Suscripción streaming',
    category: { name: 'Servicios' },
  },
  {
    id: '3',
    amount: '48500.50',
    currency: 'ARS',
    originalAmount: null,
    description: 'Compra semanal',
    notes: 'Pagado en 3 cuotas sin interés',
    category: { name: 'Supermercado' },
    expenseSplit: {
      groupExpense: { group: { name: 'Depto Palermo' } },
    },
  },
];

describe('filterTransactions', () => {
  it('devuelve todos los movimientos cuando la búsqueda está vacía', () => {
    expect(filterTransactions(SAMPLE_TXS, '')).toHaveLength(3);
    expect(filterTransactions(SAMPLE_TXS, '   ')).toHaveLength(3);
  });

  it('filtra por descripción sin distinguir mayúsculas ni acentos', () => {
    const result = filterTransactions(SAMPLE_TXS, 'cafe');
    expect(result.map((t) => t.id)).toEqual(['1']);
  });

  it('filtra por nombre de categoría', () => {
    const result = filterTransactions(SAMPLE_TXS, 'super');
    expect(result.map((t) => t.id)).toEqual(['3']);
  });

  it('filtra por monto en pesos (con o sin formato de miles)', () => {
    expect(filterTransactions(SAMPLE_TXS, '15000').map((t) => t.id)).toEqual(['1']);
    expect(filterTransactions(SAMPLE_TXS, '$15.000').map((t) => t.id)).toEqual(['1']);
    expect(filterTransactions(SAMPLE_TXS, '48500').map((t) => t.id)).toEqual(['3']);
  });

  it('filtra por moneda extranjera o monto original', () => {
    expect(filterTransactions(SAMPLE_TXS, 'usd').map((t) => t.id)).toEqual(['2']);
    expect(filterTransactions(SAMPLE_TXS, '20').map((t) => t.id)).toEqual(['2']);
  });

  it('filtra por notas opcionales sin distinguir acentos', () => {
    expect(filterTransactions(SAMPLE_TXS, 'cuotas sin interes').map((t) => t.id)).toEqual(['3']);
  });

  it('filtra por nombre de grupo en movimientos provenientes de gastos grupales', () => {
    expect(filterTransactions(SAMPLE_TXS, 'palermo').map((t) => t.id)).toEqual(['3']);
  });
});
