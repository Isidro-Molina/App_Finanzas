import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { IntegrationsService } from './integrations.service';
import { parseBankEmail } from './parsers/bank-parsers';

describe('IntegrationsService - Atajos iOS y parsers bancarios', () => {
  let service: IntegrationsService;
  let mockPrisma: any;
  let mockBilling: any;
  let mockTransactions: any;
  let mockExchangeRates: any;

  const baseCategories = [
    { id: 'cat-comida', name: 'Comida', type: 'EXPENSE', userId: null },
    { id: 'cat-servicios', name: 'Servicios', type: 'EXPENSE', userId: null },
    { id: 'cat-salidas', name: 'Salidas', type: 'EXPENSE', userId: null },
    { id: 'cat-otros', name: 'Otros', type: 'EXPENSE', userId: null },
    { id: 'cat-sueldo', name: 'Sueldo', type: 'INCOME', userId: null },
  ];

  const validRawToken =
    'sc_1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';

  beforeEach(() => {
    mockPrisma = {
      user: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      category: {
        findMany: jest.fn().mockResolvedValue(baseCategories),
      },
    };
    mockBilling = {
      isProActive: jest.fn().mockReturnValue(false),
      assertCanUseProShortcuts: jest.fn().mockResolvedValue(undefined),
    };
    mockTransactions = {
      create: jest
        .fn()
        .mockImplementation((userId: string, dto: any) =>
          Promise.resolve({ id: 'tx-shortcut-1', userId, ...dto }),
        ),
    };
    mockExchangeRates = {
      getRates: jest.fn().mockResolvedValue({
        rates: [
          {
            rateType: 'TARJETA',
            currency: 'USD',
            buy: 1400,
            sell: 1450,
            label: 'Dólar Tarjeta',
            updatedAt: new Date().toISOString(),
          },
        ],
        source: 'cache',
      }),
    };

    service = new IntegrationsService(
      mockPrisma,
      mockBilling,
      mockTransactions,
      mockExchangeRates,
    );
  });

  describe('Gestión de token (rotar / revocar / autenticar)', () => {
    it('debe generar un token sc_ y guardar únicamente su hash SHA-256 en la BD', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        isDeleted: false,
      });
      mockPrisma.user.update.mockResolvedValue({});

      const res = await service.rotateShortcutToken('user-1');

      expect(res.token.startsWith('sc_')).toBe(true);
      expect(res.token.length).toBeGreaterThan(40);
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { shortcutTokenHash: service.hashToken(res.token) },
      });
    });

    it('debe revocar el token limpiando shortcutTokenHash a null', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        isDeleted: false,
      });
      mockPrisma.user.update.mockResolvedValue({});

      const res = await service.revokeShortcutToken('user-1');
      expect(res).toEqual({ revoked: true });
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { shortcutTokenHash: null },
      });
    });

    it('debe rechazar con 401 si falta el header x-shortcut-token o está revocado', async () => {
      await expect(
        service.authenticateShortcutToken(undefined),
      ).rejects.toThrow(UnauthorizedException);

      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(
        service.authenticateShortcutToken(validRawToken),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Atajo Manual (Gratis)', () => {
    it('debe crear una transacción personal para un usuario Gratis con token válido', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-free',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'FREE',
        proExpiresAt: null,
      });

      const res = await service.handleManualShortcut(validRawToken, {
        amount: '4.500,50',
        description: 'Starbucks café',
      });

      expect(res.source).toBe('shortcut_manual');
      expect(mockBilling.assertCanUseProShortcuts).not.toHaveBeenCalled();
      expect(mockTransactions.create).toHaveBeenCalledWith(
        'user-free',
        expect.objectContaining({
          amount: '4500.50',
          currency: 'ARS',
          type: 'EXPENSE',
          categoryId: 'cat-comida',
          description: 'Starbucks café',
        }),
      );
    });
  });

  describe('Atajos Pro (Apple Pay y Mails bancarios)', () => {
    it('debe rechazar con 403 Apple Pay para un usuario Gratis', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-free',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'FREE',
        proExpiresAt: null,
      });
      mockBilling.assertCanUseProShortcuts.mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_SHORTCUTS_PRO',
          message: 'Solo Pro / Viaje',
        }),
      );

      await expect(
        service.handleApplePayShortcut(validRawToken, {
          amount: '12500',
          merchant: 'Carrefour',
          cardName: 'Visa Galicia',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe registrar compra de Apple Pay en USD convirtiendo a ARS para usuario Pro', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-pro',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'PRO',
        proExpiresAt: null,
      });

      const res = await service.handleApplePayShortcut(validRawToken, {
        amount: 'USD 10.00',
        merchant: 'Apple.com/bill',
        cardName: 'Mastercard',
      });

      expect(res.source).toBe('shortcut_apple_pay');
      expect(mockTransactions.create).toHaveBeenCalledWith(
        'user-pro',
        expect.objectContaining({
          amount: '14500.00',
          currency: 'USD',
          originalAmount: '10.00',
          exchangeRate: '1450.00',
          rateType: 'TARJETA',
          categoryId: 'cat-servicios',
          description: 'Apple.com/bill (Mastercard)',
        }),
      );
    });

    it('debe rechazar con 403 el atajo de mails bancarios para un usuario Gratis', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-free',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'FREE',
        proExpiresAt: null,
      });
      mockBilling.assertCanUseProShortcuts.mockRejectedValueOnce(
        new ForbiddenException({
          code: 'PLAN_LIMIT_SHORTCUTS_PRO',
          message: 'Solo Pro / Viaje',
        }),
      );

      await expect(
        service.handleEmailShortcut(validRawToken, {
          subject: 'Pagaste $ 9.500 en PedidosYa',
          body: 'Tu pago con Mercado Pago fue aprobado.',
          sender: 'info@mercadopago.com',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe parsear mail de Mercado Pago / Galicia con cuotas y crear el gasto para usuario Pro', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-pro',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'PRO',
        proExpiresAt: null,
      });

      const res = await service.handleEmailShortcut(validRawToken, {
        subject: 'Alerta de consumo Visa Banco Galicia',
        body: 'Registramos un consumo en COTO CICSA por $ 45.600,00 en 3 cuotas sin interés.',
        sender: 'alertas@bancogalicia.com.ar',
      });

      expect(res.source).toBe('shortcut_email');
      expect(res.parsed).toEqual(
        expect.objectContaining({
          bank: 'Galicia',
          merchant: 'COTO CICSA',
          amount: 45600,
          currency: 'ARS',
          installments: 3,
          type: 'EXPENSE',
        }),
      );
      expect(mockTransactions.create).toHaveBeenCalledWith(
        'user-pro',
        expect.objectContaining({
          amount: '45600.00',
          categoryId: 'cat-comida',
          description: 'COTO CICSA (3 cuotas) · Galicia',
        }),
      );
    });

    it('debe arrojar BadRequestException si el mail no contiene un monto reconocible', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-pro',
        isDeleted: false,
        shortcutTokenHash: service.hashToken(validRawToken),
        planTier: 'PRO',
        proExpiresAt: null,
      });

      await expect(
        service.handleEmailShortcut(validRawToken, {
          subject: 'Novedades de tu cuenta',
          body: 'Te contamos los nuevos beneficios del mes sin importes.',
          sender: 'newsletter@santander.com.ar',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('parseBankEmail - Cobertura de bancos argentinos', () => {
    it('parsea pagos de Mercado Pago', () => {
      const parsed = parseBankEmail({
        sender: 'no-responder@mercadopago.com',
        subject: 'Pagaste $ 8.450,50 a Farmacity',
        body: 'Tu pago con QR en Farmacity por $ 8.450,50 fue acreditado.',
      });

      expect(parsed).toEqual({
        bank: 'Mercado Pago',
        merchant: 'Farmacity',
        amount: 8450.5,
        currency: 'ARS',
        installments: null,
        type: 'EXPENSE',
      });
    });

    it('parsea consumos en USD de Santander / BBVA', () => {
      const parsed = parseBankEmail({
        sender: 'notificaciones@bbva.com.ar',
        subject: 'Consumo con tu tarjeta Visa',
        body: 'Comercio: OPENAI CHATGPT\nImporte: USD 20.00',
      });

      expect(parsed).toEqual({
        bank: 'BBVA',
        merchant: 'OPENAI CHATGPT',
        amount: 20,
        currency: 'USD',
        installments: null,
        type: 'EXPENSE',
      });
    });

    it('detecta transferencias recibidas como INCOME', () => {
      const parsed = parseBankEmail({
        sender: 'notificaciones@brubank.com',
        subject: 'Recibiste dinero en tu cuenta',
        body: 'Recibiste una transferencia de Juan Perez por $ 50.000,00.',
      });

      expect(parsed?.bank).toBe('Brubank');
      expect(parsed?.amount).toBe(50000);
      expect(parsed?.type).toBe('INCOME');
    });
  });
});
