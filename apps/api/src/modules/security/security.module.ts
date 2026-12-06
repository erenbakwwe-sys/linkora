import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SecurityController } from './security.controller.js';
import { SecurityService } from './security.service.js';

@Module({
  controllers: [SecurityController],
  providers: [SecurityService, DatabaseService, AuditService],
  exports: [SecurityService],
})
export class SecurityModule {}
