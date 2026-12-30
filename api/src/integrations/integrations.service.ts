import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from 'src/prisma/prisma.service';
import { BillingService } from 'src/billing/billing.service';
import { TransactionsService } from 'src/finances/transactions.service';
import { ExchangeRatesService } from 'src/finances/exchange-rates.service';
import {
  MatchableCategory,
  matchCategoryForText,
  parseLocalizedAmount,
  sanitizeTextField,
} from 'src/finances/utils/category-matcher.util';
import {
  ApplePayShortcutDto,
  EmailShortcutDto,
  ManualShortcutDto,
} from './dto/shortcuts.dto';
import { parseBankEmail } from './parsers/bank-parsers';

const SHORTCUT_TOKEN_PREFIX = 'sc_';

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billingService: BillingService,
    private readonly transactionsService: TransactionsService,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  // ─── Gestión de Token por Usuario (JWT) ─────────────────────────────────────

  async getShortcutTokenStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        isDeleted: true,
        shortcutTokenHash: true,
        planTier: true,
        proExpiresAt: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return {
      hasToken: Boolean(user.shortcutTokenHash),
      isPro: this.billingService.isProActive(user),
    };
  }

  async rotateShortcutToken(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isDeleted: true },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const rawToken = `${SHORTCUT_TOKEN_PREFIX}${randomBytes(32).toString('hex')}`;
    const tokenHash = this.hashToken(rawToken);

    await this.prisma.user.update({
      where: { id: userId },
      data: { shortcutTokenHash: tokenHash },
    });

    return {
      token: rawToken,
      createdAt: new Date().toISOString(),
    };
  }

  async revokeShortcutToken(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isDeleted: true },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Usuario no encontrado');
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { shortcutTokenHash: null },
    });

    return { revoked: true };
  }

  // ─── Autenticación por x-shortcut-token ─────────────────────────────────────

  async authenticateShortcutToken(rawToken?: string) {
    const token = rawToken?.trim();
    if (
      !token ||
      !token.startsWith(SHORTCUT_TOKEN_PREFIX) ||
      token.length < 24
    ) {
      throw new UnauthorizedException(
        'Token de Atajo inválido o faltante (header x-shortcut-token)',
      );
    }

    const candidateHash = this.hashToken(token);
    const user = await this.prisma.user.findUnique({
      where: { shortcutTokenHash: candidateHash },
      select: {
        id: true,
        isDeleted: true,
        shortcutTokenHash: true,
        planTier: true,
        proExpiresAt: true,
      },
    });

    if (!user || user.isDeleted || !user.shortcutTokenHash) {
      throw new UnauthorizedException('Token de Atajo inválido o revocado');
    }

    const storedBuf = Buffer.from(user.shortcutTokenHash, 'hex');
    const candidateBuf = Buffer.from(candidateHash, 'hex');
    if (
      storedBuf.length !== candidateBuf.length ||
      !timingSafeEqual(storedBuf, candidateBuf)
    ) {
      throw new UnauthorizedException('Token de Atajo inválido o revocado');
    }

    return user;
  }

  // ─── Atajo Manual (Gratis + Pro) ────────────────────────────────────────────

  async handleManualShortcut(
    rawToken: string | undefined,
    dto: ManualShortcutDto,
  ) {
    const user = await this.authenticateShortcutToken(rawToken);

    const parsedAmount = parseLocalizedAmount(dto.amount);
    if (parsedAmount === null || Math.abs(parsedAmount) <= 0) {
      throw new BadRequestException('El monto debe ser un número mayor a cero');
    }

    const type: TransactionType = dto.type ?? 'EXPENSE';
    const description =
      sanitizeTextField(dto.description || '', 200) ||
      'Movimiento desde Atajo iOS';
    const currency = (
      dto.currency || this.inferCurrencyFromRaw(dto.amount)
    ).toUpperCase();

    const categoryId = await this.resolveCategoryId(
      user.id,
      description,
      type,
      dto.categoryName,
    );

    const converted = await this.buildCurrencyFields(
      Math.abs(parsedAmount),
      currency,
    );

    const transaction = await this.transactionsService.create(user.id, {
      amount: converted.amountArs,
      currency: converted.currency,
      originalAmount: converted.originalAmount,
      exchangeRate: converted.exchangeRate,
      rateType: converted.rateType,
      type,
      categoryId,
      description,
      date: dto.date,
    });

    return {
      source: 'shortcut_manual',
      transaction,
    };
  }

  // ─── Atajo Apple Pay (Pro / Plan Viaje) ─────────────────────────────────────

  async handleApplePayShortcut(
    rawToken: string | undefined,
    dto: ApplePayShortcutDto,
  ) {
    const user = await this.authenticateShortcutToken(rawToken);
    await this.billingService.assertCanUseProShortcuts(user.id);

    const parsedAmount = parseLocalizedAmount(dto.amount);
    if (parsedAmount === null || Math.abs(parsedAmount) <= 0) {
      throw new BadRequestException('El monto de Apple Pay es inválido');
    }

    const merchant = sanitizeTextField(dto.merchant, 140) || 'Compra Apple Pay';
    const cardName = dto.cardName ? sanitizeTextField(dto.cardName, 40) : null;
    const description = cardName
      ? sanitizeTextField(`${merchant} (${cardName})`, 200)
      : merchant;

    const currency = (
      dto.currency || this.inferCurrencyFromRaw(dto.amount)
    ).toUpperCase();

    const categoryId = await this.resolveCategoryId(
      user.id,
      merchant,
      'EXPENSE',
    );

    const converted = await this.buildCurrencyFields(
      Math.abs(parsedAmount),
      currency,
    );

    const transaction = await this.transactionsService.create(user.id, {
      amount: converted.amountArs,
      currency: converted.currency,
      originalAmount: converted.originalAmount,
      exchangeRate: converted.exchangeRate,
      rateType: converted.rateType,
      type: 'EXPENSE',
      categoryId,
      description,
      date: dto.date,
    });

    return {
      source: 'shortcut_apple_pay',
      merchant,
      cardName,
      transaction,
    };
  }

  // ─── Atajo Mails Bancarios (Pro / Plan Viaje) ───────────────────────────────

  async handleEmailShortcut(
    rawToken: string | undefined,
    dto: EmailShortcutDto,
  ) {
    const user = await this.authenticateShortcutToken(rawToken);
    await this.billingService.assertCanUseProShortcuts(user.id);

    const parsed = parseBankEmail({
      subject: dto.subject,
      body: dto.body,
      sender: dto.sender,
    });

    if (!parsed) {
      throw new BadRequestException(
        'No se pudo detectar un monto válido en el correo bancario recibido',
      );
    }

    const installmentsSuffix = parsed.installments
      ? ` (${parsed.installments} cuotas)`
      : '';
    const bankSuffix =
      parsed.bank && parsed.bank !== 'Banco' ? ` · ${parsed.bank}` : '';
    const description = sanitizeTextField(
      `${parsed.merchant}${installmentsSuffix}${bankSuffix}`,
      200,
    );

    const categoryId = await this.resolveCategoryId(
      user.id,
      `${parsed.merchant} ${dto.subject}`,
      parsed.type,
    );

    const converted = await this.buildCurrencyFields(
      parsed.amount,
      parsed.currency,
    );

    const transaction = await this.transactionsService.create(user.id, {
      amount: converted.amountArs,
      currency: converted.currency,
      originalAmount: converted.originalAmount,
      exchangeRate: converted.exchangeRate,
      rateType: converted.rateType,
      type: parsed.type,
      categoryId,
      description,
      date: dto.date,
    });

    return {
      source: 'shortcut_email',
      parsed,
      transaction,
    };
  }

  // ─── Helpers privados ───────────────────────────────────────────────────────

  private async resolveCategoryId(
    userId: string,
    text: string,
    type: TransactionType,
    explicitHint?: string,
  ): Promise<string> {
    const categories: MatchableCategory[] = await this.prisma.category.findMany(
      {
        where: {
          isDeleted: false,
          type,
          OR: [{ userId: null }, { userId }],
        },
        select: { id: true, name: true, type: true, userId: true },
      },
    );

    const matched = matchCategoryForText(text, type, categories, explicitHint);
    if (!matched) {
      throw new BadRequestException(
        'No se encontró una categoría disponible para registrar el movimiento',
      );
    }
    return matched.id;
  }

  private inferCurrencyFromRaw(raw: string): string {
    const upper = (raw || '').toUpperCase();
    if (
      upper.includes('USD') ||
      upper.includes('US$') ||
      upper.includes('U$S')
    ) {
      return 'USD';
    }
    if (upper.includes('EUR') || upper.includes('€')) return 'EUR';
    if (upper.includes('BRL') || upper.includes('R$')) return 'BRL';
    return 'ARS';
  }

  private async buildCurrencyFields(amount: number, currency: string) {
    const clean = +Math.abs(amount).toFixed(2);
    if (currency === 'ARS') {
      return {
        amountArs: clean.toFixed(2),
        currency: 'ARS',
        originalAmount: null as string | null,
        exchangeRate: null as string | null,
        rateType: null as string | null,
      };
    }

    let rateValue: number | null = null;
    let rateType: string = currency === 'USD' ? 'TARJETA' : currency;

    try {
      const { rates } = await this.exchangeRatesService.getRates();
      const match =
        currency === 'USD'
          ? (rates.find((r) => r.rateType === 'TARJETA') ??
            rates.find((r) => r.currency === 'USD'))
          : rates.find((r) => r.currency === currency);
      if (match && Number.isFinite(match.sell) && match.sell > 0) {
        rateValue = match.sell;
        rateType = match.rateType;
      }
    } catch {
      // Se lanzará error explícito debajo para evitar registrar 1:1 erróneamente
    }

    if (rateValue === null) {
      throw new ServiceUnavailableException(
        `No se pudo obtener una cotización vigente para ${currency}. Intentá nuevamente en unos instantes.`,
      );
    }

    const amountArs = +(clean * rateValue).toFixed(2);
    if (!Number.isFinite(amountArs) || amountArs > 9999999999.99) {
      throw new BadRequestException(
        'El monto convertido a ARS supera el máximo permitido (9.999.999.999,99).',
      );
    }
    return {
      amountArs: amountArs.toFixed(2),
      currency,
      originalAmount: clean.toFixed(2),
      exchangeRate: rateValue.toFixed(2),
      rateType,
    };
  }
}
