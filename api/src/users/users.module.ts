import { Module } from '@nestjs/common';
import { BillingModule } from 'src/billing/billing.module';
import { AppleAuthService } from 'src/auth/apple-auth.service';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { AchievementsService } from './achievements.service';

@Module({
  imports: [BillingModule],
  controllers: [UsersController],
  providers: [UsersService, AchievementsService, AppleAuthService],
  // Exportar UsersService y AppleAuthService para AuthModule sin dependencias circulares
  exports: [UsersService, AppleAuthService],
})
export class UsersModule {}
