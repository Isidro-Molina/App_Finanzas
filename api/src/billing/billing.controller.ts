import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { BillingService } from './billing.service';
import { SyncBillingDto } from './dto/sync-billing.dto';
import type { RevenueCatWebhookPayload } from './dto/revenuecat-webhook.dto';

@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @UseGuards(JwtAuthGuard)
  @Get('status')
  getStatus(@Request() req: { user: { userId: string } }) {
    return this.billingService.getStatus(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  sync(
    @Request() req: { user: { userId: string } },
    @Body() dto: SyncBillingDto,
  ) {
    return this.billingService.syncSubscription(req.user.userId, dto);
  }

  @Post('webhooks/revenuecat')
  @HttpCode(HttpStatus.OK)
  @UsePipes(
    new ValidationPipe({
      whitelist: false,
      forbidNonWhitelisted: false,
      transform: true,
    }),
  )
  revenueCatWebhook(
    @Headers('authorization') authorization: string | undefined,
    @Body() payload: RevenueCatWebhookPayload,
  ) {
    return this.billingService.handleRevenueCatWebhook(authorization, payload);
  }
}
