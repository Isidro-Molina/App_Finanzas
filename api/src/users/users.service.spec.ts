import {
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UsersService } from './users.service';

describe('UsersService - Perfiles y eliminación segura de cuenta', () => {
  let service: UsersService;
  let mockPrisma: any;
  let mockBilling: any;
  let mockMail: any;

  beforeEach(() => {
    mockPrisma = {
      user: {
        findUnique: jest.fn(),
        delete: jest.fn(),
        update: jest.fn(),
      },
      groupMember: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        update: jest.fn(),
      },
      group: {
        findMany: jest.fn().mockResolvedValue([]),
        delete: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      groupExpense: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      expenseSplit: {
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      notification: { deleteMany: jest.fn() },
      passwordResetToken: { deleteMany: jest.fn() },
      userAchievement: { deleteMany: jest.fn() },
      receiptScanUsage: { deleteMany: jest.fn() },
      appFeedback: {
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
      budget: { deleteMany: jest.fn() },
      transaction: { deleteMany: jest.fn() },
      hiddenCategory: { deleteMany: jest.fn() },
      category: { deleteMany: jest.fn() },
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(mockPrisma)),
    };
    mockBilling = {
      isUserPro: jest.fn().mockResolvedValue(false),
    };
    mockMail = {
      sendAppFeedback: jest.fn().mockResolvedValue(undefined),
    };
    service = new UsersService(mockPrisma, mockBilling, mockMail);
  });

  describe('findPublicProfile - Prevención de IDOR', () => {
    it('debe permitir ver el perfil propio sin consultar grupos compartidos', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Isidro',
        email: 'isidro@finova.com',
        isDeleted: false,
      });

      const profile = await service.findPublicProfile('user-1', 'user-1');

      expect(profile.id).toBe('user-1');
      expect(mockPrisma.groupMember.findFirst).not.toHaveBeenCalled();
    });

    it('debe arrojar ForbiddenException si no comparte ningún grupo activo con el usuario solicitado', async () => {
      mockPrisma.groupMember.findFirst.mockResolvedValue(null);

      await expect(
        service.findPublicProfile('user-1', 'stranger-user'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe retornar datos públicos si comparten un grupo activo', async () => {
      mockPrisma.groupMember.findFirst.mockResolvedValue({
        id: 'membership-1',
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'member-2',
        name: 'Compañero',
        email: 'compa@finova.com',
        isDeleted: false,
      });

      const profile = await service.findPublicProfile('user-1', 'member-2');

      expect(profile.name).toBe('Compañero');
      expect(profile.email).toBe('compa@finova.com');
    });
  });

  describe('changePassword - Protección para cuentas Google', () => {
    it('debe arrojar BadRequestException si la cuenta no tiene passwordHash configurado', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-google',
        passwordHash: '',
        isDeleted: false,
      });

      await expect(
        service.changePassword('user-google', {
          currentPassword: 'any',
          newPassword: 'newpassword123',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('remove - Eliminación de cuenta preservando historial grupal', () => {
    it('debe bloquear la baja con BadRequestException si el usuario tiene deuda pendiente en un grupo compartido', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        isDeleted: false,
      });

      mockPrisma.groupMember.findMany.mockResolvedValue([
        {
          groupId: 'group-1',
          group: {
            id: 'group-1',
            name: 'Viaje a Bariloche',
            members: [{ userId: 'user-2', status: 'ACTIVE' }],
            expenses: [
              {
                paidById: 'user-2',
                splits: [{ userId: 'user-1', amountOwed: 1500, isPaid: false }],
              },
            ],
          },
        },
      ]);

      await expect(
        service.remove('user-1', { confirmation: 'ELIMINAR' }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('debe rechazar la baja si confirmation no es ELIMINAR', async () => {
      await expect(
        service.remove('user-1', { confirmation: 'eliminar' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con UnauthorizedException si el usuario tiene contraseña y no coincide', async () => {
      const hash = await bcrypt.hash('correcta123', 4);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        passwordHash: hash,
        isDeleted: false,
      });

      await expect(
        service.remove('user-1', {
          confirmation: 'ELIMINAR',
          password: 'incorrecta',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('debe permitir la baja a cuentas Google sin passwordHash con confirmation ELIMINAR', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-google',
        passwordHash: '',
        isDeleted: false,
      });
      mockPrisma.group.findMany.mockResolvedValue([]);

      const res = await service.remove('user-google', {
        confirmation: 'ELIMINAR',
      });
      expect(res.message).toBe('Cuenta eliminada correctamente');
      expect(mockPrisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'user-google' },
      });
    });

    it('getDeletionBlockers debe devolver deudas por grupo y hasPassword', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        passwordHash: 'hash',
        isDeleted: false,
      });
      mockPrisma.groupMember.findMany.mockResolvedValue([
        {
          groupId: 'group-1',
          group: {
            id: 'group-1',
            name: 'Asado',
            members: [{ userId: 'user-2', status: 'ACTIVE' }],
            expenses: [
              {
                paidById: 'user-2',
                splits: [{ userId: 'user-1', amountOwed: 500, isPaid: false }],
              },
            ],
          },
        },
      ]);

      const check = await service.getDeletionBlockers('user-1');
      expect(check.canDelete).toBe(false);
      expect(check.hasPassword).toBe(true);
      expect(check.blockers).toHaveLength(1);
      expect(check.blockers[0].groupName).toBe('Asado');
    });

    it('debe reasignar el grupo compartido, NO borrar gastos grupales y anonimizar al usuario si tiene historial en grupos', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        isDeleted: false,
      });

      mockPrisma.group.findMany.mockResolvedValue([
        {
          id: 'group-1',
          createdById: 'user-1',
          members: [
            { userId: 'active-member-2', status: 'ACTIVE', role: 'MEMBER' },
          ],
        },
      ]);
      // Tiene 1 gasto pagado en el grupo compartido
      mockPrisma.groupExpense.count.mockResolvedValue(1);

      await service.remove('user-1', { confirmation: 'ELIMINAR' });

      // Verifica que reasigne a active-member-2
      expect(mockPrisma.group.update).toHaveBeenCalledWith({
        where: { id: 'group-1' },
        data: { createdById: 'active-member-2' },
      });

      // Verifica que promueva a ADMIN
      expect(mockPrisma.groupMember.update).toHaveBeenCalledWith({
        where: {
          userId_groupId: {
            userId: 'active-member-2',
            groupId: 'group-1',
          },
        },
        data: { role: 'ADMIN' },
      });

      // NO debe borrar los gastos del grupo compartido
      expect(mockPrisma.groupExpense.deleteMany).not.toHaveBeenCalled();

      // Debe anonimizar al usuario y limpiar campos personales/plan en lugar de borrarlo fisicamente
      expect(mockPrisma.receiptScanUsage.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(mockPrisma.appFeedback.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          email: 'deleted_user-1@deleted.finova.local',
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
      expect(mockPrisma.user.delete).not.toHaveBeenCalled();
    });

    it('debe eliminar el grupo si no quedan otros miembros activos y eliminar físicamente al usuario si no tiene historial compartido', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        isDeleted: false,
      });

      mockPrisma.group.findMany.mockResolvedValue([
        {
          id: 'group-empty',
          createdById: 'user-1',
          members: [], // Sin otros miembros activos
        },
      ]);
      mockPrisma.groupExpense.findMany.mockResolvedValue([]);
      mockPrisma.groupExpense.count.mockResolvedValue(0);
      mockPrisma.expenseSplit.count.mockResolvedValue(0);
      mockPrisma.group.count.mockResolvedValue(0);

      await service.remove('user-1', { confirmation: 'ELIMINAR' });

      expect(mockPrisma.group.delete).toHaveBeenCalledWith({
        where: { id: 'group-empty' },
      });
      expect(mockPrisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'user-1' },
      });
    });
  });

  describe('onboarding, monedas visibles y datos de cobro', () => {
    it('debe completar onboarding guardando region, banco, alias y monedas por defecto', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        regionCode: 'AR',
        onboardingCompleted: false,
        paymentAlias: null,
        paymentBank: null,
        visibleCurrencies: ['ARS', 'USD', 'EUR'],
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        regionCode: 'AR',
        onboardingCompleted: true,
        paymentBank: 'Mercado Pago',
        paymentAlias: 'isidro.mp',
        visibleCurrencies: ['ARS', 'USD', 'EUR'],
      });

      const res = await service.completeOnboarding('user-1', {
        regionCode: 'AR',
        paymentBank: 'Mercado Pago',
        paymentAlias: 'isidro.mp',
      });

      expect(res.onboardingCompleted).toBe(true);
      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({
            regionCode: 'AR',
            onboardingCompleted: true,
            paymentBank: 'Mercado Pago',
            paymentAlias: 'isidro.mp',
            visibleCurrencies: ['ARS', 'USD', 'EUR'],
            paymentMethods: [
              expect.objectContaining({
                bank: 'Mercado Pago',
                alias: 'isidro.mp',
                isDefault: true,
              }),
            ],
          }),
        }),
      );
    });

    it('debe usar monedas por defecto para LATAM cuando no se especifican en onboarding', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-1',
        regionCode: 'LATAM',
        onboardingCompleted: true,
        visibleCurrencies: ['ARS', 'USD', 'BRL'],
      });

      await service.completeOnboarding('user-1', { regionCode: 'LATAM' });

      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            regionCode: 'LATAM',
            onboardingCompleted: true,
            visibleCurrencies: ['ARS', 'USD', 'BRL'],
          }),
        }),
      );
    });

    it('debe permitir actualizar hasta 3 monedas visibles en plan Gratis', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-1',
        visibleCurrencies: ['ARS', 'USD', 'BRL'],
      });

      const res = await service.update('user-1', {
        visibleCurrencies: ['ARS', 'USD', 'BRL'],
      });

      expect(res.visibleCurrencies).toEqual(['ARS', 'USD', 'BRL']);
    });

    it('debe rechazar con ForbiddenException (PLAN_LIMIT_CURRENCIES) al intentar activar 4 monedas en plan Gratis', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await expect(
        service.update('user-1', {
          visibleCurrencies: ['ARS', 'USD', 'EUR', 'BRL'],
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('debe permitir activar las 4 monedas visibles a usuarios con Plan Pro', async () => {
      mockBilling.isUserPro.mockResolvedValueOnce(true);
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-pro',
        email: 'pro@finova.com',
        name: 'Pro User',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-pro',
        visibleCurrencies: ['ARS', 'USD', 'EUR', 'BRL'],
      });

      const res = await service.update('user-pro', {
        visibleCurrencies: ['ARS', 'USD', 'EUR', 'BRL'],
      });

      expect(res.visibleCurrencies).toEqual(['ARS', 'USD', 'EUR', 'BRL']);
    });

    it('submitFeedback debe guardar en AppFeedback y notificar por MailService', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.appFeedback.create.mockResolvedValue({
        id: 'fb-1',
        message: 'Me gustaría ordenar categorías manualmente',
        platform: 'ios',
        createdAt: new Date(),
      });

      const res = await service.submitFeedback('user-1', {
        message: 'Me gustaría ordenar categorías manualmente',
        platform: 'ios',
      });

      expect(res.id).toBe('fb-1');
      expect(res.status).toBe('received');
      expect(mockPrisma.appFeedback.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            userId: 'user-1',
            message: 'Me gustaría ordenar categorías manualmente',
            platform: 'ios',
          },
        }),
      );
      expect(mockMail.sendAppFeedback).toHaveBeenCalledWith({
        userEmail: 'isidro@finova.com',
        userName: 'Isidro',
        message: 'Me gustaría ordenar categorías manualmente',
        platform: 'ios',
      });
    });

    it('debe guardar multiples cuentas de cobro y sincronizar paymentBank/paymentAlias con la principal', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValue({
        id: 'user-1',
        paymentBank: 'Brubank',
        paymentAlias: 'isidro.bru',
        paymentMethods: [
          {
            id: 'pm-1',
            bank: 'Mercado Pago',
            alias: 'isidro.mp',
            currency: 'ARS',
            isDefault: false,
          },
          {
            id: 'pm-2',
            bank: 'Brubank',
            alias: 'isidro.bru',
            currency: 'USD',
            isDefault: true,
          },
        ],
      });

      await service.update('user-1', {
        paymentMethods: [
          {
            id: 'pm-1',
            bank: 'Mercado Pago',
            alias: 'isidro.mp',
            currency: 'ARS',
            isDefault: false,
          },
          {
            id: 'pm-2',
            bank: 'Brubank',
            alias: 'isidro.bru',
            currency: 'USD',
            isDefault: true,
          },
        ],
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            paymentBank: 'Brubank',
            paymentAlias: 'isidro.bru',
            paymentMethods: [
              {
                id: 'pm-1',
                bank: 'Mercado Pago',
                alias: 'isidro.mp',
                currency: 'ARS',
                isDefault: false,
              },
              {
                id: 'pm-2',
                bank: 'Brubank',
                alias: 'isidro.bru',
                currency: 'USD',
                isDefault: true,
              },
            ],
          }),
        }),
      );
    });

    it('debe permitir actualizar y eliminar avatarUrl del perfil', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        avatarUrl: null,
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const sampleAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
      mockPrisma.user.update.mockResolvedValueOnce({
        id: 'user-1',
        name: 'Isidro',
        email: 'isidro@finova.com',
        avatarUrl: sampleAvatar,
      });

      const updated = await service.update('user-1', {
        avatarUrl: sampleAvatar,
      });

      expect(updated.avatarUrl).toBe(sampleAvatar);
      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({ avatarUrl: sampleAvatar }),
        }),
      );

      mockPrisma.user.update.mockResolvedValueOnce({
        id: 'user-1',
        name: 'Isidro',
        email: 'isidro@finova.com',
        avatarUrl: null,
      });

      const cleared = await service.update('user-1', { avatarUrl: null });
      expect(cleared.avatarUrl).toBeNull();
    });

    it('debe registrar expoPushToken y sincronizar notificationsEnabled en updatePushToken', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'isidro@finova.com',
        name: 'Isidro',
        isDeleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockPrisma.user.update.mockResolvedValueOnce({
        id: 'user-1',
        notificationsEnabled: true,
        expoPushToken: 'ExponentPushToken[token-123]',
      });

      const res = await service.updatePushToken('user-1', {
        expoPushToken: 'ExponentPushToken[token-123]',
        notificationsEnabled: true,
      });

      expect(res).toEqual({
        notificationsEnabled: true,
        hasPushToken: true,
      });
    });

    it('debe revocar el token de Apple al eliminar la cuenta si existe appleRefreshToken', async () => {
      const mockAppleAuth = { revokeToken: jest.fn().mockResolvedValue(true) };
      (service as any).appleAuthService = mockAppleAuth;

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-apple',
        isDeleted: false,
        passwordHash: '',
        appleUserId: 'apple-sub-1',
        appleRefreshToken: 'apple-rt-secret',
      });
      mockPrisma.groupMember.findMany.mockResolvedValue([]);
      mockPrisma.group.findMany.mockResolvedValue([]);
      mockPrisma.groupExpense.count.mockResolvedValue(0);
      mockPrisma.expenseSplit.count.mockResolvedValue(0);
      mockPrisma.group.count.mockResolvedValue(0);

      await service.remove('user-apple', { confirmation: 'ELIMINAR' });

      expect(mockAppleAuth.revokeToken).toHaveBeenCalledWith('apple-rt-secret');
    });
  });
});
