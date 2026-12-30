import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service';

describe('TransactionsService - Operaciones y seguridad financiera', () => {
  let service: TransactionsService;
  let mockPrisma: any;
  let mockBudgets: any;
  let mockBilling: any;

  beforeEach(() => {
    mockPrisma = {
      transaction: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      category: {
        findFirst: jest.fn(),
      },
      expenseSplit: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(mockPrisma)),
    };
    mockBudgets = {
      checkAndNotifyBudgetAlert: jest.fn().mockResolvedValue(undefined),
    };
    mockBilling = {
      assertCanUseTransactionCurrency: jest.fn().mockResolvedValue(undefined),
      assertCanExportCsvRange: jest.fn().mockResolvedValue(undefined),
    };
    service = new TransactionsService(mockPrisma, mockBudgets, mockBilling);
  });

  describe('create - Validaciones de integridad', () => {
    it('debe arrojar NotFoundException si la categoría no existe o está eliminada', async () => {
      mockPrisma.category.findFirst.mockResolvedValue(null);

      await expect(
        service.create('user-1', {
          amount: '150.00',
          type: 'EXPENSE',
          categoryId: 'cat-non-existent',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe arrojar BadRequestException si el tipo de la categoría no coincide con la transacción', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Sueldo',
        type: 'INCOME', // La categoría es INCOME
        isDeleted: false,
      });

      await expect(
        service.create('user-1', {
          amount: '500.00',
          type: 'EXPENSE', // Pero la transacción se declara EXPENSE
          categoryId: 'cat-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe crear la transacción correctamente cuando categoría y tipos son coherentes', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Supermercado',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.transaction.create.mockResolvedValue({
        id: 'tx-1',
        amount: '150.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
      });

      const res = await service.create('user-1', {
        amount: '150.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
      });

      expect(res.id).toBe('tx-1');
      expect(mockPrisma.transaction.create).toHaveBeenCalled();
      expect(mockBudgets.checkAndNotifyBudgetAlert).toHaveBeenCalledWith(
        'user-1',
        'cat-1',
        expect.any(Date),
      );
    });

    it('debe guardar metadatos de moneda extranjera y tipo de cotización (Dólar Tarjeta)', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Suscripciones',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.transaction.create.mockResolvedValue({
        id: 'tx-usd-1',
        amount: '29000.00',
        currency: 'USD',
        originalAmount: '20.00',
        exchangeRate: '1450.00',
        rateType: 'TARJETA',
        type: 'EXPENSE',
        categoryId: 'cat-1',
      });

      const res = await service.create('user-1', {
        amount: '29000.00',
        currency: 'USD',
        originalAmount: '20.00',
        exchangeRate: '1450.00',
        rateType: 'TARJETA',
        type: 'EXPENSE',
        categoryId: 'cat-1',
      });

      expect(res.currency).toBe('USD');
      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: '29000.00',
            currency: 'USD',
            originalAmount: '20.00',
            exchangeRate: '1450.00',
            rateType: 'TARJETA',
          }),
        }),
      );
    });

    it('debe permitir limpiar description = null, notes = null y campos de moneda en update (AUD-11)', async () => {
      mockPrisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        userId: 'user-1',
        categoryId: 'cat-1',
        type: 'EXPENSE',
      });
      mockPrisma.transaction.update.mockResolvedValue({
        id: 'tx-1',
        description: null,
        notes: null,
        currency: 'ARS',
        originalAmount: null,
        exchangeRate: null,
        rateType: null,
      });

      await service.update('user-1', 'tx-1', {
        description: null,
        notes: null,
        currency: 'ARS',
        originalAmount: null,
        exchangeRate: null,
        rateType: null,
      });

      expect(mockPrisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tx-1' },
          data: expect.objectContaining({
            description: null,
            notes: null,
            currency: 'ARS',
            originalAmount: null,
            exchangeRate: null,
            rateType: null,
          }),
        }),
      );
    });

    it('debe guardar description (título) y notes (nota opcional) por separado al crear', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Salidas',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.transaction.create.mockResolvedValue({
        id: 'tx-notes-1',
        amount: '18500.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        description: 'Café Martínez',
        notes: 'Merienda con el equipo',
      });

      const res = await service.create('user-1', {
        amount: '18500.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        description: 'Café Martínez',
        notes: 'Merienda con el equipo',
      });

      expect(res.description).toBe('Café Martínez');
      expect(res.notes).toBe('Merienda con el equipo');
      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            description: 'Café Martínez',
            notes: 'Merienda con el equipo',
          }),
        }),
      );
    });

    it('debe crear una transacción con desglose de ítems cuando la suma coincide con el total', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Comida',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.transaction.create.mockResolvedValue({
        id: 'tx-items-1',
        amount: '1500.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        items: [
          {
            id: 'it-1',
            name: 'Café',
            quantity: '2.00',
            unitPrice: '500.00',
            total: '1000.00',
            position: 0,
          },
          {
            id: 'it-2',
            name: 'Medialunas',
            quantity: '1.00',
            unitPrice: '500.00',
            total: '500.00',
            position: 1,
          },
        ],
      });

      const res = await service.create('user-1', {
        amount: '1500.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        items: [
          { name: 'Café', quantity: 2, unitPrice: '500.00' },
          { name: 'Medialunas', quantity: 1, unitPrice: '500.00' },
        ],
      });

      expect(res.items).toHaveLength(2);
      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            items: {
              create: [
                {
                  name: 'Café',
                  quantity: '2.00',
                  unitPrice: '500.00',
                  total: '1000.00',
                  position: 0,
                },
                {
                  name: 'Medialunas',
                  quantity: '1.00',
                  unitPrice: '500.00',
                  total: '500.00',
                  position: 1,
                },
              ],
            },
          }),
        }),
      );
    });

    it('debe permitir desglose parcial de ítems y rechazar ítems con nombre vacío', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        name: 'Comida',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.transaction.create.mockResolvedValue({
        id: 'tx-partial',
        amount: '2000.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        items: [
          {
            id: 'it-1',
            name: 'Café',
            quantity: '1.00',
            unitPrice: '500.00',
            total: '500.00',
            position: 0,
          },
        ],
      });

      const partial = await service.create('user-1', {
        amount: '2000.00',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        items: [{ name: 'Café', quantity: 1, unitPrice: '500.00' }],
      });
      expect(partial.items).toHaveLength(1);

      await expect(
        service.create('user-1', {
          amount: '2000.00',
          type: 'EXPENSE',
          categoryId: 'cat-1',
          items: [{ name: '   ', quantity: 1, unitPrice: '500.00' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getSummary - Cálculo de balances y categorías', () => {
    it('debe calcular correctamente ingresos, egresos y balance neto mensual', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([
        {
          categoryId: 'c1',
          amount: '1000.00',
          type: 'INCOME',
          category: { name: 'Sueldo', icon: '💼' },
        },
        {
          categoryId: 'c2',
          amount: '250.50',
          type: 'EXPENSE',
          category: { name: 'Supermercado', icon: '🛒' },
        },
        {
          categoryId: 'c3',
          amount: '100.00',
          type: 'EXPENSE',
          category: { name: 'Servicios', icon: '💡' },
        },
      ]);

      const summary = await service.getSummary('user-1', 7, 2026);

      expect(summary.totalIncome).toBe(1000);
      expect(summary.totalExpense).toBe(350.5);
      expect(summary.balance).toBe(649.5);
      expect(summary.byCategory).toHaveLength(3);
    });
  });

  describe('exportCsv - Mitigación contra Formula Injection (CWE-1236) y filtros', () => {
    it('debe anteponer apóstrofe a campos maliciosos, incluir BOM UTF-8 y columnas de moneda', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([
        {
          date: new Date('2026-07-15T12:00:00Z'),
          type: 'EXPENSE',
          amount: '50.00',
          currency: 'USD',
          originalAmount: '10.00',
          exchangeRate: '1450.00',
          rateType: 'TARJETA',
          description: '=cmd|/c calc.exe!A1', // Inyección maliciosa
          category: { name: '+FormulaTest' }, // Inyección maliciosa
        },
        {
          date: new Date('2026-07-16T12:00:00Z'),
          type: 'INCOME',
          amount: '100.00',
          currency: 'ARS',
          originalAmount: null,
          exchangeRate: null,
          rateType: null,
          description: '@SUM(1,2)', // Inyección con @
          category: { name: 'Normal Category' },
        },
      ]);

      const result = await service.exportCsv('user-1');
      expect(result.count).toBe(2);
      expect(result.csv.startsWith('\uFEFF')).toBe(true);

      const lines = result.csv.slice(1).split('\n');
      expect(lines[0]).toBe(
        'Fecha,Tipo,Categoría,Descripción,Monto (ARS),Moneda,Monto original,Cotización,Tipo de cotización',
      );
      expect(lines[1]).toContain('"\'+FormulaTest"');
      expect(lines[1]).toContain('"\'=cmd|/c calc.exe!A1"');
      expect(lines[1]).toContain(',USD,10.00,1450.00,"TARJETA"');
      expect(lines[2]).toContain('"\'@SUM(1,2)"');
      expect(lines[2]).toContain('"Normal Category"');
    });

    it('debe filtrar por rango de fechas (incluyendo último día completo) y tipo', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([]);

      const result = await service.exportCsv('user-1', {
        from: '2026-10-01',
        to: '2026-10-31',
        type: 'EXPENSE',
      });

      expect(result.count).toBe(0);
      expect(result.from).toBe('2026-10-01');
      expect(result.to).toBe('2026-10-31');

      const expectedStart = new Date('2026-10-01T00:00:00.000-03:00');
      const expectedEnd = new Date(
        new Date('2026-10-31T00:00:00.000-03:00').getTime() + 86400000,
      );

      expect(mockPrisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: 'user-1',
            type: 'EXPENSE',
            date: { gte: expectedStart, lt: expectedEnd },
          },
        }),
      );
    });

    it('debe rechazar con BadRequestException si from es posterior a to', async () => {
      await expect(
        service.exportCsv('user-1', {
          from: '2026-10-31',
          to: '2026-10-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe propagar 403 ForbiddenException si el plan Gratis intenta exportar meses historicos', async () => {
      mockBilling.assertCanExportCsvRange.mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_CSV_RANGE',
          message: 'Solo mes corriente',
        }),
      );

      await expect(
        service.exportCsv('user-free', {
          from: '2026-10-01',
          to: '2026-10-31',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('remove - Sincronización con pagos de gastos grupales', () => {
    it('debe revertir isPaid a false si la transacción eliminada correspondía al pago de deuda grupal', async () => {
      mockPrisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        userId: 'user-2',
      });
      mockPrisma.expenseSplit.findMany.mockResolvedValue([
        {
          id: 'split-2',
          userId: 'user-2',
          transactionId: 'tx-1',
          groupExpense: { paidById: 'user-1' },
        },
      ]);

      await service.remove('user-2', 'tx-1');

      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith({
        where: { id: 'split-2' },
        data: { transactionId: null, isPaid: false, paidCurrency: null },
      });
      expect(mockPrisma.transaction.delete).toHaveBeenCalledWith({
        where: { id: 'tx-1' },
      });
    });
  });

  describe('findAll - Búsqueda por descripción, categoría o monto', () => {
    it('debe filtrar por descripción, categoría y moneda cuando recibe search de texto', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([]);

      await service.findAll('user-1', {
        month: 12,
        year: 2026,
        search: 'Supermercado',
      });

      expect(mockPrisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            OR: [
              {
                description: {
                  contains: 'Supermercado',
                  mode: 'insensitive',
                },
              },
              {
                notes: {
                  contains: 'Supermercado',
                  mode: 'insensitive',
                },
              },
              {
                category: {
                  name: { contains: 'Supermercado', mode: 'insensitive' },
                },
              },
              { currency: { contains: 'Supermercado', mode: 'insensitive' } },
              {
                expenseSplit: {
                  groupExpense: {
                    group: {
                      name: { contains: 'Supermercado', mode: 'insensitive' },
                    },
                  },
                },
              },
            ],
          }),
        }),
      );
    });

    it('debe incluir coincidencia por monto numérico cuando search es un importe formateado', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([]);

      await service.findAll('user-1', { search: '$15.000' });

      expect(mockPrisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { amount: 15000 },
              { originalAmount: 15000 },
            ]),
          }),
        }),
      );
    });
  });

  describe('getAnalytics - Evolución anual, comparativa mensual y tabla por categoría', () => {
    it('calcula evolución mensual, delta contra mes anterior y desglose por categoría', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-nov-1',
          amount: 10000,
          type: 'EXPENSE',
          date: new Date(2026, 10, 10),
          categoryId: 'cat-food',
          category: { id: 'cat-food', name: 'Comida', icon: '#F59E0B' },
        },
        {
          id: 'tx-dec-1',
          amount: 15000,
          type: 'EXPENSE',
          date: new Date(2026, 11, 5),
          categoryId: 'cat-food',
          category: { id: 'cat-food', name: 'Comida', icon: '#F59E0B' },
        },
        {
          id: 'tx-dec-2',
          amount: 5000,
          type: 'EXPENSE',
          date: new Date(2026, 11, 12),
          categoryId: 'cat-trans',
          category: { id: 'cat-trans', name: 'Transporte', icon: '#3B82F6' },
        },
        {
          id: 'tx-dec-inc',
          amount: 100000,
          type: 'INCOME',
          date: new Date(2026, 11, 1),
          categoryId: 'cat-sal',
          category: { id: 'cat-sal', name: 'Sueldo', icon: '#10B981' },
        },
      ]);

      const analytics = await service.getAnalytics('user-1', 2026, 12);

      expect(analytics.year).toBe(2026);
      expect(analytics.month).toBe(12);
      expect(analytics.monthlyEvolution).toHaveLength(12);
      expect(analytics.monthComparison.currentExpense).toBe(20000);
      expect(analytics.monthComparison.previousExpense).toBe(10000);
      expect(analytics.monthComparison.expenseDeltaPct).toBe(100);
      expect(analytics.annualTotals.income).toBe(100000);
      expect(analytics.annualTotals.expense).toBe(30000);
      expect(analytics.annualTotals.balance).toBe(70000);
      expect(analytics.monthlyCategories[0]).toMatchObject({
        name: 'Comida',
        total: 15000,
        sharePct: 75,
        previousMonthTotal: 10000,
        deltaPct: 50,
      });
      expect(analytics.annualCategories).toHaveLength(2);
    });
  });

  describe('Integridad strictPayments, multimoneda y zona horaria CSV (AUD3-05, AUD3-14)', () => {
    it('bloquea borrar una transacción personal vinculada a un split de grupo con strictPayments activo', async () => {
      mockPrisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-linked',
        userId: 'debtor-1',
      });
      mockPrisma.expenseSplit.findMany.mockResolvedValue([
        {
          id: 'split-1',
          userId: 'debtor-1',
          groupExpense: {
            paidById: 'payer-1',
            group: { strictPayments: true },
          },
        },
      ]);

      await expect(service.remove('debtor-1', 'tx-linked')).rejects.toThrow(
        'modo estricto',
      );
      expect(mockPrisma.expenseSplit.update).not.toHaveBeenCalled();
    });

    it('limpia campos de moneda extranjera al actualizar una transacción a ARS', async () => {
      mockPrisma.transaction.findUnique.mockResolvedValue({
        id: 'tx-usd',
        userId: 'user-1',
        currency: 'USD',
        amount: '145000.00',
        originalAmount: '100.00',
        exchangeRate: '1450.00',
        rateType: 'TARJETA',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        date: new Date('2026-08-15T12:00:00Z'),
      });
      mockPrisma.transaction.update.mockResolvedValue({
        id: 'tx-usd',
        type: 'EXPENSE',
        categoryId: 'cat-1',
        date: new Date('2026-08-15T12:00:00Z'),
      });

      await service.update('user-1', 'tx-usd', { currency: 'ARS' });

      expect(mockPrisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'ARS',
            originalAmount: null,
            exchangeRate: null,
            rateType: null,
          }),
        }),
      );
    });

    it('formatea fechas del CSV en UTC-3 (Argentina) evitando desplazar gastos nocturnos al día siguiente', async () => {
      mockPrisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-night',
          date: new Date('2026-04-01T01:30:00.000Z'), // 2026-03-31 22:30 ART
          type: 'EXPENSE',
          amount: '5000.00',
          currency: 'ARS',
          originalAmount: null,
          exchangeRate: null,
          rateType: null,
          description: 'Cena',
          category: { name: 'Comida' },
        },
      ]);

      const res = await service.exportCsv('user-1', {
        from: '2026-03-01',
        to: '2026-03-31',
      });

      expect(res.csv).toContain('2026-03-31,Gasto');
    });
  });
});
