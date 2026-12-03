import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { IntegrationsController } from './integrations.controller.js';
import { TenantIntegrationsService } from './tenant-integrations.service.js';

@Module({
  controllers: [IntegrationsController],
  providers: [TenantIntegrationsService, DatabaseService],
  exports: [TenantIntegrationsService],
})
export class IntegrationsModule {}
