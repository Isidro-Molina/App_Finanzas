import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { AppleAuthDto } from './dto/apple-auth.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * POST /api/v1/auth/register
   * Crea una cuenta nueva y devuelve un JWT listo para usar.
   * Body: { name, email, password }
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  /**
   * POST /api/v1/auth/login
   * Autentica al usuario y devuelve un JWT.
   * Body: { email, password }
   * Responde 200 (no 201) porque no crea un recurso nuevo.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  /**
   * POST /api/v1/auth/google
   * Autentica con Google OAuth. Recibe el idToken del cliente,
   * lo verifica con Google, y devuelve un JWT de la app.
   * Body: { idToken: string }
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('google')
  @HttpCode(HttpStatus.OK)
  googleAuth(@Body() dto: GoogleAuthDto) {
    return this.authService.googleAuth(dto);
  }

  /**
   * POST /api/v1/auth/apple
   * Autentica con Sign in with Apple (Guideline 4.8).
   * Verifica el identityToken contra JWKS de Apple y devuelve un JWT de la app.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('apple')
  @HttpCode(HttpStatus.OK)
  appleAuth(@Body() dto: AppleAuthDto) {
    return this.authService.appleAuth(dto);
  }

  /**
   * POST /api/v1/auth/forgot-password
   * Envía un código de 6 dígitos al email (si existe la cuenta).
   * Body: { email }
   */
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  /**
   * POST /api/v1/auth/reset-password
   * Valida el código y cambia la contraseña.
   * Body: { email, code, newPassword }
   */
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  /**
   * GET /api/v1/auth/me
   * Devuelve el perfil del usuario autenticado.
   * Requiere: Authorization: Bearer <token>
   */
  @UseGuards(JwtAuthGuard)
  @Get('me')
  getMe(@Request() req: { user: { userId: string; email: string } }) {
    return this.authService.getMe(req.user.userId);
  }
}
