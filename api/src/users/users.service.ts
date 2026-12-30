import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillingService } from 'src/billing/billing.service';
import { MailService } from 'src/mail/mail.service';
import { AppleAuthService } from 'src/auth/apple-auth.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto';
import {
  PAYMENT_METHOD_CURRENCIES,
  PaymentMethodDto,
  PaymentMethodCurrency,
  StoredPaymentMethod,
} from './dto/payment-method.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { UpdatePushTokenDto } from './dto/update-push-token.dto';
import {
  CurrencyCode,
  FREE_MAX_VISIBLE_CURRENCIES,
  getDefaultCurrenciesForRegion,
  SUPPORTED_CURRENCIES,
} from './user-preferences.constants';
import * as bcrypt from 'bcrypt';

export const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  regionCode: true,
  onboardingCompleted: true,
  paymentAlias: true,
  paymentBank: true,
  paymentMethods: true,
  visibleCurrencies: true,
  notificationsEnabled: true,
  planTier: true,
  proExpiresAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function parseStoredPaymentMethods(
  raw: unknown,
  fallbackAlias?: string | null,
  fallbackBank?: string | null,
): StoredPaymentMethod[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object',
      )
      .map((item, idx): StoredPaymentMethod => ({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `pm-${idx + 1}`,
        bank: typeof item.bank === 'string' ? item.bank.trim() : '',
        alias: typeof item.alias === 'string' ? item.alias.trim() : '',
        currency:
          typeof item.currency === 'string' &&
          (PAYMENT_METHOD_CURRENCIES as readonly string[]).includes(
            item.currency,
          )
            ? (item.currency as PaymentMethodCurrency)
            : 'ALL',
        isDefault: Boolean(item.isDefault),
      }))
      .filter((item) => item.alias.length > 0 || item.bank.length > 0);
  }

  if (fallbackAlias || fallbackBank) {
    return [
      {
        id: 'default',
        bank: fallbackBank?.trim() || '',
        alias: fallbackAlias?.trim() || '',
        currency: 'ALL',
        isDefault: true,
      },
    ];
  }

  return [];
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private billingService: BillingService,
    private mailService: MailService,
    @Optional() private appleAuthService?: AppleAuthService,
  ) {}

  /**
   * Busca el perfil público de un usuario.
   * Solo permite ver perfiles propios o de usuarios con quienes se comparte un grupo activo.
   */
  async findPublicProfile(requesterId: string, targetId: string) {
    if (requesterId === targetId) {
      return this.findById(requesterId);
    }

    const sharedGroup = await this.prisma.groupMember.findFirst({
      where: {
        userId: requesterId,
        status: 'ACTIVE',
        group: {
          members: {
            some: {
              userId: targetId,
              status: 'ACTIVE',
            },
          },
        },
      },
    });

    if (!sharedGroup) {
      throw new ForbiddenException(
        'No tenés permiso para ver el perfil de este usuario',
      );
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        name: true,
        email: true,
        avatarUrl: true,
        paymentAlias: true,
        paymentBank: true,
        paymentMethods: true,
        isDeleted: true,
      },
    });

    if (!targetUser || targetUser.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return {
      id: targetUser.id,
      name: targetUser.name,
      email: targetUser.email,
      avatarUrl: targetUser.avatarUrl ?? null,
      paymentAlias: targetUser.paymentAlias ?? null,
      paymentBank: targetUser.paymentBank ?? null,
      paymentMethods: parseStoredPaymentMethods(
        targetUser.paymentMethods,
        targetUser.paymentAlias,
        targetUser.paymentBank,
      ),
    };
  }

  /**
   * Busca un usuario por su ID.
   * Usado internamente y por el endpoint GET /users/me.
   * Lanza 404 si no existe o fue eliminado.
   */
  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      // Nunca devolvemos el passwordHash al cliente
      select: {
        ...SAFE_USER_SELECT,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException(`Usuario con id "${id}" no encontrado`);
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
      regionCode: user.regionCode ?? 'AR',
      onboardingCompleted: user.onboardingCompleted ?? false,
      paymentAlias: user.paymentAlias ?? null,
      paymentBank: user.paymentBank ?? null,
      paymentMethods: parseStoredPaymentMethods(
        user.paymentMethods,
        user.paymentAlias,
        user.paymentBank,
      ),
      visibleCurrencies:
        Array.isArray(user.visibleCurrencies) &&
        user.visibleCurrencies.length > 0
          ? user.visibleCurrencies
          : ['ARS', 'USD', 'EUR'],
      notificationsEnabled: user.notificationsEnabled ?? true,
      planTier: user.planTier ?? 'FREE',
      proExpiresAt: user.proExpiresAt ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Busca un usuario activo por email.
   * Incluye el passwordHash — solo para uso interno del AuthService.
   * NUNCA exponer este método en un endpoint directamente.
   */
  async findByEmail(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (!user || user.isDeleted) {
      return null;
    }
    return user;
  }

  private normalizeVisibleCurrencies(
    currencies: CurrencyCode[],
    isPro = false,
  ): CurrencyCode[] {
    const allowed = new Set<string>(SUPPORTED_CURRENCIES);
    const unique = Array.from(new Set(currencies)).filter(
      (c): c is CurrencyCode => allowed.has(c),
    );
    if (unique.length === 0) {
      throw new BadRequestException(
        'Debés seleccionar al menos una moneda visible',
      );
    }
    if (!isPro && unique.length > FREE_MAX_VISIBLE_CURRENCIES) {
      throw new ForbiddenException({
        code: 'PLAN_LIMIT_CURRENCIES',
        message: `El plan Gratis permite hasta ${FREE_MAX_VISIBLE_CURRENCIES} monedas visibles. Pasate a Pro o Plan Viaje para habilitar todas.`,
      });
    }
    return unique;
  }

  private normalizePaymentMethodsInput(
    methods: PaymentMethodDto[],
  ): StoredPaymentMethod[] {
    const cleaned: StoredPaymentMethod[] = methods
      .slice(0, 5)
      .map((m) => ({
        id: m.id?.trim() || randomUUID(),
        bank: m.bank.trim(),
        alias: m.alias.trim(),
        currency: m.currency ?? 'ALL',
        isDefault: Boolean(m.isDefault),
      }))
      .filter((m) => m.bank.length > 0 && m.alias.length > 0);

    if (cleaned.length === 0) return [];

    let defaultIdx = cleaned.findIndex((m) => m.isDefault);
    if (defaultIdx === -1) defaultIdx = 0;

    return cleaned.map((m, idx) => ({
      ...m,
      isDefault: idx === defaultIdx,
    }));
  }

  /**
   * Actualiza el perfil y preferencias del usuario autenticado.
   * Si el nuevo email ya existe en otro usuario, lanza 409 Conflict.
   */
  async update(id: string, dto: UpdateUserDto) {
    // Verificar que el usuario existe
    const currentUser = await this.findById(id);

    // Si intenta cambiar el email, verificar que no esté ocupado
    if (dto.email) {
      const existing = await this.findByEmail(dto.email);
      if (existing && existing.id !== id) {
        throw new ConflictException('El email ya está en uso por otro usuario');
      }
    }

    const isPro =
      dto.visibleCurrencies !== undefined
        ? await this.billingService.isUserPro(id)
        : false;

    const visibleCurrencies =
      dto.visibleCurrencies !== undefined
        ? this.normalizeVisibleCurrencies(dto.visibleCurrencies, isPro)
        : undefined;

    let nextPaymentMethods: StoredPaymentMethod[] | undefined;
    let nextPaymentBank = dto.paymentBank;
    let nextPaymentAlias = dto.paymentAlias;

    if (dto.paymentMethods !== undefined) {
      nextPaymentMethods = this.normalizePaymentMethodsInput(
        dto.paymentMethods,
      );
      const primary = nextPaymentMethods.find((m) => m.isDefault);
      nextPaymentBank = primary?.bank ?? null;
      nextPaymentAlias = primary?.alias ?? null;
    } else if (
      dto.paymentBank !== undefined ||
      dto.paymentAlias !== undefined
    ) {
      const resolvedBank =
        dto.paymentBank !== undefined
          ? dto.paymentBank
          : currentUser.paymentBank;
      const resolvedAlias =
        dto.paymentAlias !== undefined
          ? dto.paymentAlias
          : currentUser.paymentAlias;
      nextPaymentMethods =
        resolvedBank || resolvedAlias
          ? [
              {
                id: currentUser.paymentMethods[0]?.id ?? randomUUID(),
                bank: resolvedBank ?? '',
                alias: resolvedAlias ?? '',
                currency: 'ALL',
                isDefault: true,
              },
            ]
          : [];
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.email !== undefined ? { email: dto.email } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
        ...(dto.regionCode !== undefined ? { regionCode: dto.regionCode } : {}),
        ...(nextPaymentAlias !== undefined
          ? { paymentAlias: nextPaymentAlias }
          : {}),
        ...(nextPaymentBank !== undefined
          ? { paymentBank: nextPaymentBank }
          : {}),
        ...(nextPaymentMethods !== undefined
          ? {
              paymentMethods:
                nextPaymentMethods as unknown as Prisma.InputJsonValue,
            }
          : {}),
        ...(visibleCurrencies !== undefined ? { visibleCurrencies } : {}),
        ...(dto.notificationsEnabled !== undefined
          ? { notificationsEnabled: dto.notificationsEnabled }
          : {}),
      },
      select: SAFE_USER_SELECT,
    });
  }

  /**
   * Registra/actualiza el token de notificaciones push de Expo y la preferencia del usuario.
   */
  async updatePushToken(id: string, dto: UpdatePushTokenDto) {
    await this.findById(id);

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.expoPushToken !== undefined
          ? { expoPushToken: dto.expoPushToken }
          : {}),
        ...(dto.notificationsEnabled !== undefined
          ? { notificationsEnabled: dto.notificationsEnabled }
          : {}),
      },
      select: {
        id: true,
        notificationsEnabled: true,
        expoPushToken: true,
      },
    });

    return {
      notificationsEnabled: updated.notificationsEnabled,
      hasPushToken: Boolean(updated.expoPushToken),
    };
  }

  /**
   * Completa el onboarding inicial del usuario (región, datos de cobro opcionales y monedas visibles).
   */
  async completeOnboarding(id: string, dto: CompleteOnboardingDto) {
    await this.findById(id);

    const isPro = dto.visibleCurrencies
      ? await this.billingService.isUserPro(id)
      : false;

    const visibleCurrencies = dto.visibleCurrencies
      ? this.normalizeVisibleCurrencies(dto.visibleCurrencies, isPro)
      : getDefaultCurrenciesForRegion(dto.regionCode);

    const initialMethods: StoredPaymentMethod[] =
      dto.paymentBank || dto.paymentAlias
        ? [
            {
              id: randomUUID(),
              bank: dto.paymentBank ?? '',
              alias: dto.paymentAlias ?? '',
              currency: 'ALL',
              isDefault: true,
            },
          ]
        : [];

    return this.prisma.user.update({
      where: { id },
      data: {
        regionCode: dto.regionCode,
        onboardingCompleted: true,
        paymentBank: dto.paymentBank ?? null,
        paymentAlias: dto.paymentAlias ?? null,
        paymentMethods: initialMethods as unknown as Prisma.InputJsonValue,
        visibleCurrencies,
      },
      select: SAFE_USER_SELECT,
    });
  }

  /**
   * Registra feedback de mejora del usuario desde el Sentiment Gate y notifica a soporte.
   */
  async submitFeedback(userId: string, dto: CreateFeedbackDto) {
    const user = await this.findById(userId);

    const created = await this.prisma.appFeedback.create({
      data: {
        userId,
        message: dto.message,
        platform: dto.platform ?? null,
      },
      select: {
        id: true,
        message: true,
        platform: true,
        createdAt: true,
      },
    });

    void this.mailService.sendAppFeedback({
      userEmail: user.email,
      userName: user.name,
      message: dto.message,
      platform: dto.platform ?? null,
    });

    return {
      ...created,
      status: 'received',
    };
  }

  /**
   * Cambia la contraseña del usuario.
   * Verifica la contraseña actual antes de permitir el cambio.
   */
  async changePassword(id: string, dto: ChangePasswordDto) {
    // Buscar con passwordHash (findByEmail retorna el objeto completo)
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (!user.passwordHash) {
      throw new BadRequestException(
        'Tu cuenta fue creada con Google o Apple y no tiene contraseña actual. Usá "¿Olvidaste tu contraseña?" para configurar una.',
      );
    }

    const valid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!valid)
      throw new UnauthorizedException('La contraseña actual es incorrecta');

    const newHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash: newHash },
    });
    return { message: 'Contraseña actualizada correctamente' };
  }

  /**
   * Verifica si el usuario tiene bloqueadores (saldos pendientes en grupos compartidos)
   * y si su cuenta requiere contraseña para confirmar la baja.
   */
  async getDeletionBlockers(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, isDeleted: true, passwordHash: true },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException(`Usuario con id "${id}" no encontrado`);
    }

    const activeMemberships = await this.prisma.groupMember.findMany({
      where: { userId: id, status: 'ACTIVE' },
      include: {
        group: {
          include: {
            members: {
              where: { userId: { not: id }, status: 'ACTIVE' },
            },
            expenses: {
              include: {
                splits: { where: { isPaid: false } },
              },
            },
          },
        },
      },
    });

    const blockers: Array<{
      groupId: string;
      groupName: string;
      net: number;
      message: string;
    }> = [];

    for (const membership of activeMemberships) {
      const group = membership.group;
      if (!group || group.members.length === 0) continue;

      let net = 0;
      for (const expense of group.expenses) {
        for (const split of expense.splits) {
          if (split.userId === expense.paidById) continue;
          const owed = Number(split.amountOwed);
          if (expense.paidById === id) {
            net += owed;
          } else if (split.userId === id) {
            net -= owed;
          }
        }
      }

      const roundedNet = +net.toFixed(2);
      if (roundedNet < -0.01) {
        blockers.push({
          groupId: group.id,
          groupName: group.name,
          net: roundedNet,
          message: `No podés eliminar tu cuenta porque tenés una deuda pendiente de $${Math.abs(roundedNet).toLocaleString('es-AR')} en el grupo "${group.name}". Saldá tus deudas grupales primero.`,
        });
      } else if (roundedNet > 0.01) {
        blockers.push({
          groupId: group.id,
          groupName: group.name,
          net: roundedNet,
          message: `No podés eliminar tu cuenta porque en el grupo "${group.name}" te deben $${roundedNet.toLocaleString('es-AR')}. Marcá los pagos pendientes antes de darte de baja.`,
        });
      }
    }

    return {
      canDelete: blockers.length === 0,
      hasPassword: Boolean(user.passwordHash),
      blockers,
    };
  }

  /**
   * Elimina la cuenta del usuario autenticado:
   * - Exige confirmación explícita ("ELIMINAR") y contraseña actual si la cuenta tiene passwordHash.
   * - Bloquea la baja si el usuario mantiene saldos pendientes (a favor o en contra) en grupos compartidos.
   * - Elimina todos sus datos personales (transacciones, presupuestos, categorías personales, notificaciones, tokens).
   * - Elimina grupos individuales donde el usuario era el único miembro activo.
   * - En grupos compartidos con otros miembros activos, preserva el historial de gastos grupales (GroupExpense y ExpenseSplit)
   *   anonimizando la cuenta (isDeleted = true, email liberado, passwordHash vacío) pero conservando el nombre para el registro histórico.
   */
  async remove(id: string, dto: DeleteAccountDto) {
    if (!dto || dto.confirmation !== 'ELIMINAR') {
      throw new BadRequestException(
        'Debés escribir ELIMINAR para confirmar la baja de tu cuenta',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        isDeleted: true,
        passwordHash: true,
        appleUserId: true,
        appleRefreshToken: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException(`Usuario con id "${id}" no encontrado`);
    }

    if (user.passwordHash) {
      if (!dto.password) {
        throw new UnauthorizedException(
          'Ingresá tu contraseña actual para confirmar la eliminación',
        );
      }
      const valid = await bcrypt.compare(dto.password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedException('La contraseña actual es incorrecta');
      }
    }

    // 1. Verificar que no tenga saldos pendientes en grupos compartidos con otros miembros activos
    const { blockers } = await this.getDeletionBlockers(id);
    if (blockers.length > 0) {
      throw new BadRequestException(blockers[0].message);
    }

    // 1b. Revocar token de Sign in with Apple si corresponde (Guideline 5.1.1(v))
    if (user.appleRefreshToken && this.appleAuthService) {
      await this.appleAuthService.revokeToken(user.appleRefreshToken);
    }

    await this.prisma.$transaction(async (tx) => {
      // 2. Notificaciones, tokens, logros, uso de escaneos y feedback
      await tx.notification.deleteMany({ where: { userId: id } });
      await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      await tx.userAchievement.deleteMany({ where: { userId: id } });
      await tx.receiptScanUsage.deleteMany({ where: { userId: id } });
      if (tx.voiceParseUsage?.deleteMany) {
        await tx.voiceParseUsage.deleteMany({ where: { userId: id } });
      }
      await tx.appFeedback.deleteMany({ where: { userId: id } });

      // 3. Finanzas personales: desvincular splits de transacciones personales, borrar presupuestos, transacciones y categorías propias
      await tx.expenseSplit.updateMany({
        where: { transaction: { userId: id } },
        data: { transactionId: null },
      });
      await tx.budget.deleteMany({ where: { userId: id } });
      await tx.transaction.deleteMany({ where: { userId: id } });
      await tx.hiddenCategory.deleteMany({ where: { userId: id } });

      // Desvincular gastos grupales que apunten a categorías personalizadas del usuario antes de borrarlas
      await tx.groupExpense.updateMany({
        where: { category: { userId: id } },
        data: { categoryId: null },
      });
      await tx.category.deleteMany({ where: { userId: id } });

      // 4. Gestionar grupos donde el usuario participa o es creador
      const relatedGroups = await tx.group.findMany({
        where: {
          OR: [{ createdById: id }, { members: { some: { userId: id } } }],
        },
        include: {
          members: {
            where: {
              userId: { not: id },
              status: 'ACTIVE',
            },
          },
        },
      });

      for (const group of relatedGroups) {
        if (group.members.length === 0) {
          // Grupo sin otros miembros activos: eliminar gastos, splits, miembros y grupo completo
          const expenses = await tx.groupExpense.findMany({
            where: { groupId: group.id },
          });
          const expenseIds = expenses.map((e) => e.id);
          if (expenseIds.length > 0) {
            await tx.expenseSplit.deleteMany({
              where: { groupExpenseId: { in: expenseIds } },
            });
            await tx.groupExpense.deleteMany({ where: { groupId: group.id } });
          }
          await tx.groupMember.deleteMany({ where: { groupId: group.id } });
          await tx.group.delete({ where: { id: group.id } });
        } else {
          // Grupo compartido con otros miembros activos:
          // Preservar GroupExpense y ExpenseSplit intactos para mantener el historial del grupo.
          const newOwnerId = group.members[0].userId;

          if (group.createdById === id) {
            await tx.group.update({
              where: { id: group.id },
              data: { createdById: newOwnerId },
            });
          }

          const hasOtherAdmin = group.members.some((m) => m.role === 'ADMIN');
          if (!hasOtherAdmin) {
            await tx.groupMember.update({
              where: {
                userId_groupId: {
                  userId: newOwnerId,
                  groupId: group.id,
                },
              },
              data: { role: 'ADMIN' },
            });
          }

          await tx.groupMember.deleteMany({
            where: { groupId: group.id, userId: id },
          });

          // Depurar al usuario eliminado de defaultSplitConfig si estaba referenciado
          const rawSplitCfg = group.defaultSplitConfig as {
            mode?: string;
            participants?: Array<{ userId: string; percentage?: number }>;
          } | null;
          if (
            rawSplitCfg &&
            Array.isArray(rawSplitCfg.participants) &&
            rawSplitCfg.participants.some((p) => p.userId === id)
          ) {
            const remainingParticipants = rawSplitCfg.participants.filter(
              (p) => p.userId !== id,
            );
            const nextConfig:
              Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
              remainingParticipants.length === 0 ||
              rawSplitCfg.mode === 'PERCENTAGE'
                ? Prisma.DbNull
                : {
                    ...rawSplitCfg,
                    participants: remainingParticipants,
                  };
            await tx.group.update({
              where: { id: group.id },
              data: { defaultSplitConfig: nextConfig },
            });
          }
        }
      }

      // Limpiar cualquier membresía pendiente remanente
      await tx.groupMember.deleteMany({ where: { userId: id } });

      // 5. Verificar si el usuario quedó referenciado en el historial de gastos de algún grupo compartido
      const [paidExpensesCount, splitsCount, createdGroupsCount] =
        await Promise.all([
          tx.groupExpense.count({ where: { paidById: id } }),
          tx.expenseSplit.count({ where: { userId: id } }),
          tx.group.count({ where: { createdById: id } }),
        ]);

      if (paidExpensesCount > 0 || splitsCount > 0 || createdGroupsCount > 0) {
        // Anonimizar credenciales y campos personales liberando email y preservando historial grupal
        await tx.user.update({
          where: { id },
          data: {
            email: `deleted_${id}@deleted.finova.local`,
            avatarUrl: null,
            passwordHash: '',
            paymentAlias: null,
            paymentBank: null,
            paymentMethods: [],
            planTier: 'FREE',
            proExpiresAt: null,
            revenueCatAppUserId: null,
            shortcutTokenHash: null,
            appleUserId: null,
            appleRefreshToken: null,
            expoPushToken: null,
            notificationsEnabled: false,
            isDeleted: true,
          },
        });
      } else {
        // Sin historial en grupos compartidos: eliminación física completa
        await tx.user.delete({ where: { id } });
      }
    });

    return { message: 'Cuenta eliminada correctamente' };
  }
}
