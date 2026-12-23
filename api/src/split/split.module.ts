import { Module } from '@nestjs/common';
import { GroupsService } from './groups.service';
import { ExpensesService } from './expenses.service';
import { BalanceService } from './balance.service';
import { GroupsController } from './controllers/groups.controller';
import { UsersModule } from 'src/users/users.module';
import { NotificationsModule } from 'src/notifications/notifications.module';
import { FinancesModule } from 'src/finances/finances.module';

@Module({
  imports: [
    UsersModule, // Para buscar usuarios por email al agregar miembros
    NotificationsModule, // Notificaciones in-app
    FinancesModule, // Alertas de límites de presupuesto al registrar gastos grupales
  ],
  controllers: [GroupsController],
  providers: [GroupsService, ExpensesService, BalanceService],
})
export class SplitModule {}
