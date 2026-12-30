import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillingService } from 'src/billing/billing.service';
import { normalizeAndValidateExpenseItems } from 'src/common/dto/expense-item.dto';
import {
  formatDateKeyInTz,
  getDayEndExclusiveInTz,
  getDayStartInTz,
  getMonthRangeInTz,
  getTzYearMonthDay,
  getYearRangeInTz,
} from 'src/common/utils/date-tz.util';
import { BudgetsService } from './budgets.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionQueryDto } from './dto/transaction-query.dto';
import { ExportCsvQueryDto } from './dto/export-csv-query.dto';

const SHORT_MONTH_LABELS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

@Injectable()
export class TransactionsService {
  constructor(
    private prisma: PrismaService,
    private budgetsService: BudgetsService,
    private billingService: BillingService,
  ) {}

  // ─── Listar ──────────────────────────────────────────────────────────────

  findAll(userId: string, query: TransactionQueryDto) {
    const where: Prisma.TransactionWhereInput = { userId };

    // Filtro por mes/año: construir rango de fechas en zona horaria consistente (UTC-3)
    if (query.month && query.year) {
      const { start, end } = getMonthRangeInTz(query.year, query.month);
      where.date = { gte: start, lt: end };
    } else if (query.year) {
      const { start, end } = getYearRangeInTz(query.year);
      where.date = { gte: start, lt: end };
    }

    if (query.type) where.type = query.type;
    if (query.categoryId) where.categoryId = query.categoryId;

    const searchTerm = query.search?.trim();
    if (searchTerm) {
      const orConditions: Prisma.TransactionWhereInput[] = [
        { description: { contains: searchTerm, mode: 'insensitive' } },
        { notes: { contains: searchTerm, mode: 'insensitive' } },
        { category: { name: { contains: searchTerm, mode: 'insensitive' } } },
        { currency: { contains: searchTerm, mode: 'insensitive' } },
        {
          expenseSplit: {
            groupExpense: {
              group: { name: { contains: searchTerm, mode: 'insensitive' } },
            },
          },
        },
      ];

      // Soporte para buscar por monto (ej: "15000", "15.000", "$15.000,50")
      const cleanedNumeric = searchTerm.replace(/[$\s]/g, '');
      const normalizedNumber = cleanedNumeric.includes(',')
        ? cleanedNumeric.replace(/\./g, '').replace(',', '.')
        : /^\d{1,3}(\.\d{3})+$/.test(cleanedNumeric)
          ? cleanedNumeric.replace(/\./g, '')
          : cleanedNumeric;
      const numericValue = Number(normalizedNumber);
      if (
        normalizedNumber.length > 0 &&
        Number.isFinite(numericValue) &&
        numericValue > 0
      ) {
        orConditions.push({ amount: numericValue });
        orConditions.push({ originalAmount: numericValue });
      }

      where.OR = orConditions;
    }

    return this.prisma.transaction.findMany({
      where,
      include: {
        category: { select: { id: true, name: true, icon: true, type: true } },
        items: { orderBy: { position: 'asc' } },
        expenseSplit: {
          select: {
            id: true,
            paidCurrency: true,
            groupExpense: {
              select: {
                id: true,
                group: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { date: 'desc' },
    });
  }

  // ─── Resumen / Balance ───────────────────────────────────────────────────

  async getSummary(userId: string, month: number, year: number) {
    const { start, end } = getMonthRangeInTz(year, month);

    const transactions = await this.prisma.transaction.findMany({
      where: { userId, date: { gte: start, lt: end } },
      include: { category: { select: { id: true, name: true, icon: true } } },
    });

    let totalIncome = 0;
    let totalExpense = 0;
    let expenseCount = 0;
    const byCategory: Record<
      string,
      { name: string; icon: string | null; total: number; type: string }
    > = {};

    for (const tx of transactions) {
      const amount = Number(tx.amount);
      if (tx.type === 'INCOME') {
        totalIncome += amount;
      } else {
        totalExpense += amount;
        expenseCount += 1;
      }

      const key = tx.categoryId || 'unknown';
      if (!byCategory[key]) {
        byCategory[key] = {
          name: tx.category?.name ?? 'Sin categoría',
          icon: tx.category?.icon ?? null,
          total: 0,
          type: tx.type,
        };
      }
      byCategory[key].total += amount;
    }

    return {
      month,
      year,
      totalIncome: +totalIncome.toFixed(2),
      totalExpense: +totalExpense.toFixed(2),
      balance: +(totalIncome - totalExpense).toFixed(2),
      expenseCount,
      byCategory: Object.values(byCategory).sort((a, b) => b.total - a.total),
    };
  }

  // ─── Analítica avanzada (evolución anual, comparativa mensual y tabla por categoría) ──

  async getAnalytics(userId: string, year: number, month?: number) {
    const nowTz = getTzYearMonthDay(new Date());
    const safeYear =
      Number.isInteger(year) && year >= 2000 && year <= 2100
        ? year
        : nowTz.year;
    const safeMonth =
      typeof month === 'number' && month >= 1 && month <= 12
        ? month
        : safeYear === nowTz.year
          ? nowTz.month
          : 12;

    const { start: yearStart, end: yearEnd } = getYearRangeInTz(safeYear);

    // Para comparar enero contra diciembre del año anterior, incluimos diciembre de year - 1 si safeMonth === 1
    const queryStart =
      safeMonth === 1 ? getMonthRangeInTz(safeYear - 1, 12).start : yearStart;

    const transactions = await this.prisma.transaction.findMany({
      where: {
        userId,
        date: { gte: queryStart, lt: yearEnd },
      },
      include: {
        category: { select: { id: true, name: true, icon: true } },
      },
      orderBy: { date: 'asc' },
    });

    const monthlyEvolution = SHORT_MONTH_LABELS.map((label, idx) => ({
      month: idx + 1,
      label,
      income: 0,
      expense: 0,
      balance: 0,
      transactionCount: 0,
    }));

    const prevMonth = safeMonth === 1 ? 12 : safeMonth - 1;
    const prevMonthYear = safeMonth === 1 ? safeYear - 1 : safeYear;

    let prevMonthIncome = 0;
    let prevMonthExpense = 0;

    type CategoryAgg = {
      categoryId: string;
      name: string;
      icon: string | null;
      total: number;
      count: number;
      previousMonthTotal: number;
    };

    const annualExpenseCategories = new Map<string, CategoryAgg>();
    const monthlyExpenseCategories = new Map<string, CategoryAgg>();
    const prevMonthExpenseByCategory = new Map<string, number>();

    for (const tx of transactions) {
      const { year: txYear, month: txMonth } = getTzYearMonthDay(
        new Date(tx.date),
      );
      const amount = Number(tx.amount);
      const catId = tx.categoryId || 'unknown';
      const catName = tx.category?.name ?? 'Sin categoría';
      const catIcon = tx.category?.icon ?? null;

      if (txYear === prevMonthYear && txMonth === prevMonth) {
        if (tx.type === 'INCOME') {
          prevMonthIncome += amount;
        } else {
          prevMonthExpense += amount;
          prevMonthExpenseByCategory.set(
            catId,
            (prevMonthExpenseByCategory.get(catId) ?? 0) + amount,
          );
        }
      }

      if (txYear !== safeYear) continue;

      const bucket = monthlyEvolution[txMonth - 1];
      bucket.transactionCount += 1;
      if (tx.type === 'INCOME') {
        bucket.income += amount;
      } else {
        bucket.expense += amount;

        const annEntry = annualExpenseCategories.get(catId) ?? {
          categoryId: catId,
          name: catName,
          icon: catIcon,
          total: 0,
          count: 0,
          previousMonthTotal: 0,
        };
        annEntry.total += amount;
        annEntry.count += 1;
        annualExpenseCategories.set(catId, annEntry);

        if (txMonth === safeMonth) {
          const monthEntry = monthlyExpenseCategories.get(catId) ?? {
            categoryId: catId,
            name: catName,
            icon: catIcon,
            total: 0,
            count: 0,
            previousMonthTotal: 0,
          };
          monthEntry.total += amount;
          monthEntry.count += 1;
          monthlyExpenseCategories.set(catId, monthEntry);
        }
      }
    }

    let annualIncome = 0;
    let annualExpense = 0;
    let activeMonths = 0;

    for (const bucket of monthlyEvolution) {
      bucket.income = +bucket.income.toFixed(2);
      bucket.expense = +bucket.expense.toFixed(2);
      bucket.balance = +(bucket.income - bucket.expense).toFixed(2);
      annualIncome += bucket.income;
      annualExpense += bucket.expense;
      if (bucket.transactionCount > 0) activeMonths += 1;
    }

    const currentBucket = monthlyEvolution[safeMonth - 1];
    const calcDeltaPct = (current: number, previous: number): number | null => {
      if (previous <= 0) return current > 0 ? 100 : 0;
      return +(((current - previous) / previous) * 100).toFixed(1);
    };

    const currentExpense = currentBucket.expense;
    const currentIncome = currentBucket.income;
    const prevExpenseRounded = +prevMonthExpense.toFixed(2);
    const prevIncomeRounded = +prevMonthIncome.toFixed(2);

    const buildCategoryRows = (
      map: Map<string, CategoryAgg>,
      grandTotal: number,
      includePrevMonth: boolean,
    ) =>
      Array.from(map.values())
        .sort((a, b) => b.total - a.total)
        .map((entry) => {
          const total = +entry.total.toFixed(2);
          const prevTotal = includePrevMonth
            ? +(prevMonthExpenseByCategory.get(entry.categoryId) ?? 0).toFixed(
                2,
              )
            : null;
          return {
            categoryId: entry.categoryId,
            name: entry.name,
            icon: entry.icon,
            total,
            count: entry.count,
            avgPerTx: +(total / Math.max(1, entry.count)).toFixed(2),
            sharePct:
              grandTotal > 0 ? +((total / grandTotal) * 100).toFixed(1) : 0,
            previousMonthTotal: prevTotal,
            deltaPct:
              prevTotal !== null ? calcDeltaPct(total, prevTotal) : null,
          };
        });

    const divisor = Math.max(1, activeMonths);
    const annualBalance = +(annualIncome - annualExpense).toFixed(2);

    return {
      year: safeYear,
      month: safeMonth,
      monthlyEvolution,
      monthComparison: {
        currentMonth: safeMonth,
        currentYear: safeYear,
        previousMonth: prevMonth,
        previousYear: prevMonthYear,
        currentExpense,
        previousExpense: prevExpenseRounded,
        expenseDeltaPct: calcDeltaPct(currentExpense, prevExpenseRounded),
        currentIncome,
        previousIncome: prevIncomeRounded,
        incomeDeltaPct: calcDeltaPct(currentIncome, prevIncomeRounded),
        currentBalance: currentBucket.balance,
        previousBalance: +(prevIncomeRounded - prevExpenseRounded).toFixed(2),
      },
      annualTotals: {
        income: +annualIncome.toFixed(2),
        expense: +annualExpense.toFixed(2),
        balance: annualBalance,
        avgMonthlyExpense: +(annualExpense / divisor).toFixed(2),
        avgMonthlyIncome: +(annualIncome / divisor).toFixed(2),
        savingsRatePct:
          annualIncome > 0
            ? +((annualBalance / annualIncome) * 100).toFixed(1)
            : 0,
      },
      monthlyCategories: buildCategoryRows(
        monthlyExpenseCategories,
        currentExpense,
        true,
      ),
      annualCategories: buildCategoryRows(
        annualExpenseCategories,
        annualExpense,
        false,
      ),
    };
  }

  // ─── Crear ───────────────────────────────────────────────────────────────

  async create(userId: string, dto: CreateTransactionDto) {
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

    if (category.type !== dto.type) {
      throw new BadRequestException(
        `El tipo de transacción (${dto.type}) no coincide con el tipo de la categoría (${category.type})`,
      );
    }

    await this.billingService.assertCanUseTransactionCurrency(
      userId,
      dto.currency,
    );

    const isForeign = Boolean(dto.currency && dto.currency !== 'ARS');
    const expectedItemsTotal =
      isForeign && dto.originalAmount
        ? parseFloat(dto.originalAmount)
        : parseFloat(dto.amount);
    const normalizedItems = normalizeAndValidateExpenseItems(
      dto.items,
      expectedItemsTotal,
    );

    const txDate = dto.date ? new Date(dto.date) : new Date();
    const created = await this.prisma.transaction.create({
      data: {
        userId,
        amount: dto.amount,
        currency: dto.currency || 'ARS',
        originalAmount: isForeign ? (dto.originalAmount ?? null) : null,
        exchangeRate: isForeign ? (dto.exchangeRate ?? null) : null,
        rateType: isForeign ? (dto.rateType ?? null) : null,
        type: dto.type,
        categoryId: dto.categoryId,
        description: dto.description,
        notes: dto.notes,
        date: txDate,
        ...(normalizedItems.length > 0
          ? { items: { create: normalizedItems } }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true, icon: true, type: true } },
        items: { orderBy: { position: 'asc' } },
      },
    });

    if (created.type === 'EXPENSE') {
      await this.budgetsService.checkAndNotifyBudgetAlert(
        userId,
        created.categoryId,
        created.date ?? txDate,
      );
    }

    return created;
  }

  // ─── Actualizar ──────────────────────────────────────────────────────────

  async update(userId: string, id: string, dto: UpdateTransactionDto) {
    const existing = await this.assertOwnership(userId, id);

    if (dto.currency && dto.currency !== existing.currency) {
      await this.billingService.assertCanUseTransactionCurrency(
        userId,
        dto.currency,
      );
    }

    if (dto.categoryId || dto.type) {
      const categoryId = dto.categoryId ?? existing.categoryId;
      const type = dto.type ?? existing.type;

      const category = await this.prisma.category.findFirst({
        where: {
          id: categoryId,
          isDeleted: false,
          OR: [{ userId: null }, { userId }],
        },
      });

      if (!category) {
        throw new NotFoundException('Categoría no encontrada o no disponible');
      }

      if (category.type !== type) {
        throw new BadRequestException(
          `El tipo de transacción (${type}) no coincide con el tipo de la categoría (${category.type})`,
        );
      }
    }

    let normalizedItems: ReturnType<
      typeof normalizeAndValidateExpenseItems
    > | null = null;
    if (dto.items !== undefined) {
      const effectiveCurrency = dto.currency ?? existing.currency ?? 'ARS';
      const effectiveOriginal =
        dto.originalAmount !== undefined
          ? dto.originalAmount
          : existing.originalAmount;
      const effectiveAmount = dto.amount ?? existing.amount;
      const expectedItemsTotal =
        effectiveCurrency !== 'ARS' && effectiveOriginal
          ? parseFloat(String(effectiveOriginal))
          : parseFloat(String(effectiveAmount));
      normalizedItems = normalizeAndValidateExpenseItems(
        dto.items,
        expectedItemsTotal,
      );
    }

    if (
      dto.type &&
      dto.type !== 'EXPENSE' &&
      this.prisma.expenseSplit?.findFirst
    ) {
      const linkedSplit = await this.prisma.expenseSplit.findFirst({
        where: { transactionId: id },
        select: { id: true },
      });
      if (linkedSplit) {
        throw new BadRequestException(
          'No se puede cambiar a ingreso una transacción vinculada a un gasto grupal',
        );
      }
    }

    const resultingCurrency = dto.currency ?? existing.currency ?? 'ARS';
    const isNowArs = resultingCurrency === 'ARS';

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: {
        ...(dto.amount && { amount: dto.amount }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(isNowArs
          ? {
              originalAmount: null,
              exchangeRate: null,
              rateType: null,
            }
          : {
              ...(dto.originalAmount !== undefined && {
                originalAmount: dto.originalAmount,
              }),
              ...(dto.exchangeRate !== undefined && {
                exchangeRate: dto.exchangeRate,
              }),
              ...(dto.rateType !== undefined && { rateType: dto.rateType }),
            }),
        ...(dto.type && { type: dto.type }),
        ...(dto.categoryId && { categoryId: dto.categoryId }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.date && { date: new Date(dto.date) }),
        ...(normalizedItems !== null
          ? {
              items: {
                deleteMany: {},
                ...(normalizedItems.length > 0
                  ? { create: normalizedItems }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true, icon: true, type: true } },
        items: { orderBy: { position: 'asc' } },
      },
    });

    if (updated.type === 'EXPENSE') {
      await this.budgetsService.checkAndNotifyBudgetAlert(
        userId,
        updated.categoryId,
        updated.date ?? existing.date,
      );
    }

    return updated;
  }

  // ─── Eliminar ────────────────────────────────────────────────────────────

  async remove(userId: string, id: string) {
    await this.assertOwnership(userId, id);

    await this.prisma.$transaction(async (tx) => {
      // Si la transacción estaba vinculada a un pago de gasto grupal (ExpenseSplit),
      // revertimos isPaid a false cuando corresponda a un deudor para mantener sincronizado el balance grupal.
      const linkedSplits = await tx.expenseSplit.findMany({
        where: { transactionId: id },
        include: {
          groupExpense: {
            select: {
              paidById: true,
              group: { select: { strictPayments: true } },
            },
          },
        },
      });

      for (const split of linkedSplits) {
        const isPayerOwnSplit = split.userId === split.groupExpense.paidById;
        if (!isPayerOwnSplit && split.groupExpense.group?.strictPayments) {
          throw new ForbiddenException(
            'En este grupo está activado el modo estricto: solo quien pagó el gasto puede desmarcar este pago.',
          );
        }
        await tx.expenseSplit.update({
          where: { id: split.id },
          data: {
            transactionId: null,
            ...(isPayerOwnSplit ? {} : { isPaid: false, paidCurrency: null }),
          },
        });
      }

      await tx.transaction.delete({ where: { id } });
    });

    return { message: 'Transacción eliminada' };
  }

  // ─── Exportar CSV ────────────────────────────────────────────────────────

  async exportCsv(userId: string, query?: ExportCsvQueryDto) {
    const where: Prisma.TransactionWhereInput = { userId };

    if (query?.type) {
      where.type = query.type;
    }

    const fromKey = query?.from ? query.from.slice(0, 10) : undefined;
    const toKey = query?.to ? query.to.slice(0, 10) : undefined;

    await this.billingService.assertCanExportCsvRange(userId, fromKey, toKey);

    if (fromKey || toKey) {
      const start = fromKey ? getDayStartInTz(fromKey) : undefined;
      const endExclusive = toKey ? getDayEndExclusiveInTz(toKey) : undefined;

      if (start && endExclusive && start >= endExclusive) {
        throw new BadRequestException(
          'La fecha "Desde" no puede ser posterior a "Hasta"',
        );
      }

      where.date = {
        ...(start ? { gte: start } : {}),
        ...(endExclusive ? { lt: endExclusive } : {}),
      };
    }

    const transactions = await this.prisma.transaction.findMany({
      where,
      include: { category: true },
      orderBy: { date: 'desc' },
    });

    const sanitizeField = (val: string): string => {
      if (!val) return '""';
      let clean = val;
      // Prevenir CSV Formula Injection (CWE-1236) anteponiendo apóstrofe
      if (/^[=+\-@\t\r]/.test(clean)) {
        clean = `'${clean}`;
      }
      return `"${clean.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Fecha',
      'Tipo',
      'Categoría',
      'Descripción',
      'Monto (ARS)',
      'Moneda',
      'Monto original',
      'Cotización',
      'Tipo de cotización',
    ];
    const rows = transactions.map((t) => {
      const dateStr = formatDateKeyInTz(new Date(t.date));
      const typeStr = t.type === 'INCOME' ? 'Ingreso' : 'Gasto';
      const catStr = sanitizeField(t.category?.name || 'Sin categoría');
      const descStr = sanitizeField(t.description || '');
      const amountStr = Number(t.amount).toFixed(2);
      const currencyStr = t.currency || 'ARS';
      const origStr =
        t.originalAmount != null ? Number(t.originalAmount).toFixed(2) : '';
      const rateStr =
        t.exchangeRate != null ? Number(t.exchangeRate).toFixed(2) : '';
      const rateTypeStr = sanitizeField(t.rateType || '');
      return [
        dateStr,
        typeStr,
        catStr,
        descStr,
        amountStr,
        currencyStr,
        origStr,
        rateStr,
        rateTypeStr,
      ].join(',');
    });

    const csv = `\uFEFF${[headers.join(','), ...rows].join('\n')}`;

    return {
      csv,
      count: transactions.length,
      from: fromKey ?? null,
      to: toKey ?? null,
    };
  }

  // ─── Helper privado ──────────────────────────────────────────────────────

  private async assertOwnership(userId: string, id: string) {
    const tx = await this.prisma.transaction.findUnique({ where: { id } });
    if (!tx) throw new NotFoundException('Transacción no encontrada');
    if (tx.userId !== userId)
      throw new ForbiddenException('No tenés permiso sobre esta transacción');
    return tx;
  }
}
