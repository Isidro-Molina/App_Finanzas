import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { NotificationsService } from 'src/notifications/notifications.service';
import { BillingService } from 'src/billing/billing.service';
import {
  getMonthRangeInTz,
  getTzYearMonthDay,
} from 'src/common/utils/date-tz.util';
import { CreateBudgetDto } from './dto/create-budget.dto';

@Injectable()
export class BudgetsService {
  private readonly logger = new Logger(BudgetsService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private billingService: BillingService,
  ) {}

  /**
   * Lista los presupuestos del usuario para un mes/año dado.
   * Incluye cuánto se gastó vs el límite presupuestado.
   */
  async findAll(userId: string, month: number, year: number) {
    const budgets = await this.prisma.budget.findMany({
      where: { userId, month, year },
      include: {
        category: { select: { id: true, name: true, icon: true, type: true } },
      },
    });

    if (budgets.length === 0) {
      return [];
    }

    // Para todos los presupuestos, calcular el gasto real del mes en una sola consulta (UTC-3)
    const { start, end } = getMonthRangeInTz(year, month);
    const categoryIds = budgets.map((b) => b.categoryId);

    const expenseAggregations = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        userId,
        categoryId: { in: categoryIds },
        type: 'EXPENSE',
        date: { gte: start, lt: end },
      },
      _sum: { amount: true },
    });

    const spentMap = new Map<string, number>();
    for (const agg of expenseAggregations) {
      spentMap.set(agg.categoryId, Number(agg._sum.amount ?? 0));
    }

    return budgets.map((budget) => {
      const spentAmount = spentMap.get(budget.categoryId) ?? 0;
      const budgetAmount = Number(budget.amount);

      return {
        ...budget,
        amount: budgetAmount,
        spent: +spentAmount.toFixed(2),
        remaining: +(budgetAmount - spentAmount).toFixed(2),
        pctUsed:
          budgetAmount > 0
            ? +((spentAmount / budgetAmount) * 100).toFixed(1)
            : 0,
      };
    });
  }

  /** Crea o actualiza un presupuesto (upsert por la constraint única) */
  async upsert(userId: string, dto: CreateBudgetDto) {
    const category = await this.prisma.category.findFirst({
      where: {
        id: dto.categoryId,
        isDeleted: false,
        OR: [{ userId: null }, { userId }],
      },
    });

    if (!category) {
      throw new NotFoundException('Categoría no encontrada o no disponible');
    }

    if (category.type !== 'EXPENSE') {
      throw new BadRequestException(
        'Los presupuestos solo pueden asignarse a categorías de tipo EXPENSE',
      );
    }

    await this.billingService.assertCanUpsertBudget(
      userId,
      dto.categoryId,
      dto.month,
      dto.year,
    );

    return this.prisma.budget.upsert({
      where: {
        userId_categoryId_month_year: {
          userId,
          categoryId: dto.categoryId,
          month: dto.month,
          year: dto.year,
        },
      },
      update: { amount: dto.amount },
      create: {
        userId,
        categoryId: dto.categoryId,
        month: dto.month,
        year: dto.year,
        amount: dto.amount,
      },
      include: { category: { select: { id: true, name: true, icon: true } } },
    });
  }

  async remove(userId: string, id: string) {
    const budget = await this.prisma.budget.findUnique({ where: { id } });
    if (!budget) throw new NotFoundException('Presupuesto no encontrado');
    if (budget.userId !== userId)
      throw new ForbiddenException('No tenés permiso');

    await this.prisma.budget.delete({ where: { id } });
    return { message: 'Presupuesto eliminado' };
  }

  /**
   * Evalúa si el gasto acumulado del usuario en una categoría alcanzó el 80% o el 100%
   * de su límite mensual y crea una notificación BUDGET_ALERT (sin duplicar por umbral).
   */
  async checkAndNotifyBudgetAlert(
    userId: string,
    categoryId: string,
    txDate: Date,
  ): Promise<void> {
    try {
      const { month, year } = getTzYearMonthDay(txDate);

      const budget = await this.prisma.budget.findUnique({
        where: {
          userId_categoryId_month_year: {
            userId,
            categoryId,
            month,
            year,
          },
        },
        include: {
          category: { select: { name: true } },
        },
      });

      if (!budget) return;
      const budgetAmount = Number(budget.amount);
      if (budgetAmount <= 0) return;

      const { start, end } = getMonthRangeInTz(year, month);

      const agg = await this.prisma.transaction.aggregate({
        where: {
          userId,
          categoryId,
          type: 'EXPENSE',
          date: { gte: start, lt: end },
        },
        _sum: { amount: true },
      });

      const spent = Number(agg._sum.amount ?? 0);
      const pct = (spent / budgetAmount) * 100;

      const level: '100' | '80' | null =
        pct >= 100 ? '100' : pct >= 80 ? '80' : null;
      if (!level) return;

      const alertKey = `${budget.id}:${level}`;
      const existing = await this.prisma.notification.findFirst({
        where: {
          userId,
          type: 'BUDGET_ALERT',
          relatedId: alertKey,
        },
        select: { id: true },
      });
      if (existing) return;

      const categoryName = budget.category?.name ?? 'esta categoría';
      const fmt = (n: number) =>
        n.toLocaleString('es-AR', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2,
        });

      const title =
        level === '100'
          ? `Límite superado en ${categoryName}`
          : `Cerca del límite en ${categoryName}`;
      const message =
        level === '100'
          ? `Alcanzaste el ${Math.round(pct)}% ($${fmt(spent)} de $${fmt(budgetAmount)}) de tu límite mensual en ${categoryName}.`
          : `Ya consumiste el ${Math.round(pct)}% ($${fmt(spent)} de $${fmt(budgetAmount)}) de tu límite mensual en ${categoryName}.`;

      await this.notificationsService.create({
        userId,
        title,
        message,
        type: 'BUDGET_ALERT',
        relatedId: alertKey,
      });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`No se pudo evaluar alerta de límite: ${errMsg}`);
    }
  }
}
