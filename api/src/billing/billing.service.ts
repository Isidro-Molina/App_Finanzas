import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { PrismaService } from 'src/prisma/prisma.service';
import { getTzYearMonthDay } from 'src/common/utils/date-tz.util';
import {
  FREE_LIMITS,
  getMonthKey,
  PLAN_LIMIT_CODES,
  PlanTier,
  resolveTravelPassDays,
} from './billing.constants';
import { RevenueCatWebhookPayload } from './dto/revenuecat-webhook.dto';
import { SyncBillingDto } from './dto/sync-billing.dto';

export interface BillingLimitsStatus {
  groupsUsed: number;
  groupsMax: number | null;
  categoriesUsed: number;
  categoriesMax: number | null;
  budgetsUsed: number;
  budgetsMax: number | null;
  scansUsed: number;
  scansMax: number | null;
  voiceUsed: number;
  voiceMax: number | null;
  visibleCurrenciesUsed: number;
  visibleCurrenciesMax: number | null;
}

export interface BillingStatusResponse {
  isPro: boolean;
  planTier: PlanTier;
  expiresAt: string | null;
  limits: BillingLimitsStatus;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const GRANTING_EVENTS = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'NON_RENEWING_PURCHASE',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
  'TEMPORARY_ENTITLEMENT_GRANT',
]);

