import { Module } from '@nestjs/common';
import { BillingModule } from 'src/billing/billing.module';
import { FinancesModule } from 'src/finances/finances.module';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';

@Module({
  imports: [BillingModule, FinancesModule],
  controllers: [IntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
