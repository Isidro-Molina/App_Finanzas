import { Module } from '@nestjs/common';
import { NotificationsModule } from 'src/notifications/notifications.module';
import { BillingModule } from 'src/billing/billing.module';
import { CategoriesService } from './categories.service';
import { TransactionsService } from './transactions.service';
import { BudgetsService } from './budgets.service';
import { ExchangeRatesService } from './exchange-rates.service';
import { ImportService } from './import.service';
import { ReceiptOcrService } from './receipt-ocr.service';
import { VoiceExpenseService } from './voice-expense.service';
import { CategoriesController } from './controllers/categories.controller';
import { TransactionsController } from './controllers/transactions.controller';
import { BudgetsController } from './controllers/budgets.controller';
import { ExchangeRatesController } from './controllers/exchange-rates.controller';

@Module({
  imports: [NotificationsModule, BillingModule],
  controllers: [
    CategoriesController,
    TransactionsController,
    BudgetsController,
    ExchangeRatesController,
  ],
  providers: [
    CategoriesService,
    TransactionsService,
    BudgetsService,
    ExchangeRatesService,
    ImportService,
    ReceiptOcrService,
    VoiceExpenseService,
  ],
  exports: [BudgetsService, TransactionsService, ExchangeRatesService],
})
export class FinancesModule {}
