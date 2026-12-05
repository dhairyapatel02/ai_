import { Module } from '@nestjs/common';

import { MaintenanceProcessor, MaintenanceScheduler } from './maintenance.processor';
import { RetentionService } from './retention.service';

/** `maintenance` queue consumer + daily retention scheduler (worker, or API with RUN_WORKER_IN_API). */
@Module({
  providers: [RetentionService, MaintenanceProcessor, MaintenanceScheduler],
  exports: [RetentionService],
})
export class MaintenanceWorkerModule {}
