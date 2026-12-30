import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { NotificationsService } from 'src/notifications/notifications.service';
import { BudgetsService } from 'src/finances/budgets.service';
import { BillingService } from 'src/billing/billing.service';
import { normalizeAndValidateExpenseItems } from 'src/common/dto/expense-item.dto';
import type { CurrencyCode } from 'src/users/user-preferences.constants';
import { AddExpenseDto } from './dto/add-expense.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';

@Injectable()
export class ExpensesService {
  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private budgetsService: BudgetsService,
    private billingService: BillingService,
  ) {}

  // ── Listar gastos del grupo ─────────────────────────────────────────────────

  async findAll(userId: string, groupId: string) {
    await this.assertMember(userId, groupId);

    return this.prisma.groupExpense.findMany({
      where: { groupId },
      include: {
        paidBy: {
          select: {
            id: true,
            name: true,
            paymentAlias: true,
            paymentBank: true,
            paymentMethods: true,
          },
        },
        category: {
          select: {
            id: true,
            name: true,
            icon: true,
            type: true,
          },
        },
        splits: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
        items: { orderBy: { position: 'asc' } },
      },
      orderBy: { date: 'desc' },
    });
  }

  // ── Agregar gasto ───────────────────────────────────────────────────────────

  /**
   * Agrega un gasto al grupo con sus splits correspondientes.
   * Si no se especifican splits → divide en partes iguales entre todos los miembros.
   * Si se especifican → valida que la suma sea igual al monto total.
   */
  async addExpense(userId: string, groupId: string, dto: AddExpenseDto) {
    const totalAmount = parseFloat(dto.amount);
    if (isNaN(totalAmount) || totalAmount <= 0) {
      throw new BadRequestException('El monto debe ser un número positivo');
    }

    // Ejecutar validaciones y lecturas independientes en paralelo para reducir latencia
    const [, group, payer, resolvedCategory] = await Promise.all([
      this.billingService.assertCanUseTransactionCurrency(userId, dto.currency),
      this.prisma.group.findUnique({
        where: { id: groupId },
        include: { members: { where: { status: 'ACTIVE' } } },
      }),
      this.prisma.user.findUnique({ where: { id: userId } }),
      dto.categoryId
        ? this.prisma.category.findUnique({ where: { id: dto.categoryId } })
        : this.prisma.category.findFirst({
            where: { name: 'Otros', userId: null, isDeleted: false },
          }),
    ]);

    if (!group) throw new NotFoundException('Grupo no encontrado');
    if (!group.members.some((m) => m.userId === userId)) {
      throw new ForbiddenException('No sos miembro de este grupo');
    }
    if (group.isSettled) {
      throw new BadRequestException(
        'Este grupo ya está saldado y no admite nuevos gastos',
      );
    }

    const members = group.members;

    let splitsData: Array<{ userId: string; amountOwed: string }>;

    if (dto.splits && dto.splits.length > 0) {
      // ── División personalizada ──────────────────────────────────────────────
      const uniqueUsers = new Set(dto.splits.map((s) => s.userId));
      if (uniqueUsers.size !== dto.splits.length) {
        throw new BadRequestException(
          'No se puede incluir al mismo miembro más de una vez en la división del gasto',
        );
      }

      const splitsSum = dto.splits.reduce(
        (acc, s) => acc + parseFloat(s.amount),
        0,
      );

      // Tolerancia de ±0.02 para errores de redondeo en centavos
      if (Math.abs(splitsSum - totalAmount) > 0.02) {
        throw new BadRequestException(
          `La suma de los splits (${splitsSum}) debe ser igual al monto total (${totalAmount})`,
        );
      }

      // Verificar que todos los userId de splits sean miembros del grupo
      const memberIds = new Set(members.map((m) => m.userId));
      for (const split of dto.splits) {
        if (!memberIds.has(split.userId)) {
          throw new BadRequestException(
            `El usuario ${split.userId} no es miembro del grupo`,
          );
        }
      }

      splitsData = dto.splits.map((s) => ({
        userId: s.userId,
        amountOwed: s.amount,
      }));
    } else {
      // ── División igualitaria ────────────────────────────────────────────────
      const perPerson = totalAmount / members.length;
      const rounded = Math.floor(perPerson * 100) / 100; // Piso de 2 decimales
      const remainder = +(totalAmount - rounded * members.length).toFixed(2);

      splitsData = members.map((m, index) => ({
        userId: m.userId,
        // El primer miembro absorbe el redondeo residual (ej: $10 / 3 = $3.33 + $3.33 + $3.34)
        amountOwed: (index === 0 ? rounded + remainder : rounded).toFixed(2),
      }));
    }

    // Validar categoría resuelta
    let categoryId = dto.categoryId;
    if (categoryId) {
      if (!resolvedCategory || resolvedCategory.isDeleted) {
        throw new BadRequestException('La categoría seleccionada no existe');
      }
      if (
        resolvedCategory.userId !== null &&
        resolvedCategory.userId !== userId
      ) {
        throw new ForbiddenException(
          'No tenés permiso para usar esta categoría',
        );
      }
      if (resolvedCategory.type !== 'EXPENSE') {
        throw new BadRequestException(
          'Los gastos grupales deben asociarse a una categoría de tipo Gasto (EXPENSE)',
        );
      }
    } else {
      categoryId = resolvedCategory?.id;
    }

    const isForeignCurrency = Boolean(dto.currency && dto.currency !== 'ARS');
    const parsedExchangeRate =
      isForeignCurrency && dto.exchangeRate
        ? parseFloat(dto.exchangeRate)
        : null;

    if (
      isForeignCurrency &&
      (!parsedExchangeRate ||
        !Number.isFinite(parsedExchangeRate) ||
        parsedExchangeRate <= 0)
    ) {
      throw new BadRequestException(
        'La cotización debe ser un número positivo para gastos en moneda extranjera',
      );
    }

    const expectedItemsTotal =
      isForeignCurrency && dto.originalAmount
        ? parseFloat(dto.originalAmount)
        : totalAmount;
    const normalizedItems = normalizeAndValidateExpenseItems(
      dto.items,
      expectedItemsTotal,
    );

    const expenseDate = dto.date ? new Date(dto.date) : new Date();
    let createdPayerPersonalTx = false;
    let pendingGroupNotifications: Array<{
      userId: string;
      title: string;
      message: string;
      type: 'GROUP_EXPENSE';
      relatedId: string;
    }> = [];

    // Crear el gasto y todos los splits en una transacción atómica (con protección idempotente contra reintentos)
    const createdExpense = await this.prisma.$transaction(async (tx) => {
      if (dto.date && typeof tx.groupExpense.findFirst === 'function') {
        const existingDuplicate = await tx.groupExpense.findFirst({
          where: {
            groupId,
            paidById: userId,
            description: dto.description,
            amount: dto.amount,
            date: expenseDate,
          },
          include: {
            paidBy: { select: { id: true, name: true, avatarUrl: true } },
            splits: {
              include: {
                user: { select: { id: true, name: true, avatarUrl: true } },
              },
            },
            items: { orderBy: { position: 'asc' } },
          },
        });
        if (existingDuplicate) {
          return existingDuplicate;
        }
      }

      const expense = await tx.groupExpense.create({
        data: {
          groupId,
          paidById: userId,
          description: dto.description,
          amount: dto.amount,
          currency: isForeignCurrency ? dto.currency : 'ARS',
          originalAmount: isForeignCurrency
            ? (dto.originalAmount ?? null)
            : null,
          exchangeRate: isForeignCurrency ? (dto.exchangeRate ?? null) : null,
          rateType: isForeignCurrency ? (dto.rateType ?? null) : null,
          date: expenseDate,
          categoryId: categoryId || null,
          // El split del propio pagador (o de monto 0) nace saldado
          splits: {
            create: splitsData.map((s) => ({
              ...s,
              isPaid: s.userId === userId || parseFloat(s.amountOwed) <= 0,
              paidCurrency:
                s.userId === userId
                  ? isForeignCurrency
                    ? (dto.currency ?? 'ARS')
                    : 'ARS'
                  : null,
            })),
          },
          ...(normalizedItems.length > 0
            ? { items: { create: normalizedItems } }
            : {}),
        },
        include: {
          paidBy: { select: { id: true, name: true, avatarUrl: true } },
          splits: {
            include: {
              user: { select: { id: true, name: true, avatarUrl: true } },
            },
          },
          items: { orderBy: { position: 'asc' } },
        },
      });

      // Crear transacción personal para el pagador por su parte proporcional (si > 0)
      const payerSplit = expense.splits.find((s) => s.userId === userId);
      const payerAmountOwed = payerSplit
        ? parseFloat(String(payerSplit.amountOwed))
        : 0;
      if (payerSplit && categoryId && payerAmountOwed > 0) {
        const payerOriginalAmount =
          isForeignCurrency && parsedExchangeRate && parsedExchangeRate > 0
            ? (payerAmountOwed / parsedExchangeRate).toFixed(2)
            : null;

        const txPersonal = await tx.transaction.create({
          data: {
            userId,
            amount: payerSplit.amountOwed,
            currency: isForeignCurrency ? dto.currency : 'ARS',
            originalAmount: payerOriginalAmount,
            exchangeRate: isForeignCurrency ? (dto.exchangeRate ?? null) : null,
            rateType: isForeignCurrency ? (dto.rateType ?? null) : null,
            type: 'EXPENSE',
            categoryId,
            description: dto.description,
            date: expenseDate,
          },
        });
        createdPayerPersonalTx = true;

        await tx.expenseSplit.update({
          where: { id: payerSplit.id },
          data: { transactionId: txPersonal.id },
        });
      }

      // Crear notificaciones para el resto del grupo (dentro de la misma transacción)
      const formattedAmount = totalAmount.toLocaleString('es-AR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const notifications = members
        .filter((m) => m.userId !== userId)
        .map((m) => ({
          userId: m.userId,
          title: 'Nuevo gasto grupal',
          message: `${payer?.name ?? 'Alguien'} cargó un gasto de $${formattedAmount} en "${group.name}".`,
          type: 'GROUP_EXPENSE' as const,
          relatedId: groupId,
        }));

      await this.notificationsService.createMany(notifications, tx);
      pendingGroupNotifications = notifications;

      return expense;
    });

    if (
      pendingGroupNotifications.length > 0 &&
      this.notificationsService.dispatchPushNotifications
    ) {
      void this.notificationsService.dispatchPushNotifications(
        pendingGroupNotifications,
      );
    }

    if (createdPayerPersonalTx && categoryId) {
      await this.budgetsService
        .checkAndNotifyBudgetAlert(userId, categoryId, expenseDate)
        .catch(() => {});
    }

    return createdExpense;
  }

  // ── Editar gasto ────────────────────────────────────────────────────────────

  /**
   * Edita un gasto grupal existente. Solo puede hacerlo quien cargó el gasto.
   * Protege splits ya pagados por otros miembros:
   * - Permite editar descripción, fecha, categoría e ítems (si coinciden con el total) aunque haya pagos confirmados.
   * - Bloquea cambios de moneda/cotización o modificaciones/eliminaciones de splits ya pagados por otros miembros.
   */
  async updateExpense(
    userId: string,
    groupId: string,
    expenseId: string,
    dto: UpdateExpenseDto,
  ) {
    await this.assertMember(userId, groupId);

    const existing = await this.prisma.groupExpense.findUnique({
      where: { id: expenseId },
      include: {
        group: {
          include: { members: { where: { status: 'ACTIVE' } } },
        },
        splits: {
          include: { user: { select: { id: true, name: true } } },
        },
        items: { orderBy: { position: 'asc' } },
      },
    });

    if (!existing) throw new NotFoundException('Gasto no encontrado');
    if (existing.groupId !== groupId) {
      throw new BadRequestException('El gasto no pertenece a este grupo');
    }
    if (existing.paidById !== userId) {
      throw new ForbiddenException('Solo quien cargó el gasto puede editarlo');
    }

    const nextDescription =
      dto.description !== undefined
        ? dto.description.trim()
        : existing.description;
    if (!nextDescription) {
      throw new BadRequestException('La descripción del gasto es obligatoria');
    }

    const existingCurrency = existing.currency || 'ARS';
    const nextCurrency = dto.currency ?? existingCurrency;
    const nextIsForeign = nextCurrency !== 'ARS';

    if (dto.currency && dto.currency !== existingCurrency) {
      await this.billingService.assertCanUseTransactionCurrency(
        userId,
        dto.currency,
      );
    }

    const nextAmountStr = dto.amount ?? String(existing.amount);
    const nextTotalAmount = parseFloat(nextAmountStr);
    if (isNaN(nextTotalAmount) || nextTotalAmount <= 0) {
      throw new BadRequestException('El monto debe ser un número positivo');
    }

    const nextOriginalAmount = nextIsForeign
      ? dto.originalAmount !== undefined
        ? dto.originalAmount
        : existing.originalAmount != null
          ? String(existing.originalAmount)
          : null
      : null;
    const nextExchangeRate = nextIsForeign
      ? dto.exchangeRate !== undefined
        ? dto.exchangeRate
        : existing.exchangeRate != null
          ? String(existing.exchangeRate)
          : null
      : null;
    const nextRateType = nextIsForeign
      ? dto.rateType !== undefined
        ? dto.rateType
        : existing.rateType
      : null;

    if (
      nextIsForeign &&
      (!nextExchangeRate || parseFloat(nextExchangeRate) <= 0)
    ) {
      throw new BadRequestException(
        'Ingresá una cotización válida mayor a cero para gastos en moneda extranjera',
      );
    }

    // Validar categoría si se envió
    let nextCategoryId = existing.categoryId;
    if (dto.categoryId !== undefined) {
      const cat = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
      });
      if (!cat || cat.isDeleted) {
        throw new BadRequestException('La categoría seleccionada no existe');
      }
      if (cat.userId !== null && cat.userId !== userId) {
        throw new ForbiddenException(
          'No tenés permiso para usar esta categoría',
        );
      }
      if (cat.type !== 'EXPENSE') {
        throw new BadRequestException(
          'Los gastos grupales deben asociarse a una categoría de tipo Gasto (EXPENSE)',
        );
      }
      nextCategoryId = cat.id;
    }

    const paidOtherSplits = existing.splits.filter(
      (s) => s.userId !== userId && s.isPaid,
    );
    const hasConfirmedOtherPayments = paidOtherSplits.length > 0;

    const currencyChanged = nextCurrency !== existingCurrency;
    const rateChanged =
      nextIsForeign &&
      dto.exchangeRate !== undefined &&
      Math.abs(
        parseFloat(nextExchangeRate || '0') -
          Number(existing.exchangeRate || 0),
      ) > 0.005;

    if (hasConfirmedOtherPayments && (currencyChanged || rateChanged)) {
      throw new BadRequestException(
        'No podés cambiar la moneda o cotización de un gasto que ya tiene pagos confirmados por otros miembros. Marcalos como pendientes primero.',
      );
    }

    const amountChanged =
      Math.abs(nextTotalAmount - Number(existing.amount)) > 0.005;
    const shouldUpdateSplits = dto.splits !== undefined || amountChanged;

    let splitsData: Array<{ userId: string; amountOwed: string }> | null = null;
    if (shouldUpdateSplits) {
      const activeMemberIds = new Set(
        existing.group.members.map((m) => m.userId),
      );
      const existingSplitUserIds = new Set(
        existing.splits.map((s) => s.userId),
      );

      if (dto.splits !== undefined) {
        if (dto.splits.length === 0) {
          throw new BadRequestException(
            'Seleccioná al menos un participante para dividir el gasto',
          );
        }

        const uniqueUsers = new Set(dto.splits.map((s) => s.userId));
        if (uniqueUsers.size !== dto.splits.length) {
          throw new BadRequestException(
            'No se puede incluir al mismo miembro más de una vez en la división del gasto',
          );
        }

        const splitsSum = dto.splits.reduce(
          (acc, s) => acc + parseFloat(s.amount),
          0,
        );
        if (Math.abs(splitsSum - nextTotalAmount) > 0.02) {
          throw new BadRequestException(
            `La suma de los splits (${splitsSum}) debe ser igual al monto total (${nextTotalAmount})`,
          );
        }

        for (const split of dto.splits) {
          if (
            !activeMemberIds.has(split.userId) &&
            !existingSplitUserIds.has(split.userId)
          ) {
            throw new BadRequestException(
              `El usuario ${split.userId} no es miembro del grupo`,
            );
          }
        }

        splitsData = dto.splits.map((s) => ({
          userId: s.userId,
          amountOwed: parseFloat(s.amount).toFixed(2),
        }));
      } else {
        // Solo cambió el monto sin especificar splits: recalcular división igualitaria
        const participantIds =
          existing.splits.length > 0
            ? existing.splits.map((s) => s.userId)
            : existing.group.members.map((m) => m.userId);
        const perPerson = nextTotalAmount / participantIds.length;
        const rounded = Math.floor(perPerson * 100) / 100;
        const remainder = +(
          nextTotalAmount -
          rounded * participantIds.length
        ).toFixed(2);
        splitsData = participantIds.map((pid, idx) => ({
          userId: pid,
          amountOwed: (idx === 0 ? rounded + remainder : rounded).toFixed(2),
        }));
      }

      // Cuidar splits ya pagados por otros miembros
      for (const paidSplit of paidOtherSplits) {
        const match = splitsData.find((s) => s.userId === paidSplit.userId);
        if (
          !match ||
          Math.abs(
            parseFloat(match.amountOwed) - Number(paidSplit.amountOwed),
          ) > 0.01
        ) {
          throw new BadRequestException(
            'No podés modificar el monto ni quitar participantes que ya tienen el pago confirmado. Marcalos como pendientes primero.',
          );
        }
      }
    }

    const expectedItemsTotal =
      nextIsForeign && nextOriginalAmount
        ? parseFloat(nextOriginalAmount)
        : nextTotalAmount;
    const normalizedItems =
      dto.items !== undefined
        ? normalizeAndValidateExpenseItems(dto.items, expectedItemsTotal)
        : null;

    const nextDate = dto.date ? new Date(dto.date) : existing.date;
    const parsedExchangeRate =
      nextIsForeign && nextExchangeRate ? parseFloat(nextExchangeRate) : null;

    let shouldCheckBudget = false;

    const updatedExpense = await this.prisma.$transaction(async (tx) => {
      await tx.groupExpense.update({
        where: { id: expenseId },
        data: {
          description: nextDescription,
          amount: nextTotalAmount.toFixed(2),
          currency: nextCurrency,
          originalAmount: nextOriginalAmount,
          exchangeRate: nextExchangeRate,
          rateType: nextRateType,
          date: nextDate,
          categoryId: nextCategoryId,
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
      });

      const existingByUserId = new Map(
        existing.splits.map((s) => [s.userId, s]),
      );
      const paidOtherUserIds = new Set(paidOtherSplits.map((s) => s.userId));
      const oldPayerSplit = existingByUserId.get(userId);
      let payerSplitId: string | null = oldPayerSplit?.id ?? null;
      let payerTransactionId: string | null =
        oldPayerSplit?.transactionId ?? null;
      let payerAmountOwed = oldPayerSplit
        ? parseFloat(String(oldPayerSplit.amountOwed))
        : 0;

      if (splitsData) {
        const nextUserIds = new Set(splitsData.map((s) => s.userId));

        // Eliminar splits que salieron (nunca serán paidOtherSplits por validación previa)
        for (const oldSplit of existing.splits) {
          if (!nextUserIds.has(oldSplit.userId)) {
            if (oldSplit.userId === userId) {
              payerSplitId = null;
              payerAmountOwed = 0;
            }
            await tx.expenseSplit.delete({ where: { id: oldSplit.id } });
          }
        }

        // Actualizar o crear splits
        for (const splitItem of splitsData) {
          if (paidOtherUserIds.has(splitItem.userId)) {
            continue;
          }

          const isPayerSplit = splitItem.userId === userId;
          const amountNum = parseFloat(splitItem.amountOwed);
          const existingSplit = existingByUserId.get(splitItem.userId);

          if (existingSplit) {
            await tx.expenseSplit.update({
              where: { id: existingSplit.id },
              data: {
                amountOwed: splitItem.amountOwed,
                isPaid: isPayerSplit || amountNum <= 0,
                paidCurrency: isPayerSplit ? nextCurrency : null,
              },
            });
            if (isPayerSplit) {
              payerSplitId = existingSplit.id;
              payerAmountOwed = amountNum;
            }
          } else {
            const createdSplit = await tx.expenseSplit.create({
              data: {
                groupExpenseId: expenseId,
                userId: splitItem.userId,
                amountOwed: splitItem.amountOwed,
                isPaid: isPayerSplit || amountNum <= 0,
                paidCurrency: isPayerSplit ? nextCurrency : null,
              },
            });
            if (isPayerSplit) {
              payerSplitId = createdSplit.id;
              payerAmountOwed = amountNum;
              payerTransactionId = null;
            }
          }
        }
      }

      // Sincronizar la transacción personal del pagador
      if (payerSplitId && nextCategoryId && payerAmountOwed > 0) {
        const payerOriginalAmount =
          nextIsForeign && parsedExchangeRate && parsedExchangeRate > 0
            ? (payerAmountOwed / parsedExchangeRate).toFixed(2)
            : null;

        if (payerTransactionId) {
          await tx.transaction.update({
            where: { id: payerTransactionId },
            data: {
              amount: payerAmountOwed.toFixed(2),
              currency: nextCurrency,
              originalAmount: payerOriginalAmount,
              exchangeRate: nextExchangeRate,
              rateType: nextRateType,
              categoryId: nextCategoryId,
              description: nextDescription,
              date: nextDate,
            },
          });
        } else {
          const createdTx = await tx.transaction.create({
            data: {
              userId,
              amount: payerAmountOwed.toFixed(2),
              currency: nextCurrency,
              originalAmount: payerOriginalAmount,
              exchangeRate: nextExchangeRate,
              rateType: nextRateType,
              type: 'EXPENSE',
              categoryId: nextCategoryId,
              description: nextDescription,
              date: nextDate,
            },
          });
          await tx.expenseSplit.update({
            where: { id: payerSplitId },
            data: { transactionId: createdTx.id },
          });
        }
        shouldCheckBudget = true;
      } else if (payerTransactionId) {
        await tx.transaction.deleteMany({
          where: { id: payerTransactionId, userId },
        });
        if (payerSplitId) {
          await tx.expenseSplit.update({
            where: { id: payerSplitId },
            data: { transactionId: null },
          });
        }
      }

      return tx.groupExpense.findUnique({
        where: { id: expenseId },
        include: {
          paidBy: {
            select: {
              id: true,
              name: true,
              avatarUrl: true,
              paymentAlias: true,
              paymentBank: true,
              paymentMethods: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
              icon: true,
              type: true,
            },
          },
          splits: {
            include: {
              user: { select: { id: true, name: true, avatarUrl: true } },
            },
          },
          items: { orderBy: { position: 'asc' } },
        },
      });
    });

    if (shouldCheckBudget && nextCategoryId) {
      await this.budgetsService
        .checkAndNotifyBudgetAlert(userId, nextCategoryId, nextDate)
        .catch(() => {});
    }

    return updatedExpense;
  }

  // ── Eliminar gasto ──────────────────────────────────────────────────────────

  async remove(userId: string, groupId: string, expenseId: string) {
    await this.assertMember(userId, groupId);

    const expense = await this.prisma.groupExpense.findUnique({
      where: { id: expenseId },
      include: { splits: true },
    });
    if (!expense) throw new NotFoundException('Gasto no encontrado');
    if (expense.groupId !== groupId)
      throw new BadRequestException('El gasto no pertenece a este grupo');

    // Solo quien pagó puede eliminar el gasto
    if (expense.paidById !== userId) {
      throw new ForbiddenException(
        'Solo quien registró el gasto puede eliminarlo',
      );
    }

    // No permitir eliminar si otros miembros ya marcaron su parte como pagada
    const hasConfirmedOtherPayments = expense.splits.some(
      (s) => s.userId !== userId && s.isPaid,
    );
    if (hasConfirmedOtherPayments) {
      throw new BadRequestException(
        'No podés eliminar un gasto que ya tiene pagos confirmados por otros miembros. Marcalos como pendientes primero.',
      );
    }

    const txIds = expense.splits
      .map((s) => s.transactionId)
      .filter((id): id is string => Boolean(id));

    await this.prisma.$transaction(async (tx) => {
      await tx.groupExpense.delete({ where: { id: expenseId } });

      if (txIds.length > 0) {
        await tx.transaction.deleteMany({
          where: { id: { in: txIds }, userId },
        });
      }
    });

    return { message: 'Gasto eliminado' };
  }

  // ── Marcar split como pagado / pendiente ────────────────────────────────────

  async toggleSplitPaid(
    userId: string,
    groupId: string,
    expenseId: string,
    splitId: string,
    paidCurrency?: CurrencyCode,
  ) {
    await this.assertMember(userId, groupId);

    const split = await this.prisma.expenseSplit.findUnique({
      where: { id: splitId },
      include: {
        groupExpense: {
          include: {
            group: { select: { name: true, strictPayments: true } },
            category: true,
            paidBy: { select: { id: true, name: true } },
          },
        },
        user: { select: { id: true, name: true, email: true } },
      },
    });

    if (
      !split ||
      split.groupExpenseId !== expenseId ||
      split.groupExpense.groupId !== groupId
    ) {
      throw new NotFoundException(
        'Gasto o división no encontrada en este grupo',
      );
    }

    const isPayer = split.groupExpense.paidById === userId;
    const isDebtor = split.userId === userId;

    // La parte del propio pagador está saldada por defecto y no se puede modificar
    if (split.userId === split.groupExpense.paidById) {
      throw new BadRequestException(
        'El pagador no le debe nada a nadie en su propio gasto',
      );
    }

    // Si el grupo tiene activado el modo estricto, solo quien pagó el gasto puede confirmar el cobro
    if (split.groupExpense.group.strictPayments && !isPayer) {
      throw new ForbiddenException(
        'En este grupo está activado el modo estricto: solo quien pagó el gasto puede confirmar los cobros.',
      );
    }

    // Solo el deudor ("ya pagué") o quien pagó el gasto ("me pagaron") pueden cambiarlo.
    // Ni el admin ni terceros pueden tocarlo.
    if (!isPayer && !isDebtor) {
      throw new ForbiddenException(
        'Solo el deudor o quien cargó el gasto pueden cambiar este pago',
      );
    }

    const willBePaid = !split.isPaid;
    const expCurrency = split.groupExpense.currency || 'ARS';

    if (
      willBePaid &&
      paidCurrency &&
      paidCurrency !== 'ARS' &&
      paidCurrency !== expCurrency
    ) {
      throw new BadRequestException(
        `La moneda de pago debe ser ARS o ${expCurrency}`,
      );
    }

    const resolvedPaidCurrency = willBePaid
      ? expCurrency !== 'ARS'
        ? (paidCurrency ?? expCurrency)
        : 'ARS'
      : null;

    let debtorBudgetCategoryId: string | null = null;
    let pendingPaymentNotification: {
      userId: string;
      title: string;
      message: string;
      type: 'GROUP_EXPENSE';
      relatedId: string;
    } | null = null;
    const paidAt = new Date();

    const updatedSplit = await this.prisma.$transaction(async (tx) => {
      // Transición atómica condicional para evitar duplicación de transacciones personales en doble tap / concurrencia
      if (tx.expenseSplit.updateMany) {
        const claimed = await tx.expenseSplit.updateMany({
          where: { id: splitId, isPaid: !willBePaid },
          data: {
            isPaid: willBePaid,
            paidCurrency: resolvedPaidCurrency,
          },
        });
        if (claimed.count === 0) {
          return tx.expenseSplit.findUnique({
            where: { id: splitId },
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          });
        }
      }

      let transactionId = split.transactionId;

      if (willBePaid) {
        // Al marcar como pagado, resolver la categoría para el deudor:
        // - Si la categoría del gasto es global (userId === null) o ya pertenece al deudor, se usa directamente.
        // - Si es una categoría personalizada de quien pagó, buscamos si el deudor tiene una categoría activa con el mismo nombre.
        // - En caso contrario, se asigna la categoría global "Otros".
        let targetCategoryId: string | null = null;
        const expenseCat = split.groupExpense.category;

        if (expenseCat && !expenseCat.isDeleted) {
          if (
            expenseCat.userId === null ||
            expenseCat.userId === split.userId
          ) {
            targetCategoryId = expenseCat.id;
          } else {
            const matchingDebtorCat = await tx.category.findFirst({
              where: {
                name: { equals: expenseCat.name, mode: 'insensitive' },
                isDeleted: false,
                type: 'EXPENSE',
                OR: [{ userId: split.userId }, { userId: null }],
              },
              orderBy: { userId: 'desc' },
            });
            targetCategoryId = matchingDebtorCat?.id ?? null;
          }
        }

        if (!targetCategoryId) {
          const otrosCat = await tx.category.findFirst({
            where: { name: 'Otros', userId: null, isDeleted: false },
          });
          targetCategoryId = otrosCat?.id ?? null;
        }

        const debtorAmountOwed = parseFloat(String(split.amountOwed));
        const expRate = split.groupExpense.exchangeRate
          ? parseFloat(String(split.groupExpense.exchangeRate))
          : null;
        const isForeign = expCurrency !== 'ARS' && expRate && expRate > 0;
        const paidInForeign =
          isForeign && resolvedPaidCurrency && resolvedPaidCurrency !== 'ARS';

        if (targetCategoryId && debtorAmountOwed > 0) {
          const personalTx = await tx.transaction.create({
            data: {
              userId: split.userId,
              amount: split.amountOwed,
              currency: paidInForeign ? expCurrency : 'ARS',
              originalAmount: paidInForeign
                ? (debtorAmountOwed / expRate).toFixed(2)
                : null,
              exchangeRate: paidInForeign
                ? split.groupExpense.exchangeRate
                : null,
              rateType: paidInForeign ? split.groupExpense.rateType : null,
              type: 'EXPENSE',
              categoryId: targetCategoryId,
              description: split.groupExpense.description,
              ...(isForeign && resolvedPaidCurrency
                ? { notes: `Pagado en ${resolvedPaidCurrency}` }
                : {}),
              date: paidAt,
            },
          });
          transactionId = personalTx.id;
          debtorBudgetCategoryId = targetCategoryId;
        }

        const amountLabel = paidInForeign
          ? `${resolvedPaidCurrency} ${(debtorAmountOwed / expRate).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : `$${debtorAmountOwed.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

        const groupName = split.groupExpense.group.name;
        const expDesc = split.groupExpense.description;
        const debtorName = split.user?.name ?? 'Un miembro';
        const payerName = split.groupExpense.paidBy?.name ?? 'El pagador';

        const notifPayload = isDebtor
          ? {
              userId: split.groupExpense.paidById,
              title: `Pago registrado en ${groupName}`,
              message: `${debtorName} marcó como pagada su parte (${amountLabel}) de "${expDesc}".`,
              type: 'GROUP_EXPENSE' as const,
              relatedId: groupId,
            }
          : {
              userId: split.userId,
              title: `Pago confirmado en ${groupName}`,
              message: `${payerName} confirmó el pago de tu parte (${amountLabel}) de "${expDesc}".`,
              type: 'GROUP_EXPENSE' as const,
              relatedId: groupId,
            };

        await this.notificationsService.create(notifPayload, tx);
        pendingPaymentNotification = notifPayload;
      } else {
        // Si se desmarca como pagado, eliminar la transacción personal si existía
        if (transactionId) {
          await tx.transaction.deleteMany({
            where: { id: transactionId, userId: split.userId },
          });
          transactionId = null;
        }
      }

      const updated = await tx.expenseSplit.update({
        where: { id: splitId },
        data: {
          isPaid: willBePaid,
          paidCurrency: resolvedPaidCurrency,
          transactionId,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      return updated;
    });

    if (
      pendingPaymentNotification &&
      this.notificationsService.dispatchPushNotifications
    ) {
      void this.notificationsService.dispatchPushNotifications([
        pendingPaymentNotification,
      ]);
    }

    if (willBePaid && debtorBudgetCategoryId) {
      await this.budgetsService
        .checkAndNotifyBudgetAlert(split.userId, debtorBudgetCategoryId, paidAt)
        .catch(() => {});
    }

    return updatedSplit;
  }

  // ── Helper ──────────────────────────────────────────────────────────────────

  private async assertMember(userId: string, groupId: string) {
    const member = await this.prisma.groupMember.findUnique({
      where: { userId_groupId: { userId, groupId } },
    });
    if (!member || member.status !== 'ACTIVE') {
      throw new ForbiddenException('No sos miembro de este grupo');
    }
  }
}
