import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { IntegrationsService } from './integrations.service';
import {
  ApplePayShortcutDto,
  EmailShortcutDto,
  ManualShortcutDto,
} from './dto/shortcuts.dto';

@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  /** GET /api/v1/integrations/shortcut-token/status */
  @UseGuards(JwtAuthGuard)
  @Get('shortcut-token/status')
  getTokenStatus(@Request() req: { user: { userId: string } }) {
    return this.integrationsService.getShortcutTokenStatus(req.user.userId);
  }

  /** POST /api/v1/integrations/shortcut-token/rotate */
  @UseGuards(JwtAuthGuard)
  @Post('shortcut-token/rotate')
  rotateToken(@Request() req: { user: { userId: string } }) {
    return this.integrationsService.rotateShortcutToken(req.user.userId);
  }

  /** DELETE /api/v1/integrations/shortcut-token */
  @UseGuards(JwtAuthGuard)
  @Delete('shortcut-token')
  revokeToken(@Request() req: { user: { userId: string } }) {
    return this.integrationsService.revokeShortcutToken(req.user.userId);
  }

  /** POST /api/v1/integrations/shortcuts/manual (Gratis + Pro) */
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('shortcuts/manual')
  manualShortcut(
    @Headers('x-shortcut-token') token: string | undefined,
    @Body() dto: ManualShortcutDto,
  ) {
    return this.integrationsService.handleManualShortcut(token, dto);
  }

  /** POST /api/v1/integrations/shortcuts/apple-pay (Pro / Plan Viaje) */
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('shortcuts/apple-pay')
  applePayShortcut(
    @Headers('x-shortcut-token') token: string | undefined,
    @Body() dto: ApplePayShortcutDto,
  ) {
    return this.integrationsService.handleApplePayShortcut(token, dto);
  }

  /** POST /api/v1/integrations/shortcuts/email (Pro / Plan Viaje) */
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('shortcuts/email')
  emailShortcut(
    @Headers('x-shortcut-token') token: string | undefined,
    @Body() dto: EmailShortcutDto,
  ) {
    return this.integrationsService.handleEmailShortcut(token, dto);
  }
}
