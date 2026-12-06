import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { LeadsModule } from '../leads/leads.module.js';
import { HanseController } from './hanse.controller.js';
import { HanseService } from './hanse.service.js';

@Module({
  imports: [LeadsModule],
  controllers: [HanseController],
  providers: [HanseService, DatabaseService],
  exports: [HanseService],
})
export class HanseModule {}
