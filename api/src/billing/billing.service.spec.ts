import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { BillingService } from './billing.service';
import { PLAN_LIMIT_CODES } from './billing.constants';

describe('BillingService - Planes, limites Gratis y webhook RevenueCat', () => {
  let service: BillingService;
  let mockPrisma: any;
  const originalWebhookSecret = process.env.REVENUECAT_WEBHOOK_SECRET;
  const originalRcApiKey = process.env.REVENUECAT_API_KEY;

  beforeEach(() => {
    process.env.REVENUECAT_WEBHOOK_SECRET = 'test_rc_webhook_secret_123';
    delete process.env.REVENUECAT_API_KEY;

    mockPrisma = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      group: {
        count: jest.fn().mockResolvedValue(0),
      },
      category: {
        count: jest.fn().mockResolvedValue(0),
      },
      budget: {
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      receiptScanUsage: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
      },
    };

    service = new BillingService(mockPrisma);
  });

  afterAll(() => {
    if (originalWebhookSecret === undefined) {
      delete process.env.REVENUECAT_WEBHOOK_SECRET;
    } else {
      process.env.REVENUECAT_WEBHOOK_SECRET = originalWebhookSecret;
    }
    if (originalRcApiKey === undefined) {
      delete process.env.REVENUECAT_API_KEY;
    } else {
      process.env.REVENUECAT_API_KEY = originalRcApiKey;
    }
  });

  describe('isProActive y getStatus', () => {
    it('evalua isPro correctamente para FREE, PRO vigente y Plan Viaje vencido', () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      expect(
        service.isProActive({ planTier: 'FREE', proExpiresAt: null }, now),
      ).toBe(false);
      expect(
        service.isProActive({ planTier: 'PRO', proExpiresAt: null }, now),
      ).toBe(true);
      expect(
        service.isProActive(
          {
            planTier: 'PRO',
            proExpiresAt: new Date('2026-12-30T12:00:00.000Z'),
          },
          now,
        ),
      ).toBe(true);
      expect(
        service.isProActive(
          {
            planTier: 'PRO',
            proExpiresAt: new Date('2026-12-20T12:00:00.000Z'),
          },
          now,
        ),
      ).toBe(false);
    });

    it('getStatus devuelve limites concretos para FREE y null (ilimitado) para PRO', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-free',
        isDeleted: false,
        planTier: 'FREE',
        proExpiresAt: null,
        visibleCurrencies: ['ARS', 'USD', 'EUR'],
      });
      mockPrisma.group.count.mockResolvedValueOnce(2);
      mockPrisma.category.count.mockResolvedValueOnce(1);
      mockPrisma.budget.count.mockResolvedValueOnce(2);
      mockPrisma.receiptScanUsage.findUnique.mockResolvedValueOnce({
        count: 3,
      });

      const freeStatus = await service.getStatus('user-free', now);
      expect(freeStatus.isPro).toBe(false);
      expect(freeStatus.planTier).toBe('FREE');
      expect(freeStatus.expiresAt).toBeNull();
      expect(freeStatus.limits).toEqual({
        groupsUsed: 2,
        groupsMax: 3,
        categoriesUsed: 1,
        categoriesMax: 3,
        budgetsUsed: 2,
        budgetsMax: 2,
        scansUsed: 3,
        scansMax: 3,
        voiceUsed: 0,
        voiceMax: 3,
        visibleCurrenciesUsed: 3,
        visibleCurrenciesMax: 3,
      });

      const expiresAt = new Date('2027-01-15T00:00:00.000Z');
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: 'user-pro',
        isDeleted: false,
        planTier: 'PRO',
        proExpiresAt: expiresAt,
        visibleCurrencies: ['ARS', 'USD', 'EUR', 'BRL'],
      });
      mockPrisma.group.count.mockResolvedValueOnce(5);
      mockPrisma.category.count.mockResolvedValueOnce(8);
      mockPrisma.budget.count.mockResolvedValueOnce(4);
      mockPrisma.receiptScanUsage.findUnique.mockResolvedValueOnce({
        count: 10,
      });

      const proStatus = await service.getStatus('user-pro', now);
      expect(proStatus.isPro).toBe(true);
      expect(proStatus.planTier).toBe('PRO');
      expect(proStatus.expiresAt).toBe(expiresAt.toISOString());
      expect(proStatus.limits.groupsMax).toBeNull();
      expect(proStatus.limits.categoriesMax).toBeNull();
      expect(proStatus.limits.budgetsMax).toBeNull();
      expect(proStatus.limits.scansMax).toBeNull();
      expect(proStatus.limits.voiceMax).toBeNull();
      expect(proStatus.limits.visibleCurrenciesMax).toBeNull();
    });
  });

  describe('Enforcement de limites Gratis (403 Forbidden)', () => {
    const freeUser = {
      id: 'user-free',
      isDeleted: false,
      planTier: 'FREE',
      proExpiresAt: null,
      visibleCurrencies: ['ARS', 'USD', 'EUR'],
    };
    const proUser = {
      id: 'user-pro',
      isDeleted: false,
      planTier: 'PRO',
      proExpiresAt: new Date(Date.now() + 86400000),
      visibleCurrencies: ['ARS', 'USD', 'EUR', 'BRL'],
    };

    it('bloquea creacion del 4to grupo activo en Gratis con PLAN_LIMIT_GROUPS y permite en Pro', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);
      mockPrisma.group.count.mockResolvedValueOnce(2);
      await expect(
        service.assertCanCreateGroup('user-free'),
      ).resolves.toBeUndefined();

      mockPrisma.group.count.mockResolvedValueOnce(3);

      await expect(
        service.assertCanCreateGroup('user-free'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: PLAN_LIMIT_CODES.GROUPS }),
      });

      mockPrisma.user.findUnique.mockResolvedValue(proUser);
      await expect(
        service.assertCanCreateGroup('user-pro'),
      ).resolves.toBeUndefined();
    });

    it('bloquea creacion de 4ta categoria propia en Gratis con PLAN_LIMIT_CATEGORIES', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);
      mockPrisma.category.count.mockResolvedValueOnce(3);

      await expect(
        service.assertCanCreateCategory('user-free'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: PLAN_LIMIT_CODES.CATEGORIES,
        }),
      });
    });

    it('bloquea 3er limite de presupuesto en el mismo mes con PLAN_LIMIT_BUDGETS pero permite editar uno existente', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);
      mockPrisma.budget.findUnique.mockResolvedValueOnce({
        id: 'existing-budget',
      });
      await expect(
        service.assertCanUpsertBudget('user-free', 'cat-1', 12, 2026),
      ).resolves.toBeUndefined();

      mockPrisma.budget.findUnique.mockResolvedValueOnce(null);
      mockPrisma.budget.count.mockResolvedValueOnce(2);
      await expect(
        service.assertCanUpsertBudget('user-free', 'cat-3', 12, 2026),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: PLAN_LIMIT_CODES.BUDGETS }),
      });
    });

    it('bloquea transacciones en una 4ta moneda no habilitada en Gratis con PLAN_LIMIT_CURRENCIES', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);
      await expect(
        service.assertCanUseTransactionCurrency('user-free', 'USD'),
      ).resolves.toBeUndefined();

      await expect(
        service.assertCanUseTransactionCurrency('user-free', 'BRL'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: PLAN_LIMIT_CODES.CURRENCIES,
        }),
      });

      mockPrisma.user.findUnique.mockResolvedValue(proUser);
      await expect(
        service.assertCanUseTransactionCurrency('user-pro', 'BRL'),
      ).resolves.toBeUndefined();
    });

    it('bloquea exportacion CSV fuera del mes corriente en Gratis con PLAN_LIMIT_CSV_RANGE', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);

      await expect(
        service.assertCanExportCsvRange(
          'user-free',
          '2026-12-01',
          '2026-12-23',
          now,
        ),
      ).resolves.toBeUndefined();

      await expect(
        service.assertCanExportCsvRange(
          'user-free',
          '2026-11-01',
          '2026-12-23',
          now,
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: PLAN_LIMIT_CODES.CSV_RANGE }),
      });

      await expect(
        service.assertCanExportCsvRange('user-free', undefined, undefined, now),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.user.findUnique.mockResolvedValue(proUser);
      await expect(
        service.assertCanExportCsvRange(
          'user-pro',
          '2026-01-01',
          '2026-12-23',
          now,
        ),
      ).resolves.toBeUndefined();
    });

    it('limita escaneo de tickets a 3 por mes en Gratis con PLAN_LIMIT_RECEIPT_SCANS y permite ilimitado en Pro', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      mockPrisma.user.findUnique.mockResolvedValue(freeUser);
      mockPrisma.receiptScanUsage.findUnique.mockResolvedValueOnce({
        count: 2,
      });
      mockPrisma.receiptScanUsage.upsert.mockResolvedValueOnce({ count: 3 });

      const consumed = await service.consumeReceiptScan('user-free', now);
      expect(consumed).toEqual({ used: 3, max: 3 });

      mockPrisma.receiptScanUsage.findUnique.mockResolvedValueOnce({
        count: 3,
      });
      await expect(
        service.consumeReceiptScan('user-free', now),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: PLAN_LIMIT_CODES.RECEIPT_SCANS,
        }),
      });

      mockPrisma.user.findUnique.mockResolvedValue(proUser);
      mockPrisma.receiptScanUsage.upsert.mockResolvedValueOnce({ count: 4 });
      const proConsumed = await service.consumeReceiptScan('user-pro', now);
      expect(proConsumed).toEqual({ used: 4, max: null });
    });
  });

  describe('handleRevenueCatWebhook', () => {
    const authHeader = 'Bearer test_rc_webhook_secret_123';

    it('rechaza con UnauthorizedException si falta o es invalido el Authorization secret', async () => {
      await expect(
        service.handleRevenueCatWebhook('Bearer wrong_secret', {
          event: { type: 'INITIAL_PURCHASE', app_user_id: 'u1' },
        }),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        service.handleRevenueCatWebhook(undefined, {
          event: { type: 'INITIAL_PURCHASE', app_user_id: 'u1' },
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rechaza payload malformado con BadRequestException e ignora eventos TEST', async () => {
      await expect(
        service.handleRevenueCatWebhook(authHeader, {}),
      ).rejects.toThrow(BadRequestException);

      const testRes = await service.handleRevenueCatWebhook(authHeader, {
        event: { type: 'TEST' },
      });
      expect(testRes).toEqual({
        received: true,
        ignored: true,
        reason: 'TEST_EVENT',
      });
    });

    it('activa Plan Pro en INITIAL_PURCHASE y actualiza vencimiento', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      const expMs = new Date('2027-01-23T12:00:00.000Z').getTime();

      mockPrisma.user.findFirst.mockResolvedValue({
        id: 'user-1',
        planTier: 'FREE',
        proExpiresAt: null,
        revenueCatAppUserId: null,
      });
      mockPrisma.user.update.mockResolvedValue({});

      const res = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'INITIAL_PURCHASE',
            app_user_id: 'user-1',
            product_id: 'finova_pro_monthly',
            expiration_at_ms: expMs,
          },
        },
        now,
      );

      expect(res.updated).toBe(true);
      expect(res.planTier).toBe('PRO');
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          planTier: 'PRO',
          proExpiresAt: new Date(expMs),
          revenueCatAppUserId: 'user-1',
        },
      });
    });

    it('activa Plan Viaje 15 dias en NON_RENEWING_PURCHASE de forma idempotente sin acortar vencimientos mayores', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      const purchasedAtMs = now.getTime();
      const expected15d = new Date(purchasedAtMs + 15 * 24 * 60 * 60 * 1000);

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-1',
        planTier: 'FREE',
        proExpiresAt: null,
        revenueCatAppUserId: 'user-1',
      });
      mockPrisma.user.update.mockResolvedValue({});

      const first = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'NON_RENEWING_PURCHASE',
            app_user_id: 'user-1',
            product_id: 'finova_travel_15d',
            purchased_at_ms: purchasedAtMs,
          },
        },
        now,
      );
      expect(first.proExpiresAt).toBe(expected15d.toISOString());

      // Reintento de un pase viejo de 7 dias no debe acortar el de 15 dias ya activo
      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-1',
        planTier: 'PRO',
        proExpiresAt: expected15d,
        revenueCatAppUserId: 'user-1',
      });
      const second = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'NON_RENEWING_PURCHASE',
            app_user_id: 'user-1',
            product_id: 'finova_travel_7d',
            purchased_at_ms: purchasedAtMs,
          },
        },
        now,
      );
      expect(second.proExpiresAt).toBe(expected15d.toISOString());
    });

    it('ignora EXPIRATION obsoleta si el usuario ya renovo y revoca inmediatamente en REFUND', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      const futureExp = new Date('2027-02-01T00:00:00.000Z');

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-1',
        planTier: 'PRO',
        proExpiresAt: futureExp,
        revenueCatAppUserId: 'user-1',
      });

      const stale = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'EXPIRATION',
            app_user_id: 'user-1',
            expiration_at_ms: new Date('2026-12-20T00:00:00.000Z').getTime(),
          },
        },
        now,
      );
      expect(stale).toEqual({
        received: true,
        ignored: true,
        reason: 'STALE_EXPIRATION',
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-1',
        planTier: 'PRO',
        proExpiresAt: futureExp,
        revenueCatAppUserId: 'user-1',
      });
      mockPrisma.user.update.mockResolvedValue({});

      const refunded = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'REFUND',
            app_user_id: 'user-1',
          },
        },
        now,
      );
      expect(refunded.planTier).toBe('FREE');
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          planTier: 'FREE',
          proExpiresAt: now,
        },
      });
    });

    it('ignora CANCELLATION fuera de orden si ya existe renovación más lejana y protege Lifetime Pro (AUD3-15)', async () => {
      const now = new Date('2026-12-23T12:00:00.000Z');
      const renewedExp = new Date('2027-02-01T00:00:00.000Z');
      const oldCancelExp = new Date('2026-12-20T00:00:00.000Z');

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-1',
        planTier: 'PRO',
        proExpiresAt: renewedExp,
        revenueCatAppUserId: 'user-1',
      });

      const staleCancel = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'CANCELLATION',
            app_user_id: 'user-1',
            expiration_at_ms: oldCancelExp.getTime(),
          },
        },
        now,
      );
      expect(staleCancel.ignored).toBe(true);
      expect(staleCancel.reason).toBe('STALE_CANCELLATION');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();

      // Lifetime Pro (proExpiresAt === null) no debe degradarse por EXPIRATION ni CANCELLATION
      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: 'user-life',
        planTier: 'PRO',
        proExpiresAt: null,
        revenueCatAppUserId: 'user-life',
      });

      const expRes = await service.handleRevenueCatWebhook(
        authHeader,
        {
          event: {
            type: 'EXPIRATION',
            app_user_id: 'user-life',
            expiration_at_ms: oldCancelExp.getTime(),
          },
        },
        now,
      );
      expect(expRes.ignored).toBe(true);
      expect(expRes.reason).toBe('LIFETIME_PRO_PROTECTED');
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('syncSubscription (AUD3-01)', () => {
    it('ignora revenueCatAppUserId arbitrario del cliente y no permite vincular IDs ajenos', async () => {
      mockPrisma.user.findUnique
        .mockResolvedValueOnce({
          id: 'user-1',
          isDeleted: false,
          planTier: 'FREE',
          proExpiresAt: null,
          revenueCatAppUserId: null,
        })
        .mockResolvedValueOnce({
          id: 'user-1',
          isDeleted: false,
          planTier: 'FREE',
          proExpiresAt: null,
          visibleCurrencies: ['ARS', 'USD', 'EUR'],
        });

      const status = await service.syncSubscription('user-1', {
        revenueCatAppUserId: 'victim-pro-user-id',
      });

      expect(mockPrisma.user.update).not.toHaveBeenCalled();
      expect(status.planTier).toBe('FREE');
    });

    it('evalúa el corte mensual de exportación CSV en UTC-3 (Argentina) aunque el servidor corra en UTC (AUD3-05)', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-free',
        isDeleted: false,
        planTier: 'FREE',
        proExpiresAt: null,
        visibleCurrencies: ['ARS', 'USD', 'EUR'],
      });
      // 2026-04-01T01:30:00Z corresponde al 2026-03-31 22:30 en Argentina (mes 2026-03)
      const march31NightUtc = new Date('2026-04-01T01:30:00.000Z');
      await expect(
        service.assertCanExportCsvRange(
          'user-free',
          '2026-03-01',
          '2026-03-31',
          march31NightUtc,
        ),
      ).resolves.toBeUndefined();
    });
  });
});
