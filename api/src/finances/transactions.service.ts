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
import { BudgetsService } from './budgets.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionQueryDto } from './dto/transaction-query.dto';
import { ExportCsvQueryDto } from './dto/export-csv-query.dto';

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

    // Filtro por mes/año: construir rango de fechas
    if (query.month && query.year) {
      const start = new Date(query.year, query.month - 1, 1);
      const end = new Date(query.year, query.month, 1); // Primer día del mes siguiente
      where.date = { gte: start, lt: end };
    } else if (query.year) {
      const start = new Date(query.year, 0, 1);
      const end = new Date(query.year + 1, 0, 1);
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
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);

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

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: {
        ...(dto.amount && { amount: dto.amount }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.originalAmount !== undefined && {
          originalAmount: dto.originalAmount,
        }),
        ...(dto.exchangeRate !== undefined && {
          exchangeRate: dto.exchangeRate,
        }),
        ...(dto.rateType !== undefined && { rateType: dto.rateType }),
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
        include: { groupExpense: { select: { paidById: true } } },
      });

      for (const split of linkedSplits) {
        const isPayerOwnSplit = split.userId === split.groupExpense.paidById;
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
      const start = fromKey
        ? new Date(`${fromKey}T00:00:00.000-03:00`)
        : undefined;
      let endExclusive: Date | undefined;

      if (toKey) {
        const toDate = new Date(`${toKey}T00:00:00.000-03:00`);
        endExclusive = new Date(toDate.getTime() + 24 * 60 * 60 * 1000);
      }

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
      const dateStr = t.date.toISOString().split('T')[0];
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
