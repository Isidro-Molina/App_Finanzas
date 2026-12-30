import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { AchievementsService } from './achievements.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { UpdatePushTokenDto } from './dto/update-push-token.dto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { Throttle } from '@nestjs/throttler';

/**
 * UsersController — Gestión del perfil de usuario.
 *
 * Todos los endpoints requieren JWT (usuario autenticado).
 *
 * Rutas:
 *   GET    /api/v1/users/:id   → Ver perfil de un usuario
 *   PATCH  /api/v1/users/me    → Editar el perfil propio
 *   DELETE /api/v1/users/me    → Eliminar cuenta propia
 */
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly achievementsService: AchievementsService,
  ) {}

  @Get('me/achievements')
  getAchievements(@Request() req: { user: { userId: string } }) {
    return this.achievementsService.getAchievements(req.user.userId);
  }

  @Get('me/deletion-check')
  getDeletionCheck(@Request() req: { user: { userId: string } }) {
    return this.usersService.getDeletionBlockers(req.user.userId);
  }

  @Get(':id')
  findOne(
    @Request() req: { user: { userId: string } },
    @Param('id') id: string,
  ) {
    return this.usersService.findPublicProfile(req.user.userId, id);
  }

  /**
   * PATCH /api/v1/users/me
   * El usuario solo puede editar su propio perfil.
   * El id se extrae del JWT, no del URL → imposible editar a otro usuario.
   */
  @Patch('me')
  update(
    @Request() req: { user: { userId: string } },
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(req.user.userId, dto);
  }

  /**
   * PATCH /api/v1/users/me/onboarding
   * Guarda la configuración inicial de región, cobro y monedas visibles.
   */
  @Patch('me/onboarding')
  completeOnboarding(
    @Request() req: { user: { userId: string } },
    @Body() dto: CompleteOnboardingDto,
  ) {
    return this.usersService.completeOnboarding(req.user.userId, dto);
  }

  /**
   * PATCH /api/v1/users/me/push-token
   * Registra o elimina el expoPushToken del dispositivo y sincroniza la preferencia de push.
   */
  @Patch('me/push-token')
  updatePushToken(
    @Request() req: { user: { userId: string } },
    @Body() dto: UpdatePushTokenDto,
  ) {
    return this.usersService.updatePushToken(req.user.userId, dto);
  }

  /**
   * PATCH /api/v1/users/me/password
   * Cambia la contraseña del usuario autenticado.
   * Requiere la contraseña actual para confirmar la identidad.
   */
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Patch('me/password')
  changePassword(
    @Request() req: { user: { userId: string } },
    @Body() dto: ChangePasswordDto,
  ) {
    return this.usersService.changePassword(req.user.userId, dto);
  }

  /**
   * POST /api/v1/users/me/feedback
   * Guarda sugerencias del usuario desde el Sentiment Gate y notifica a soporte.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('me/feedback')
  submitFeedback(
    @Request() req: { user: { userId: string } },
    @Body() dto: CreateFeedbackDto,
  ) {
    return this.usersService.submitFeedback(req.user.userId, dto);
  }

  /**
   * DELETE /api/v1/users/me
   * El usuario solo puede eliminar su propia cuenta.
   */
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Delete('me')
  remove(
    @Request() req: { user: { userId: string } },
    @Body() dto: DeleteAccountDto,
  ) {
    return this.usersService.remove(req.user.userId, dto);
  }
}
