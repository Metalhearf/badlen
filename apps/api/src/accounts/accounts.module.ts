import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { AccountsService } from './accounts.service';
import { AccountPerformanceService } from './account-performance.service';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import { AccountsController } from './accounts.controller';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { SnapshotsController } from './snapshots.controller';

@Module({
  imports: [IntegrationsModule],
  controllers: [AccountsController, DashboardController, SnapshotsController],
  providers: [
    AccountsService,
    AccountPerformanceService,
    ValuationService,
    SnapshotsService,
    DashboardService,
  ],
  exports: [ValuationService, AccountsService, SnapshotsService, DashboardService],
})
export class AccountsModule {}
