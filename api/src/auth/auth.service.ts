import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';

import { PrismaService } from 'src/prisma/prisma.service';
import {
  parseStoredPaymentMethods,
  SAFE_USER_SELECT,
  UsersService,
} from 'src/users/users.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { AppleAuthDto } from './dto/apple-auth.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { MailService } from 'src/mail/mail.service';
import { AppleAuthService } from './apple-auth.service';
import { JwtPayload } from './strategies/jwt.strategy';

// Proyección de usuario segura (sin passwordHash)
const mapSafeUser = (user: {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  regionCode?: string;
  onboardingCompleted?: boolean;
  paymentAlias?: string | null;
  paymentBank?: string | null;
  paymentMethods?: unknown;
  visibleCurrencies?: string[];
  notificationsEnabled?: boolean;
  planTier?: string;
  proExpiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) => ({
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
    Array.isArray(user.visibleCurrencies) && user.visibleCurrencies.length > 0
      ? user.visibleCurrencies
      : ['ARS', 'USD', 'EUR'],
  notificationsEnabled: user.notificationsEnabled ?? true,
  planTier: user.planTier ?? 'FREE',
  proExpiresAt: user.proExpiresAt ?? null,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

@Injectable()
export class AuthService {
  private googleClient: OAuth2Client;

  constructor(
    private prisma: PrismaService,
    private usersService: UsersService,
    private jwtService: JwtService,
    private mailService: MailService,
    @Optional() private appleAuthService?: AppleAuthService,
  ) {
    this.googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
  }

  // ─── Registro ────────────────────────────────────────────────────────────

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    // 1. Verificar que el email no esté en uso
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new ConflictException('Ya existe una cuenta con ese email');
    }

    // 2. Hashear la contraseña (salt rounds = 12 es un buen balance seguridad/velocidad)
    const passwordHash = await bcrypt.hash(dto.password, 12);

    // 3. Crear el usuario en la BD
    const user = await this.prisma.user.create({
      data: {
        name: dto.name.trim(),
        email,
        passwordHash,
      },
      select: SAFE_USER_SELECT,
    });

    // 4. Generar y devolver el JWT junto con el perfil
    return {
      accessToken: this.generateToken(user.id, user.email),
      user,
    };
  }

  // ─── Login ───────────────────────────────────────────────────────────────

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    // 1. Buscar usuario por email (con passwordHash para comparar)
    const user = await this.usersService.findByEmail(email);

    // 2. Verificar credenciales
    // Usamos el mismo mensaje genérico para no revelar si el email existe o no
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    // 3. Devolver token + perfil (sin passwordHash)
    return {
      accessToken: this.generateToken(user.id, user.email),
      user: mapSafeUser(user),
    };
  }

  // ─── Google OAuth ─────────────────────────────────────────────────────────

  async googleAuth(dto: GoogleAuthDto) {
    const allowedAudiences = [
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_IOS_CLIENT_ID,
      process.env.GOOGLE_ANDROID_CLIENT_ID,
    ].filter((id): id is string => Boolean(id));

    if (allowedAudiences.length === 0) {
      throw new UnauthorizedException(
        'Google Sign-In no está configurado en el servidor',
      );
    }

    // 1. Verificar el idToken con Google
    let ticket;
    try {
      ticket = await this.googleClient.verifyIdToken({
        idToken: dto.idToken,
        audience: allowedAudiences,
      });
    } catch {
      throw new UnauthorizedException('Token de Google inválido o expirado');
    }

    const payload = ticket.getPayload();
    if (!payload || !payload.email || !payload.email_verified) {
      throw new UnauthorizedException(
        'No se pudo obtener un email verificado de Google',
      );
    }

    const email: string = payload.email.trim().toLowerCase();
    const name: string = (payload.name || email.split('@')[0]).trim();

    // 2. Buscar o crear el usuario
    let user = await this.usersService.findByEmail(email);

    if (!user) {
      // Usuario nuevo → crear sin passwordHash (acceso solo via Google)
      user = await this.prisma.user.create({
        data: {
          email,
          name,
          avatarUrl:
            typeof payload.picture === 'string' &&
            payload.picture.startsWith('https://')
              ? payload.picture
              : null,
          passwordHash: '', // Vacío: no puede hacer login con contraseña
        },
      });
    }

    return {
      accessToken: this.generateToken(user.id, user.email),
      user: mapSafeUser(user),
    };
  }

  // ─── Sign in with Apple (Guideline 4.8) ──────────────────────────────────

  async appleAuth(dto: AppleAuthDto) {
    if (!this.appleAuthService) {
      throw new UnauthorizedException('Sign in with Apple no está disponible');
    }

    const verified = await this.appleAuthService.verifyIdentityToken(
      dto.identityToken,
    );

    // Intercambio opcional de authorizationCode por refresh_token para revocación futura al eliminar cuenta
    const appleRefreshToken =
      await this.appleAuthService.exchangeAuthorizationCode(
        dto.authorizationCode,
      );

    // 1. Buscar primero por appleUserId (soporta Hide My Email y logins recurrentes sin email)
    let user = await this.prisma.user.findUnique({
      where: { appleUserId: verified.sub },
    });
    if (user?.isDeleted) {
      user = null;
    }

    // Usar exclusivamente el email firmado y verificado por Apple; nunca confiar en dto.email del cliente
    const verifiedEmail =
      verified.email && verified.emailVerified ? verified.email : null;

    // 2. Si no existe por appleUserId, buscar por email verificado y vincular
    if (!user && verifiedEmail) {
      const existingByEmail =
        await this.usersService.findByEmail(verifiedEmail);
      if (existingByEmail) {
        user = await this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            appleUserId: verified.sub,
            ...(appleRefreshToken ? { appleRefreshToken } : {}),
          },
        });
      }
    }

    // 3. Si es usuario nuevo, crear cuenta soportando Hide My Email y fullName opcional
    if (!user) {
      if (!verifiedEmail) {
        throw new UnauthorizedException(
          'No se pudo obtener un email verificado desde Apple',
        );
      }

      const fullNameParts = [
        dto.fullName?.givenName?.trim(),
        dto.fullName?.familyName?.trim(),
      ].filter((p): p is string => Boolean(p));

      const fallbackFromEmail = verified.isPrivateEmail
        ? 'Usuario Apple'
        : verifiedEmail.split('@')[0] || 'Usuario Apple';

      const name =
        fullNameParts.length > 0
          ? fullNameParts.join(' ').slice(0, 50)
          : fallbackFromEmail.slice(0, 50);

      user = await this.prisma.user.create({
        data: {
          email: verifiedEmail,
          name,
          passwordHash: '',
          appleUserId: verified.sub,
          ...(appleRefreshToken ? { appleRefreshToken } : {}),
        },
      });
    } else if (
      appleRefreshToken &&
      user.appleRefreshToken !== appleRefreshToken
    ) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { appleRefreshToken },
      });
    }

    return {
      accessToken: this.generateToken(user.id, user.email),
      user: mapSafeUser(user),
    };
  }

  // ─── Recuperación de contraseña ───────────────────────────────────────────

  private static readonly RESET_CODE_TTL_MS = 15 * 60 * 1000;
  private static readonly RESET_MAX_ATTEMPTS = 5;

  /**
   * Genera un código de 6 dígitos y lo envía por email.
   * Siempre responde igual (exista o no el email) para no revelar qué cuentas existen.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const genericResponse = {
      message:
        'Si el email está registrado, te enviamos un código para restablecer tu contraseña.',
    };

    const user = await this.usersService.findByEmail(
      dto.email.trim().toLowerCase(),
    );
    if (!user) return genericResponse;

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = await bcrypt.hash(code, 10);

    // Un solo código vigente por usuario
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
      this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          codeHash,
          expiresAt: new Date(Date.now() + AuthService.RESET_CODE_TTL_MS),
        },
      }),
    ]);

    void this.mailService.sendPasswordResetCode({
      toEmail: user.email,
      name: user.name,
      code,
    });

    return genericResponse;
  }

  /** Valida el código y establece la nueva contraseña. */
  async resetPassword(dto: ResetPasswordDto) {
    const invalid = () => new BadRequestException('Código inválido o vencido');

    const user = await this.usersService.findByEmail(
      dto.email.trim().toLowerCase(),
    );
    if (!user) throw invalid();

    const token = await this.prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: AuthService.RESET_MAX_ATTEMPTS },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!token) throw invalid();

    const codeValid = await bcrypt.compare(dto.code, token.codeHash);
    if (!codeValid) {
      await this.prisma.passwordResetToken.update({
        where: { id: token.id },
        data: { attempts: { increment: 1 } },
      });
      throw invalid();
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: token.id },
        data: { usedAt: new Date() },
      }),
    ]);

    return { message: 'Contraseña actualizada. Ya podés iniciar sesión.' };
  }

  // ─── Perfil del usuario autenticado ──────────────────────────────────────

  async getMe(userId: string) {
    return this.usersService.findById(userId);
  }

  // ─── Helper privado ──────────────────────────────────────────────────────

  private generateToken(userId: string, email: string): string {
    const payload: JwtPayload = { sub: userId, email };
    return this.jwtService.sign(payload);
  }
}
