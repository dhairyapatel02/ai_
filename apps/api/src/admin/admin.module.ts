import { Module } from '@nestjs/common';

import { AdminController } from './admin.controller';
import { OpsMetricsController } from './ops-metrics.controller';

@Module({ controllers: [AdminController, OpsMetricsController] })
export class AdminModule {}
