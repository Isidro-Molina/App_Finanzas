import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ExpensesService } from './expenses.service';

describe('ExpensesService - Reglas de negocio y categorías grupales', () => {
  let service: ExpensesService;
  let mockPrisma: any;
  let mockNotifications: any;
  let mockBudgets: any;
  let mockBilling: any;

  beforeEach(() => {
    mockPrisma = {
      groupMember: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ userId: 'user-1', status: 'ACTIVE' }),
      },
      group: {
        findUnique: jest.fn(),
      },
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'user-1', name: 'Isidro' }),
      },
      category: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      groupExpense: {
        create: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      expenseSplit: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      transaction: {
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(mockPrisma)),
    };
    mockNotifications = {
      create: jest.fn().mockResolvedValue(undefined),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    mockBudgets = {
      checkAndNotifyBudgetAlert: jest.fn().mockResolvedValue(undefined),
    };
    mockBilling = {
      assertCanUseTransactionCurrency: jest.fn().mockResolvedValue(undefined),
    };

    service = new ExpensesService(
      mockPrisma,
      mockNotifications,
      mockBudgets,
      mockBilling,
    );
  });

  describe('addExpense', () => {
    it('debe rechazar participantes duplicados en splits personalizados', async () => {
      mockPrisma.group.findUnique.mockResolvedValue({
        id: 'group-1',
        name: 'Cena',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      });

      await expect(
        service.addExpense('user-1', 'group-1', {
          description: 'Pizza',
          amount: '100',
          splits: [
            { userId: 'user-1', amount: '50' },
            { userId: 'user-1', amount: '50' },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar el uso de una categoría privada perteneciente a otro usuario', async () => {
      mockPrisma.group.findUnique.mockResolvedValue({
        id: 'group-1',
        name: 'Cena',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      });
      mockPrisma.category.findUnique.mockResolvedValue({
        id: 'cat-other',
        userId: 'user-999',
        type: 'EXPENSE',
        isDeleted: false,
      });

      await expect(
        service.addExpense('user-1', 'group-1', {
          description: 'Pizza',
          amount: '100',
          categoryId: 'cat-other',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe registrar un gasto grupal en USD (Dólar Tarjeta) y calcular la parte proporcional en USD para el pagador', async () => {
      mockPrisma.group.findUnique.mockResolvedValue({
        id: 'group-1',
        name: 'Viaje',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      });
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-otros',
        name: 'Otros',
        userId: null,
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.groupExpense.create.mockResolvedValue({
        id: 'exp-usd-1',
        groupId: 'group-1',
        paidById: 'user-1',
        description: 'Hotel',
        amount: '145000.00',
        currency: 'USD',
        originalAmount: '100.00',
        exchangeRate: '1450.00',
        rateType: 'TARJETA',
        splits: [
          {
            id: 'split-1',
            userId: 'user-1',
            amountOwed: '72500.00',
            isPaid: true,
            paidCurrency: 'USD',
            user: { id: 'user-1', name: 'Isidro' },
          },
          {
            id: 'split-2',
            userId: 'user-2',
            amountOwed: '72500.00',
            isPaid: false,
            paidCurrency: null,
            user: { id: 'user-2', name: 'Mateo' },
          },
        ],
      });
      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-payer-1' });

      await service.addExpense('user-1', 'group-1', {
        description: 'Hotel',
        amount: '145000.00',
        currency: 'USD',
        originalAmount: '100.00',
        exchangeRate: '1450.00',
        rateType: 'TARJETA',
      });

      expect(mockPrisma.groupExpense.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            currency: 'USD',
            originalAmount: '100.00',
            exchangeRate: '1450.00',
            rateType: 'TARJETA',
            splits: {
              create: [
                expect.objectContaining({
                  userId: 'user-1',
                  amountOwed: '72500.00',
                  isPaid: true,
                  paidCurrency: 'USD',
                }),
                expect.objectContaining({
                  userId: 'user-2',
                  amountOwed: '72500.00',
                  isPaid: false,
                  paidCurrency: null,
                }),
              ],
            },
          }),
        }),
      );

      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            amount: '72500.00',
            currency: 'USD',
            originalAmount: '50.00',
            exchangeRate: '1450.00',
            rateType: 'TARJETA',
          }),
        }),
      );
    });

    it('debe persistir el desglose de ítems en un gasto grupal y rechazar si no coincide el total', async () => {
      mockPrisma.group.findUnique.mockResolvedValue({
        id: 'group-1',
        name: 'Asado',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      });
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-otros',
        name: 'Otros',
        userId: null,
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockPrisma.groupExpense.create.mockResolvedValue({
        id: 'exp-items-1',
        groupId: 'group-1',
        paidById: 'user-1',
        description: 'Asado completo',
        amount: '30000.00',
        splits: [
          {
            id: 's1',
            userId: 'user-1',
            amountOwed: '15000.00',
            isPaid: true,
            user: { id: 'user-1', name: 'Isidro' },
          },
          {
            id: 's2',
            userId: 'user-2',
            amountOwed: '15000.00',
            isPaid: false,
            user: { id: 'user-2', name: 'Mateo' },
          },
        ],
        items: [
          {
            id: 'gi-1',
            name: 'Carne',
            quantity: '1.00',
            unitPrice: '22000.00',
            total: '22000.00',
            position: 0,
          },
          {
            id: 'gi-2',
            name: 'Carbón y bebidas',
            quantity: '1.00',
            unitPrice: '8000.00',
            total: '8000.00',
            position: 1,
          },
        ],
      });
      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-p1' });

      await service.addExpense('user-1', 'group-1', {
        description: 'Asado completo',
        amount: '30000.00',
        items: [
          { name: 'Carne', quantity: 1, unitPrice: '22000.00' },
          { name: 'Carbón y bebidas', quantity: 1, unitPrice: '8000.00' },
        ],
      });

      expect(mockPrisma.groupExpense.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            items: {
              create: [
                {
                  name: 'Carne',
                  quantity: '1.00',
                  unitPrice: '22000.00',
                  total: '22000.00',
                  position: 0,
                },
                {
                  name: 'Carbón y bebidas',
                  quantity: '1.00',
                  unitPrice: '8000.00',
                  total: '8000.00',
                  position: 1,
                },
              ],
            },
          }),
        }),
      );

      await expect(
        service.addExpense('user-1', 'group-1', {
          description: 'Asado con ítem vacío',
          amount: '30000.00',
          items: [{ name: '   ', quantity: 1, unitPrice: '10000.00' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe devolver el gasto existente sin duplicar si se reintenta con la misma fecha exacta', async () => {
      const isoDate = '2026-12-27T21:15:00.123Z';
      mockPrisma.group.findUnique.mockResolvedValue({
        id: 'group-1',
        name: 'Asado',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      });
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-otros',
        name: 'Otros',
        userId: null,
        type: 'EXPENSE',
        isDeleted: false,
      });
      const existing = {
        id: 'exp-existing',
        groupId: 'group-1',
        paidById: 'user-1',
        description: 'Carnicería',
        amount: '25000.00',
        date: new Date(isoDate),
        splits: [],
        items: [],
      };
      mockPrisma.groupExpense.findFirst.mockResolvedValueOnce(existing);

      const res = await service.addExpense('user-1', 'group-1', {
        description: 'Carnicería',
        amount: '25000.00',
        date: isoDate,
      });

      expect(res.id).toBe('exp-existing');
      expect(mockPrisma.groupExpense.create).not.toHaveBeenCalled();
      expect(mockPrisma.transaction.create).not.toHaveBeenCalled();
    });
  });

  describe('updateExpense', () => {
    const baseExisting = {
      id: 'exp-1',
      groupId: 'group-1',
      paidById: 'user-1',
      description: 'Asado original',
      amount: '20000.00',
      currency: 'ARS',
      originalAmount: null,
      exchangeRate: null,
      rateType: null,
      date: new Date('2026-12-27T18:00:00.000Z'),
      categoryId: 'cat-comida',
      group: {
        id: 'group-1',
        name: 'Amigos',
        members: [
          { userId: 'user-1', status: 'ACTIVE' },
          { userId: 'user-2', status: 'ACTIVE' },
        ],
      },
      splits: [
        {
          id: 'split-1',
          userId: 'user-1',
          amountOwed: '10000.00',
          isPaid: true,
          paidCurrency: 'ARS',
          transactionId: 'tx-payer-1',
          user: { id: 'user-1', name: 'Isidro' },
        },
        {
          id: 'split-2',
          userId: 'user-2',
          amountOwed: '10000.00',
          isPaid: false,
          paidCurrency: null,
          transactionId: null,
          user: { id: 'user-2', name: 'Mateo' },
        },
      ],
      items: [],
    };

    it('debe rechazar la edición si el usuario no es quien cargó el gasto', async () => {
      mockPrisma.groupMember.findUnique.mockResolvedValue({
        userId: 'user-2',
        status: 'ACTIVE',
      });
      mockPrisma.groupExpense.findUnique.mockResolvedValue(baseExisting);

      await expect(
        service.updateExpense('user-2', 'group-1', 'exp-1', {
          description: 'Cambio no autorizado',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe actualizar descripción, monto, splits e ítems y sincronizar la transacción personal del pagador', async () => {
      mockPrisma.groupExpense.findUnique
        .mockResolvedValueOnce(baseExisting)
        .mockResolvedValueOnce({
          ...baseExisting,
          description: 'Asado completo',
          amount: '30000.00',
        });
      mockPrisma.category.findUnique.mockResolvedValue({
        id: 'cat-salidas',
        name: 'Salidas',
        userId: null,
        type: 'EXPENSE',
        isDeleted: false,
      });

      const result = await service.updateExpense('user-1', 'group-1', 'exp-1', {
        description: 'Asado completo',
        amount: '30000.00',
        categoryId: 'cat-salidas',
        splits: [
          { userId: 'user-1', amount: '15000.00' },
          { userId: 'user-2', amount: '15000.00' },
        ],
        items: [
          { name: 'Carne', quantity: 1, unitPrice: '20000.00' },
          { name: 'Bebidas', quantity: 1, unitPrice: '10000.00' },
        ],
      });

      expect(result?.description).toBe('Asado completo');
      expect(mockPrisma.groupExpense.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'exp-1' },
          data: expect.objectContaining({
            description: 'Asado completo',
            amount: '30000.00',
            categoryId: 'cat-salidas',
          }),
        }),
      );
      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'split-1' },
          data: expect.objectContaining({
            amountOwed: '15000.00',
            isPaid: true,
          }),
        }),
      );
      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'split-2' },
          data: expect.objectContaining({
            amountOwed: '15000.00',
            isPaid: false,
          }),
        }),
      );
      expect(mockPrisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tx-payer-1' },
          data: expect.objectContaining({
            amount: '15000.00',
            categoryId: 'cat-salidas',
            description: 'Asado completo',
          }),
        }),
      );
    });

    it('debe permitir editar descripción/categoría aun cuando otro miembro ya pagó su parte', async () => {
      const withPaidOther = {
        ...baseExisting,
        splits: [
          baseExisting.splits[0],
          { ...baseExisting.splits[1], isPaid: true, paidCurrency: 'ARS' },
        ],
      };
      mockPrisma.groupExpense.findUnique
        .mockResolvedValueOnce(withPaidOther)
        .mockResolvedValueOnce({
          ...withPaidOther,
          description: 'Asado corregido',
        });

      const res = await service.updateExpense('user-1', 'group-1', 'exp-1', {
        description: 'Asado corregido',
      });

      expect(res?.description).toBe('Asado corregido');
      expect(mockPrisma.expenseSplit.delete).not.toHaveBeenCalled();
      expect(mockPrisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tx-payer-1' },
          data: expect.objectContaining({
            description: 'Asado corregido',
          }),
        }),
      );
    });

    it('debe bloquear cambios en el monto de un split ya pagado por otro miembro', async () => {
      const withPaidOther = {
        ...baseExisting,
        splits: [
          baseExisting.splits[0],
          { ...baseExisting.splits[1], isPaid: true, paidCurrency: 'ARS' },
        ],
      };
      mockPrisma.groupExpense.findUnique.mockResolvedValue(withPaidOther);

      await expect(
        service.updateExpense('user-1', 'group-1', 'exp-1', {
          amount: '30000.00',
          splits: [
            { userId: 'user-1', amount: '15000.00' },
            { userId: 'user-2', amount: '15000.00' },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe bloquear cambio de moneda si otro miembro ya confirmó su pago', async () => {
      const withPaidOther = {
        ...baseExisting,
        splits: [
          baseExisting.splits[0],
          { ...baseExisting.splits[1], isPaid: true, paidCurrency: 'ARS' },
        ],
      };
      mockPrisma.groupExpense.findUnique.mockResolvedValue(withPaidOther);

      await expect(
        service.updateExpense('user-1', 'group-1', 'exp-1', {
          currency: 'USD',
          originalAmount: '20.00',
          exchangeRate: '1000.00',
          rateType: 'TARJETA',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('remove', () => {
    it('debe bloquear la eliminación si otro miembro ya tiene su pago confirmado', async () => {
      mockPrisma.groupExpense.findUnique.mockResolvedValue({
        id: 'exp-1',
        groupId: 'group-1',
        paidById: 'user-1',
        splits: [
          { id: 's-1', userId: 'user-1', isPaid: true },
          { id: 's-2', userId: 'user-2', isPaid: true },
        ],
      });

      await expect(
        service.remove('user-1', 'group-1', 'exp-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('toggleSplitPaid - Resolución inteligente de categorías del deudor', () => {
    it('debe asignar la categoría homónima del deudor si ambos tienen la misma categoría custom', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-1',
        amountOwed: '500',
        isPaid: false,
        transactionId: null,
        groupExpense: {
          id: 'exp-1',
          groupId: 'group-1',
          paidById: 'user-1',
          description: 'Supermercado',
          group: { name: 'Depto', strictPayments: false },
          category: {
            id: 'cat-user1-custom',
            name: 'Mascotas',
            userId: 'user-1',
            type: 'EXPENSE',
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });

      // El deudor (user-2) también tiene una categoría llamada "Mascotas"
      mockPrisma.category.findFirst.mockResolvedValueOnce({
        id: 'cat-user2-mascotas',
        name: 'Mascotas',
        userId: 'user-2',
        type: 'EXPENSE',
        isDeleted: false,
      });

      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-user2' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        transactionId: 'tx-user2',
      });

      await service.toggleSplitPaid('user-2', 'group-1', 'exp-1', 'split-2');

      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-2',
            categoryId: 'cat-user2-mascotas',
          }),
        }),
      );
    });

    it('debe caer en la categoría global "Otros" si la categoría custom del pagador no existe en el deudor', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-1',
        amountOwed: '500',
        isPaid: false,
        transactionId: null,
        groupExpense: {
          id: 'exp-1',
          groupId: 'group-1',
          paidById: 'user-1',
          description: 'Gasto específico',
          group: { name: 'Depto', strictPayments: false },
          category: {
            id: 'cat-user1-only',
            name: 'Hobby raro',
            userId: 'user-1',
            type: 'EXPENSE',
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });

      // 1ra búsqueda (homónima del deudor): null
      // 2da búsqueda ("Otros" global): cat-global-otros
      mockPrisma.category.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'cat-global-otros',
          name: 'Otros',
          userId: null,
          type: 'EXPENSE',
          isDeleted: false,
        });

      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-user2' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        transactionId: 'tx-user2',
      });

      await service.toggleSplitPaid('user-2', 'group-1', 'exp-1', 'split-2');

      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-2',
            categoryId: 'cat-global-otros',
          }),
        }),
      );
    });

    it('debe registrar paidCurrency = "USD" y moneda USD en la transacción personal cuando el deudor elige pagar en dólares', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-usd',
        amountOwed: '72500.00',
        isPaid: false,
        paidCurrency: null,
        transactionId: null,
        groupExpense: {
          id: 'exp-usd',
          groupId: 'group-1',
          paidById: 'user-1',
          description: 'Airbnb Miami',
          currency: 'USD',
          originalAmount: '100.00',
          exchangeRate: '1450.00',
          rateType: 'TARJETA',
          group: { name: 'Viaje USA', strictPayments: false },
          category: {
            id: 'cat-global-viajes',
            name: 'Viajes',
            userId: null,
            type: 'EXPENSE',
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });

      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-usd-debtor' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        paidCurrency: 'USD',
        transactionId: 'tx-usd-debtor',
      });

      await service.toggleSplitPaid(
        'user-2',
        'group-1',
        'exp-usd',
        'split-2',
        'USD',
      );

      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-2',
            amount: '72500.00',
            currency: 'USD',
            originalAmount: '50.00',
            exchangeRate: '1450.00',
            rateType: 'TARJETA',
            description: 'Airbnb Miami',
            notes: 'Pagado en USD',
          }),
        }),
      );

      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'split-2' },
          data: {
            isPaid: true,
            paidCurrency: 'USD',
            transactionId: 'tx-usd-debtor',
          },
        }),
      );
    });

    it('debe registrar paidCurrency = "ARS" y aclarar "Pagado en ARS" cuando el deudor salda un gasto en USD con pesos', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-usd',
        amountOwed: '72500.00',
        isPaid: false,
        paidCurrency: null,
        transactionId: null,
        groupExpense: {
          id: 'exp-usd',
          groupId: 'group-1',
          paidById: 'user-1',
          description: 'Airbnb Miami',
          currency: 'USD',
          originalAmount: '100.00',
          exchangeRate: '1450.00',
          rateType: 'TARJETA',
          group: { name: 'Viaje USA', strictPayments: false },
          category: {
            id: 'cat-global-viajes',
            name: 'Viajes',
            userId: null,
            type: 'EXPENSE',
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });

      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-ars-debtor' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        paidCurrency: 'ARS',
        transactionId: 'tx-ars-debtor',
      });

      await service.toggleSplitPaid(
        'user-2',
        'group-1',
        'exp-usd',
        'split-2',
        'ARS',
      );

      expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-2',
            amount: '72500.00',
            currency: 'ARS',
            originalAmount: null,
            exchangeRate: null,
            rateType: null,
            description: 'Airbnb Miami',
            notes: 'Pagado en ARS',
          }),
        }),
      );

      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'split-2' },
          data: {
            isPaid: true,
            paidCurrency: 'ARS',
            transactionId: 'tx-ars-debtor',
          },
        }),
      );
    });

    it('debe limpiar paidCurrency = null y eliminar la transacción personal al desmarcar un split pagado', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-usd',
        amountOwed: '72500.00',
        isPaid: true,
        paidCurrency: 'USD',
        transactionId: 'tx-usd-debtor',
        groupExpense: {
          id: 'exp-usd',
          groupId: 'group-1',
          paidById: 'user-1',
          description: 'Airbnb Miami',
          currency: 'USD',
          group: { name: 'Viaje USA', strictPayments: false },
          category: null,
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });

      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: false,
        paidCurrency: null,
        transactionId: null,
      });

      await service.toggleSplitPaid('user-2', 'group-1', 'exp-usd', 'split-2');

      expect(mockPrisma.transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: 'tx-usd-debtor', userId: 'user-2' },
      });
      expect(mockPrisma.expenseSplit.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'split-2' },
          data: {
            isPaid: false,
            paidCurrency: null,
            transactionId: null,
          },
        }),
      );
      expect(mockNotifications.create).not.toHaveBeenCalled();
    });

    it('debe notificar al pagador cuando el deudor marca como pagada su parte del gasto grupal', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-1',
        amountOwed: '15000.00',
        isPaid: false,
        paidCurrency: null,
        transactionId: null,
        groupExpense: {
          id: 'exp-1',
          groupId: 'group-1',
          paidById: 'user-1',
          paidBy: { id: 'user-1', name: 'Isidro' },
          description: 'Asado',
          currency: 'ARS',
          exchangeRate: null,
          rateType: null,
          group: { name: 'Amigos', strictPayments: false },
          category: {
            id: 'cat-comida',
            name: 'Comida',
            userId: null,
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });
      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-debtor-1' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        paidCurrency: 'ARS',
        transactionId: 'tx-debtor-1',
      });

      await service.toggleSplitPaid('user-2', 'group-1', 'exp-1', 'split-2');

      expect(mockNotifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          title: 'Pago registrado en Amigos',
          type: 'GROUP_EXPENSE',
          relatedId: 'group-1',
        }),
        mockPrisma,
      );
      expect(mockBudgets.checkAndNotifyBudgetAlert).toHaveBeenCalledWith(
        'user-2',
        'cat-comida',
        expect.any(Date),
      );
    });

    it('debe notificar al deudor cuando quien pagó el gasto confirma el cobro', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-2',
        userId: 'user-2',
        groupExpenseId: 'exp-brl',
        amountOwed: '21500.00',
        isPaid: false,
        paidCurrency: null,
        transactionId: null,
        groupExpense: {
          id: 'exp-brl',
          groupId: 'group-1',
          paidById: 'user-1',
          paidBy: { id: 'user-1', name: 'Isidro' },
          description: 'Cena Florianopolis',
          currency: 'BRL',
          exchangeRate: '215.00',
          rateType: 'BRL',
          group: { name: 'Brasil', strictPayments: true },
          category: {
            id: 'cat-comida',
            name: 'Comida',
            userId: null,
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });
      mockPrisma.transaction.create.mockResolvedValue({ id: 'tx-brl-1' });
      mockPrisma.expenseSplit.update.mockResolvedValue({
        id: 'split-2',
        isPaid: true,
        paidCurrency: 'BRL',
        transactionId: 'tx-brl-1',
      });

      await service.toggleSplitPaid(
        'user-1',
        'group-1',
        'exp-brl',
        'split-2',
        'BRL',
      );

      expect(mockNotifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-2',
          title: 'Pago confirmado en Brasil',
          type: 'GROUP_EXPENSE',
          relatedId: 'group-1',
        }),
        mockPrisma,
      );
    });

    it('bloquea addExpense en grupo saldado y valida exchangeRate positivo en divisas extranjeras (AUD3-18)', async () => {
      mockPrisma.group.findUnique.mockResolvedValueOnce({
        id: 'group-settled',
        name: 'Viaje Viejo',
        isSettled: true,
        members: [{ userId: 'user-1', status: 'ACTIVE' }],
      });

      await expect(
        service.addExpense('user-1', 'group-settled', {
          description: 'Café',
          amount: '1000',
        }),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.group.findUnique.mockResolvedValueOnce({
        id: 'group-open',
        name: 'Viaje',
        isSettled: false,
        members: [{ userId: 'user-1', status: 'ACTIVE' }],
      });
      mockPrisma.category.findFirst.mockResolvedValueOnce({
        id: 'cat-otros',
        name: 'Otros',
        userId: null,
        type: 'EXPENSE',
        isDeleted: false,
      });

      await expect(
        service.addExpense('user-1', 'group-open', {
          description: 'Hotel',
          amount: '100000',
          currency: 'USD',
          originalAmount: '100',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('no duplica transacciones personales si toggleSplitPaid compite con otro request concurrente (AUD3-09)', async () => {
      mockPrisma.expenseSplit.findUnique.mockResolvedValue({
        id: 'split-race',
        groupExpenseId: 'exp-1',
        userId: 'user-2',
        amountOwed: '5000.00',
        isPaid: false,
        transactionId: null,
        groupExpense: {
          id: 'exp-1',
          groupId: 'group-1',
          paidById: 'user-1',
          paidBy: { id: 'user-1', name: 'Isidro' },
          description: 'Cena',
          currency: 'ARS',
          group: { name: 'Amigos', strictPayments: false },
          category: {
            id: 'cat-1',
            name: 'Comida',
            userId: null,
            isDeleted: false,
          },
        },
        user: { id: 'user-2', name: 'Mateo', email: 'mateo@finova.com' },
      });
      mockPrisma.expenseSplit.updateMany = jest
        .fn()
        .mockResolvedValue({ count: 0 });

      await service.toggleSplitPaid('user-2', 'group-1', 'exp-1', 'split-race');

      expect(mockPrisma.transaction.create).not.toHaveBeenCalled();
      expect(mockNotifications.create).not.toHaveBeenCalled();
    });
  });
});