const REVOKING_EVENTS = new Set([
  'EXPIRATION',
  'REFUND',
  'SUBSCRIPTION_PAUSED',
]);

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Determina si un usuario tiene acceso Pro activo (suscripcion vigente o Plan Viaje no vencido).
   */
  isProActive(
    user: { planTier?: string | null; proExpiresAt?: Date | null },
    now: Date = new Date(),
  ): boolean {
    if (user.planTier !== 'PRO') return false;
    if (!user.proExpiresAt) return true;
    return user.proExpiresAt.getTime() > now.getTime();
  }

  async isUserPro(userId: string, now: Date = new Date()): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { planTier: true, proExpiresAt: true, isDeleted: true },
    });
    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }
    return this.isProActive(user, now);
  }

  async getStatus(
    userId: string,
    now: Date = new Date(),
  ): Promise<BillingStatusResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        isDeleted: true,
        planTier: true,
        proExpiresAt: true,
        visibleCurrencies: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const isPro = this.isProActive(user, now);
    const { month: currentMonth, year: currentYear } = getTzYearMonthDay(now);
    const monthKey = getMonthKey(now);

    const [groupsUsed, categoriesUsed, budgetsUsed, scanUsage, voiceUsage] =
      await Promise.all([
        this.prisma.group.count({
          where: {
            isSettled: false,
            members: { some: { userId, status: 'ACTIVE' } },
          },
        }),
        this.prisma.category.count({
          where: { userId, isDeleted: false },
        }),
        this.prisma.budget.count({
          where: { userId, month: currentMonth, year: currentYear },
        }),
        this.prisma.receiptScanUsage.findUnique({
          where: { userId_monthKey: { userId, monthKey } },
          select: { count: true },
        }),
        this.prisma.voiceParseUsage?.findUnique
          ? this.prisma.voiceParseUsage.findUnique({
              where: { userId_monthKey: { userId, monthKey } },
              select: { count: true },
            })
          : Promise.resolve(null),
      ]);

    const visibleCurrenciesUsed =
      Array.isArray(user.visibleCurrencies) && user.visibleCurrencies.length > 0
        ? user.visibleCurrencies.length
        : FREE_LIMITS.maxVisibleCurrencies;

    return {
      isPro,
      planTier: isPro ? 'PRO' : 'FREE',
      expiresAt:
        isPro && user.proExpiresAt ? user.proExpiresAt.toISOString() : null,
      limits: {
        groupsUsed,
        groupsMax: isPro ? null : FREE_LIMITS.maxActiveGroups,
        categoriesUsed,
        categoriesMax: isPro ? null : FREE_LIMITS.maxCustomCategories,
        budgetsUsed,
        budgetsMax: isPro ? null : FREE_LIMITS.maxBudgetsPerMonth,
        scansUsed: scanUsage?.count ?? 0,
        scansMax: isPro ? null : FREE_LIMITS.maxReceiptScansPerMonth,
        voiceUsed: voiceUsage?.count ?? 0,
        voiceMax: isPro ? null : FREE_LIMITS.maxVoiceEntriesPerMonth,
        visibleCurrenciesUsed,
        visibleCurrenciesMax: isPro ? null : FREE_LIMITS.maxVisibleCurrencies,
      },
    };
  }

  // ─── Enforcement de límites del Plan Gratis ─────────────────────────────────

  async assertCanCreateGroup(userId: string): Promise<void> {
    if (await this.isUserPro(userId)) return;

    const activeGroupsCount = await this.prisma.group.count({
      where: {
        isSettled: false,
        members: { some: { userId, status: 'ACTIVE' } },
      },
    });

    if (activeGroupsCount >= FREE_LIMITS.maxActiveGroups) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.GROUPS,
        message: `El plan Gratis permite hasta ${FREE_LIMITS.maxActiveGroups} grupos activos. Pasate a Pro o Plan Viaje para crear grupos ilimitados.`,
      });
    }
  }

  async assertCanCreateCategory(userId: string): Promise<void> {
    if (await this.isUserPro(userId)) return;

    const customCategoriesCount = await this.prisma.category.count({
      where: { userId, isDeleted: false },
    });

    if (customCategoriesCount >= FREE_LIMITS.maxCustomCategories) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.CATEGORIES,
        message: `El plan Gratis permite hasta ${FREE_LIMITS.maxCustomCategories} categorías propias. Pasate a Pro o Plan Viaje para crear categorías ilimitadas.`,
      });
    }
  }

  async assertCanUpsertBudget(
    userId: string,
    categoryId: string,
    month: number,
    year: number,
  ): Promise<void> {
    if (await this.isUserPro(userId)) return;

    // Si ya existe un presupuesto para esa categoría en ese mes, permitir actualizarlo
    const existing = await this.prisma.budget.findUnique({
      where: {
        userId_categoryId_month_year: {
          userId,
          categoryId,
          month,
          year,
        },
      },
      select: { id: true },
    });
    if (existing) return;

    const budgetsInMonthCount = await this.prisma.budget.count({
      where: { userId, month, year },
    });

    if (budgetsInMonthCount >= FREE_LIMITS.maxBudgetsPerMonth) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.BUDGETS,
        message: `El plan Gratis permite hasta ${FREE_LIMITS.maxBudgetsPerMonth} límites de presupuesto por mes. Pasate a Pro o Plan Viaje para crear límites ilimitados.`,
      });
    }
  }

  async assertCanUseTransactionCurrency(
    userId: string,
    currency?: string,
  ): Promise<void> {
    const normalizedCurrency = (currency || 'ARS').toUpperCase();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        planTier: true,
        proExpiresAt: true,
        visibleCurrencies: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (this.isProActive(user)) return;

    const configured =
      Array.isArray(user.visibleCurrencies) && user.visibleCurrencies.length > 0
        ? user.visibleCurrencies
        : ['ARS', 'USD', 'EUR'];
    const allowedForFree = new Set(
      configured
        .slice(0, FREE_LIMITS.maxVisibleCurrencies)
        .map((c) => c.toUpperCase()),
    );

    if (!allowedForFree.has(normalizedCurrency)) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.CURRENCIES,
        message: `La moneda ${normalizedCurrency} no está habilitada en tus ${FREE_LIMITS.maxVisibleCurrencies} monedas visibles del plan Gratis. Cambiá tus monedas visibles o pasate a Pro / Plan Viaje.`,
      });
    }
  }

  async assertCanExportCsvRange(
    userId: string,
    fromKey?: string,
    toKey?: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (await this.isUserPro(userId, now)) return;

    const currentMonthKey = getMonthKey(now);
    const fromMonth = fromKey ? fromKey.slice(0, 7) : null;
    const toMonth = toKey ? toKey.slice(0, 7) : null;

    if (
      !fromMonth ||
      !toMonth ||
      fromMonth !== currentMonthKey ||
      toMonth !== currentMonthKey
    ) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.CSV_RANGE,
        message:
          'En el plan Gratis la exportación CSV está limitada al mes corriente. Pasate a Pro o Plan Viaje para exportar rangos históricos.',
      });
    }
  }

  async assertCanScanReceipt(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (await this.isUserPro(userId, now)) return;

    const monthKey = getMonthKey(now);
    const usage = await this.prisma.receiptScanUsage.findUnique({
      where: { userId_monthKey: { userId, monthKey } },
      select: { count: true },
    });

    if ((usage?.count ?? 0) >= FREE_LIMITS.maxReceiptScansPerMonth) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.RECEIPT_SCANS,
        message: `Alcanzaste el límite de ${FREE_LIMITS.maxReceiptScansPerMonth} escaneos de tickets este mes en el plan Gratis. Pasate a Pro o Plan Viaje para escaneos ilimitados.`,
      });
    }
  }

  async consumeReceiptScan(
    userId: string,
    now: Date = new Date(),
  ): Promise<{ used: number; max: number | null }> {
    const isPro = await this.isUserPro(userId, now);
    const monthKey = getMonthKey(now);

    if (isPro) {
      const updated = await this.prisma.receiptScanUsage.upsert({
        where: { userId_monthKey: { userId, monthKey } },
        create: { userId, monthKey, count: 1 },
        update: { count: { increment: 1 } },
        select: { count: true },
      });
      return { used: updated.count, max: null };
    }

    // Reserva atómica condicional para evitar sobrepasar el tope con requests paralelos
    const limit = FREE_LIMITS.maxReceiptScansPerMonth;
    if (this.prisma.receiptScanUsage.updateMany) {
      const inc = await this.prisma.receiptScanUsage.updateMany({
        where: { userId, monthKey, count: { lt: limit } },
        data: { count: { increment: 1 } },
      });
      if (inc.count > 0) {
        const current = await this.prisma.receiptScanUsage.findUnique({
          where: { userId_monthKey: { userId, monthKey } },
          select: { count: true },
        });
        return { used: current?.count ?? 1, max: limit };
      }

      const existing = await this.prisma.receiptScanUsage.findUnique({
        where: { userId_monthKey: { userId, monthKey } },
        select: { count: true },
      });
      if ((existing?.count ?? 0) >= limit) {
        throw new ForbiddenException({
          code: PLAN_LIMIT_CODES.RECEIPT_SCANS,
          message: `Alcanzaste el límite de ${limit} escaneos de tickets este mes en el plan Gratis. Pasate a Pro o Plan Viaje para escaneos ilimitados.`,
        });
      }

      try {
        const created = await this.prisma.receiptScanUsage.create({
          data: { userId, monthKey, count: 1 },
          select: { count: true },
        });
        return { used: created.count, max: limit };
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'P2002') {
          const retry = await this.prisma.receiptScanUsage.updateMany({
            where: { userId, monthKey, count: { lt: limit } },
            data: { count: { increment: 1 } },
          });
          if (retry.count > 0) {
            const current = await this.prisma.receiptScanUsage.findUnique({
              where: { userId_monthKey: { userId, monthKey } },
              select: { count: true },
            });
            return { used: current?.count ?? 1, max: limit };
          }
          throw new ForbiddenException({
            code: PLAN_LIMIT_CODES.RECEIPT_SCANS,
            message: `Alcanzaste el límite de ${limit} escaneos de tickets este mes en el plan Gratis. Pasate a Pro o Plan Viaje para escaneos ilimitados.`,
          });
        }
        throw err;
      }
    }

    await this.assertCanScanReceipt(userId, now);
    const updated = await this.prisma.receiptScanUsage.upsert({
      where: { userId_monthKey: { userId, monthKey } },
      create: { userId, monthKey, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    return { used: updated.count, max: limit };
  }

  async releaseReceiptScan(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const monthKey = getMonthKey(now);
    if (this.prisma.receiptScanUsage?.updateMany) {
      await this.prisma.receiptScanUsage.updateMany({
        where: { userId, monthKey, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
    }
  }

  async assertCanParseVoice(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (await this.isUserPro(userId, now)) return;

    const monthKey = getMonthKey(now);
    const usage = await this.prisma.voiceParseUsage.findUnique({
      where: { userId_monthKey: { userId, monthKey } },
      select: { count: true },
    });

    if ((usage?.count ?? 0) >= FREE_LIMITS.maxVoiceEntriesPerMonth) {
      throw new ForbiddenException({
        code: PLAN_LIMIT_CODES.VOICE_ENTRIES,
        message: `Alcanzaste el límite de ${FREE_LIMITS.maxVoiceEntriesPerMonth} anotaciones por voz este mes en el plan Gratis. Pasate a Pro o Plan Viaje para uso ilimitado.`,
      });
    }
  }

  async consumeVoiceParse(
    userId: string,
    now: Date = new Date(),
  ): Promise<{ used: number; max: number | null }> {
    const isPro = await this.isUserPro(userId, now);
    const monthKey = getMonthKey(now);

    if (isPro) {
      const updated = await this.prisma.voiceParseUsage.upsert({
        where: { userId_monthKey: { userId, monthKey } },
        create: { userId, monthKey, count: 1 },
        update: { count: { increment: 1 } },
        select: { count: true },
      });
      return { used: updated.count, max: null };
    }

    const limit = FREE_LIMITS.maxVoiceEntriesPerMonth;
    if (this.prisma.voiceParseUsage.updateMany) {
      const inc = await this.prisma.voiceParseUsage.updateMany({
        where: { userId, monthKey, count: { lt: limit } },
        data: { count: { increment: 1 } },
      });
      if (inc.count > 0) {
        const current = await this.prisma.voiceParseUsage.findUnique({
          where: { userId_monthKey: { userId, monthKey } },
          select: { count: true },
        });
        return { used: current?.count ?? 1, max: limit };
      }

      const existing = await this.prisma.voiceParseUsage.findUnique({
        where: { userId_monthKey: { userId, monthKey } },
        select: { count: true },
      });
      if ((existing?.count ?? 0) >= limit) {
        throw new ForbiddenException({
          code: PLAN_LIMIT_CODES.VOICE_ENTRIES,
          message: `Alcanzaste el límite de ${limit} anotaciones por voz este mes en el plan Gratis. Pasate a Pro o Plan Viaje para uso ilimitado.`,
        });
      }

      try {
        const created = await this.prisma.voiceParseUsage.create({
          data: { userId, monthKey, count: 1 },
          select: { count: true },
        });
        return { used: created.count, max: limit };
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'P2002') {
          const retry = await this.prisma.voiceParseUsage.updateMany({
            where: { userId, monthKey, count: { lt: limit } },
            data: { count: { increment: 1 } },
          });
          if (retry.count > 0) {
            const current = await this.prisma.voiceParseUsage.findUnique({
              where: { userId_monthKey: { userId, monthKey } },
              select: { count: true },
            });
            return { used: current?.count ?? 1, max: limit };
          }
          throw new ForbiddenException({
            code: PLAN_LIMIT_CODES.VOICE_ENTRIES,
            message: `Alcanzaste el límite de ${limit} anotaciones por voz este mes en el plan Gratis. Pasate a Pro o Plan Viaje para uso ilimitado.`,
          });
        }
        throw err;
      }
    }

    await this.assertCanParseVoice(userId, now);
    const updated = await this.prisma.voiceParseUsage.upsert({
      where: { userId_monthKey: { userId, monthKey } },
      create: { userId, monthKey, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    return { used: updated.count, max: limit };
  }

  async releaseVoiceParse(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const monthKey = getMonthKey(now);
    if (this.prisma.voiceParseUsage?.updateMany) {
      await this.prisma.voiceParseUsage.updateMany({
        where: { userId, monthKey, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
    }
  }

  async assertCanImportStatements(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (await this.isUserPro(userId, now)) return;

    throw new ForbiddenException({
      code: PLAN_LIMIT_CODES.PDF_IMPORT,
      message:
        'El importador de resúmenes bancarios PDF y CSV está disponible en Plan Pro y Plan Viaje.',
    });
  }

  async assertCanUseProShortcuts(
    userId: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (await this.isUserPro(userId, now)) return;

    throw new ForbiddenException({
      code: PLAN_LIMIT_CODES.SHORTCUTS_PRO,
      message:
        'Las automatizaciones de Apple Pay y mails bancarios están disponibles en Plan Pro y Plan Viaje. El atajo manual es siempre gratis.',
    });
  }

  // ─── Webhook de RevenueCat ──────────────────────────────────────────────────

  private verifyWebhookAuthorization(authorizationHeader?: string): boolean {
    const expectedSecret = process.env.REVENUECAT_WEBHOOK_SECRET?.trim();
    if (!expectedSecret || !authorizationHeader) {
      return false;
    }

    const provided = authorizationHeader.startsWith('Bearer ')
      ? authorizationHeader.slice('Bearer '.length).trim()
      : authorizationHeader.trim();

    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return timingSafeEqual(expectedBuf, providedBuf);
  }

  async handleRevenueCatWebhook(
    authorizationHeader: string | undefined,
    payload: RevenueCatWebhookPayload,
    now: Date = new Date(),
  ) {
    if (!this.verifyWebhookAuthorization(authorizationHeader)) {
      throw new UnauthorizedException('Autorización de webhook inválida');
    }

    const event = payload?.event;
    if (!event || typeof event.type !== 'string') {
      throw new BadRequestException('Payload de webhook inválido');
    }

    if (event.type === 'TEST') {
      return { received: true, ignored: true, reason: 'TEST_EVENT' };
    }

    const candidateIds = [event.app_user_id, event.original_app_user_id].filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );

    if (candidateIds.length === 0) {
      return { received: true, ignored: true, reason: 'MISSING_APP_USER_ID' };
    }

    // Priorizar coincidencia exacta por id propio antes de revenueCatAppUserId para evitar secuestro de webhooks
    const userSelect = {
      id: true,
      planTier: true,
      proExpiresAt: true,
      revenueCatAppUserId: true,
    } as const;

    const user =
      (await this.prisma.user.findFirst({
        where: { isDeleted: false, id: { in: candidateIds } },
        select: userSelect,
      })) ??
      (await this.prisma.user.findFirst({
        where: { isDeleted: false, revenueCatAppUserId: { in: candidateIds } },
        select: userSelect,
      }));

    if (!user) {
      this.logger.warn(
        `Webhook RevenueCat ignorado: usuario no encontrado (${candidateIds.join(', ')})`,
      );
      return { received: true, ignored: true, reason: 'USER_NOT_FOUND' };
    }

    const rcAppUserId =
      event.app_user_id?.trim() || user.revenueCatAppUserId || user.id;

    if (GRANTING_EVENTS.has(event.type)) {
      let computedExpiresAt: Date | null = null;

      if (typeof event.expiration_at_ms === 'number') {
        computedExpiresAt = new Date(event.expiration_at_ms);
      } else {
        const travelDays = resolveTravelPassDays(event.product_id);
        if (travelDays !== null) {
          const baseMs =
            typeof event.purchased_at_ms === 'number'
              ? event.purchased_at_ms
              : now.getTime();
          computedExpiresAt = new Date(baseMs + travelDays * DAY_MS);
        }
      }

      // Idempotencia: nunca acortar un vencimiento ya vigente mas largo por reintentos o eventos fuera de orden
      let finalExpiresAt = computedExpiresAt;
      if (
        user.proExpiresAt &&
        computedExpiresAt &&
        user.proExpiresAt.getTime() > computedExpiresAt.getTime()
      ) {
        finalExpiresAt = user.proExpiresAt;
      }

      const isStillActive =
        !finalExpiresAt || finalExpiresAt.getTime() > now.getTime();

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          planTier: isStillActive ? 'PRO' : 'FREE',
          proExpiresAt: finalExpiresAt,
          ...(user.revenueCatAppUserId
            ? {}
            : { revenueCatAppUserId: rcAppUserId }),
        },
      });

      return {
        received: true,
        updated: true,
        userId: user.id,
        planTier: isStillActive ? 'PRO' : 'FREE',
        proExpiresAt: finalExpiresAt ? finalExpiresAt.toISOString() : null,
      };
    }

    const isLifetimePro = user.planTier === 'PRO' && user.proExpiresAt === null;

    if (event.type === 'CANCELLATION') {
      if (isLifetimePro) {
        return {
          received: true,
          ignored: true,
          reason: 'LIFETIME_PRO_PROTECTED',
        };
      }

      const eventExpiresAt =
        typeof event.expiration_at_ms === 'number'
          ? new Date(event.expiration_at_ms)
          : null;

      // Ignorar cancelaciones fuera de orden si ya existe una renovación/vigencia posterior
      if (
        user.proExpiresAt &&
        eventExpiresAt &&
        user.proExpiresAt.getTime() > eventExpiresAt.getTime()
      ) {
        return {
          received: true,
          ignored: true,
          reason: 'STALE_CANCELLATION',
        };
      }

      const expiresAt = eventExpiresAt ?? user.proExpiresAt;
      const stillActive =
        expiresAt !== null && expiresAt.getTime() > now.getTime();

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          planTier: stillActive ? 'PRO' : 'FREE',
          proExpiresAt: expiresAt,
        },
      });

      return {
        received: true,
        updated: true,
        userId: user.id,
        planTier: stillActive ? 'PRO' : 'FREE',
        proExpiresAt: expiresAt ? expiresAt.toISOString() : null,
      };
    }

    if (REVOKING_EVENTS.has(event.type)) {
      if (event.type !== 'REFUND' && isLifetimePro) {
        return {
          received: true,
          ignored: true,
          reason: 'LIFETIME_PRO_PROTECTED',
        };
      }

      const eventExpMs =
        typeof event.expiration_at_ms === 'number'
          ? event.expiration_at_ms
          : now.getTime();

      // Si no es REFUND y el usuario ya renovo o tiene un pase mas largo vigente, ignorar vencimiento viejo
      if (
        event.type !== 'REFUND' &&
        user.proExpiresAt &&
        user.proExpiresAt.getTime() > now.getTime() &&
        user.proExpiresAt.getTime() > eventExpMs
      ) {
        return {
          received: true,
          ignored: true,
          reason: 'STALE_EXPIRATION',
        };
      }

      const finalExpiresAt =
        event.type === 'REFUND' ? now : new Date(eventExpMs);

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          planTier: 'FREE',
          proExpiresAt: finalExpiresAt,
        },
      });

      return {
        received: true,
        updated: true,
        userId: user.id,
        planTier: 'FREE',
        proExpiresAt: finalExpiresAt.toISOString(),
      };
    }

    return { received: true, ignored: true, reason: 'UNHANDLED_EVENT_TYPE' };
  }

  // ─── Sincronización autenticada ─────────────────────────────────────────────

  async syncSubscription(
    userId: string,
    dto?: SyncBillingDto,
  ): Promise<BillingStatusResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        isDeleted: true,
        planTier: true,
        proExpiresAt: true,
        revenueCatAppUserId: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    // Por seguridad (AUD3-01), nunca aceptar ni vincular un revenueCatAppUserId arbitrario enviado por el cliente.
    // Mobile autentica RevenueCat con appUserID = user.id (y RevenueCat consolida alias anónimos bajo ese ID).
    const rcUserId = user.revenueCatAppUserId || user.id;

    if (
      dto?.revenueCatAppUserId &&
      dto.revenueCatAppUserId !== user.id &&
      dto.revenueCatAppUserId !== user.revenueCatAppUserId
    ) {
      this.logger.warn(
        `Ignorando revenueCatAppUserId externo en /billing/sync para usuario ${userId}`,
      );
    }

    const rcApiKey = process.env.REVENUECAT_API_KEY?.trim();
    if (rcApiKey) {
      try {
        const res = await fetch(
          `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(rcUserId)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${rcApiKey}`,
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.timeout(10_000),
          },
        );

        if (res.ok) {
          const data = (await res.json()) as {
            subscriber?: {
              entitlements?: Record<
                string,
                { expires_date?: string | null; product_identifier?: string }
              >;
              non_subscriptions?: Record<
                string,
                Array<{ purchase_date?: string }>
              >;
            };
          };

          const now = new Date();
          let activeExpiresAt: Date | null = null;
          let hasLifetime = false;

          const entitlements = data.subscriber?.entitlements ?? {};
          for (const ent of Object.values(entitlements)) {
            if (!ent) continue;
            if (!ent.expires_date) {
              hasLifetime = true;
              break;
            }
            const parsed = new Date(ent.expires_date);
            if (!isNaN(parsed.getTime()) && parsed.getTime() > now.getTime()) {
              if (!activeExpiresAt || parsed > activeExpiresAt) {
                activeExpiresAt = parsed;
              }
            }
          }

          // Revisar pases temporales no renovables (Plan Viaje 7/15/30 dias)
          const nonSubs = data.subscriber?.non_subscriptions ?? {};
          for (const [productId, purchases] of Object.entries(nonSubs)) {
            const days = resolveTravelPassDays(productId);
            if (!days || !Array.isArray(purchases)) continue;
            for (const p of purchases) {
              if (!p?.purchase_date) continue;
              const purchasedAt = new Date(p.purchase_date);
              if (isNaN(purchasedAt.getTime())) continue;
              const passExp = new Date(purchasedAt.getTime() + days * DAY_MS);
              if (passExp.getTime() > now.getTime()) {
                if (!activeExpiresAt || passExp > activeExpiresAt) {
                  activeExpiresAt = passExp;
                }
              }
            }
          }

          if (hasLifetime) {
            await this.prisma.user.update({
              where: { id: userId },
              data: { planTier: 'PRO', proExpiresAt: null },
            });
          } else if (activeExpiresAt) {
            await this.prisma.user.update({
              where: { id: userId },
              data: { planTier: 'PRO', proExpiresAt: activeExpiresAt },
            });
          } else {
            await this.prisma.user.update({
              where: { id: userId },
              data: { planTier: 'FREE', proExpiresAt: null },
            });
          }
        } else {
          this.logger.warn(
            `RevenueCat sync devolvió estado ${res.status} para ${rcUserId}`,
          );
        }
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`No se pudo consultar RevenueCat REST API: ${msg}`);
      }
    }

    return this.getStatus(userId);
  }
}
