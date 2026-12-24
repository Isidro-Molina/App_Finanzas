import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { BudgetsService } from './budgets.service';

describe('BudgetsService - Presupuestos y agregaciones', () => {
  let service: BudgetsService;
  let mockPrisma: any;
  let mockNotifications: any;
  let mockBilling: any;

  beforeEach(() => {
    mockPrisma = {
      budget: {
        findMany: jest.fn(),
        upsert: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
      },
      category: {
        findFirst: jest.fn(),
      },
      transaction: {
        groupBy: jest.fn(),
        aggregate: jest.fn(),
      },
      notification: {
        findFirst: jest.fn(),
      },
    };
    mockNotifications = {
      create: jest.fn().mockResolvedValue(undefined),
    };
    mockBilling = {
      assertCanUpsertBudget: jest.fn().mockResolvedValue(undefined),
    };
    service = new BudgetsService(mockPrisma, mockNotifications, mockBilling);
  });

  describe('upsert - Validaciones', () => {
    it('debe arrojar NotFoundException si la categoría no existe o está eliminada', async () => {
      mockPrisma.category.findFirst.mockResolvedValue(null);

      await expect(
        service.upsert('user-1', {
          categoryId: 'non-existent',
          amount: '500.00',
          month: 7,
          year: 2026,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe arrojar BadRequestException si la categoría es de tipo INCOME', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-income',
        type: 'INCOME',
        isDeleted: false,
      });

      await expect(
        service.upsert('user-1', {
          categoryId: 'cat-income',
          amount: '500.00',
          month: 7,
          year: 2026,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe propagar 403 ForbiddenException al superar el limite de 2 presupuestos mensuales', async () => {
      mockPrisma.category.findFirst.mockResolvedValue({
        id: 'cat-3',
        type: 'EXPENSE',
        isDeleted: false,
      });
      mockBilling.assertCanUpsertBudget.mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_BUDGETS',
          message: 'Límite alcanzado',
        }),
      );

      await expect(
        service.upsert('user-free', {
          categoryId: 'cat-3',
          amount: '500.00',
          month: 12,
          year: 2026,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('findAll - Optimización agregada groupBy (sin N+1)', () => {
    it('debe consultar groupBy una sola vez y computar spent, remaining y pctUsed', async () => {
      mockPrisma.budget.findMany.mockResolvedValue([
        {
          id: 'b-1',
          categoryId: 'cat-1',
          amount: '1000.00',
          category: { id: 'cat-1', name: 'Super', icon: '🛒', type: 'EXPENSE' },
        },
        {
          id: 'b-2',
          categoryId: 'cat-2',
          amount: '500.00',
          category: {
            id: 'cat-2',
            name: 'Salidas',
            icon: '🍻',
            type: 'EXPENSE',
          },
        },
      ]);

      mockPrisma.transaction.groupBy.mockResolvedValue([
        { categoryId: 'cat-1', _sum: { amount: '750.00' } },
        { categoryId: 'cat-2', _sum: { amount: '100.00' } },
      ]);

      const result = await service.findAll('user-1', 7, 2026);

      expect(mockPrisma.transaction.groupBy).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(2);

      const b1 = result.find((b) => b.categoryId === 'cat-1');
      expect(b1?.spent).toBe(750);
      expect(b1?.remaining).toBe(250);
      expect(b1?.pctUsed).toBe(75);

      const b2 = result.find((b) => b.categoryId === 'cat-2');
      expect(b2?.spent).toBe(100);
      expect(b2?.remaining).toBe(400);
      expect(b2?.pctUsed).toBe(20);
    });

    it('debe retornar lista vacía inmediatamente si no hay presupuestos', async () => {
      mockPrisma.budget.findMany.mockResolvedValue([]);

      const result = await service.findAll('user-1', 7, 2026);

      expect(result).toEqual([]);
      expect(mockPrisma.transaction.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('checkAndNotifyBudgetAlert - Alertas 80% y 100%', () => {
    it('debe crear BUDGET_ALERT al alcanzar el 80% del límite mensual', async () => {
      mockPrisma.budget.findUnique.mockResolvedValue({
        id: 'b-1',
        amount: '100000.00',
        category: { name: 'Salidas' },
      });
      mockPrisma.transaction.aggregate.mockResolvedValue({
        _sum: { amount: '85000.00' },
      });
      mockPrisma.notification.findFirst.mockResolvedValue(null);

      await service.checkAndNotifyBudgetAlert(
        'user-1',
        'cat-1',
        new Date(2026, 11, 10),
      );

      expect(mockNotifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          type: 'BUDGET_ALERT',
          relatedId: 'b-1:80',
          title: 'Cerca del límite en Salidas',
        }),
      );
    });

    it('debe crear BUDGET_ALERT de límite superado al alcanzar 100% y no duplicar si ya existe', async () => {
      mockPrisma.budget.findUnique.mockResolvedValue({
        id: 'b-1',
        amount: '100000.00',
        category: { name: 'Comida' },
      });
      mockPrisma.transaction.aggregate.mockResolvedValue({
        _sum: { amount: '110000.00' },
      });
      mockPrisma.notification.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'notif-existing' });

      await service.checkAndNotifyBudgetAlert(
        'user-1',
        'cat-1',
        new Date(2026, 11, 10),
      );
      await service.checkAndNotifyBudgetAlert(
        'user-1',
        'cat-1',
        new Date(2026, 11, 12),
      );

      expect(mockNotifications.create).toHaveBeenCalledTimes(1);
      expect(mockNotifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'BUDGET_ALERT',
          relatedId: 'b-1:100',
          title: 'Límite superado en Comida',
        }),
      );
    });
  });
});
