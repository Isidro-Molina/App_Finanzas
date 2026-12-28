import {
  formatCompactTime,
  formatDaySectionLabel,
  formatShortDateChip,
  getTransactionDisplayTitle,
  groupTransactionsByDay,
} from '../transactionDisplay';

describe('transactionDisplay', () => {
  it('prioriza description como título principal y mantiene la categoría separada', () => {
    const meta = getTransactionDisplayTitle({
      description: 'Carrefour Express',
      category: { name: 'Supermercado' },
    });

    expect(meta).toEqual({
      title: 'Carrefour Express',
      categoryName: 'Supermercado',
      hasCustomTitle: true,
      groupName: null,
    });
  });

  it('usa el nombre de la categoría sin marcar título propio cuando description está vacío', () => {
    const meta = getTransactionDisplayTitle({
      description: '   ',
      category: { name: 'Salidas' },
    });

    expect(meta).toEqual({
      title: 'Salidas',
      categoryName: 'Salidas',
      hasCustomTitle: false,
      groupName: null,
    });
  });

  it('extrae el nombre del grupo y limpia el sufijo histórico "(Grupo)" del título', () => {
    const legacy = getTransactionDisplayTitle({
      description: 'Carnicería (Asado Finde)',
      category: { name: 'Comida' },
      expenseSplit: {
        groupExpense: { group: { id: 'g-1', name: 'Asado Finde' } },
      },
    });
    expect(legacy).toEqual({
      title: 'Carnicería',
      categoryName: 'Comida',
      hasCustomTitle: true,
      groupName: 'Asado Finde',
    });

    const legacyForeign = getTransactionDisplayTitle({
      description: 'Airbnb Miami (Viaje USA · Pagado en USD)',
      category: { name: 'Viajes' },
      expenseSplit: {
        groupExpense: { group: { id: 'g-2', name: 'Viaje USA' } },
      },
    });
    expect(legacyForeign).toEqual({
      title: 'Airbnb Miami',
      categoryName: 'Viajes',
      hasCustomTitle: true,
      groupName: 'Viaje USA',
    });
  });

  it('formatea chips y encabezados de fecha para Hoy, Ayer y fechas anteriores', () => {
    const refNow = new Date(2026, 11, 27, 20, 0);
    const today = new Date(2026, 11, 27, 14, 30);
    const yesterday = new Date(2026, 11, 26, 10, 15);
    const earlierSameYear = new Date(2026, 10, 5, 9, 0);
    const prevYear = new Date(2025, 4, 12, 8, 45);

    expect(formatShortDateChip(today, refNow)).toBe('Hoy, 27 dic');
    expect(formatShortDateChip(yesterday, refNow)).toBe('Ayer, 26 dic');
    expect(formatShortDateChip(earlierSameYear, refNow)).toBe('5 nov');
    expect(formatShortDateChip(prevYear, refNow)).toBe('12 may 2025');

    expect(formatDaySectionLabel(today, refNow)).toBe('Hoy');
    expect(formatDaySectionLabel(yesterday, refNow)).toBe('Ayer');
    expect(formatDaySectionLabel(earlierSameYear, refNow)).toBe('5 de noviembre');
    expect(formatDaySectionLabel(prevYear, refNow)).toBe('12 de mayo 2025');
    expect(formatCompactTime(today)).toBe('14:30');
  });

  it('agrupa movimientos por día conservando el orden original', () => {
    const refNow = new Date(2026, 11, 27, 20, 0);
    const txs = [
      { id: '1', description: 'Café', date: new Date(2026, 11, 27, 18, 0).toISOString() },
      { id: '2', description: 'Subte', date: new Date(2026, 11, 27, 9, 15).toISOString() },
      { id: '3', description: 'Supermercado', date: new Date(2026, 11, 26, 19, 30).toISOString() },
    ];

    const groups = groupTransactionsByDay(txs, refNow);
    expect(groups).toHaveLength(2);
    expect(groups[0].label).toBe('Hoy');
    expect(groups[0].items.map((t) => t.id)).toEqual(['1', '2']);
    expect(groups[1].label).toBe('Ayer');
    expect(groups[1].items.map((t) => t.id)).toEqual(['3']);
  });
});
