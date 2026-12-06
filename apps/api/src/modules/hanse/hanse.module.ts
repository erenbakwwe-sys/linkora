import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { SmsService } from '../../common/services/sms.service.js';
import { LeadsModule } from '../leads/leads.module.js';
import { HanseController } from './hanse.controller.js';
import { HanseService } from './hanse.service.js';
import { HanseCalendarService } from './hanse-calendar.service.js';
import { HanseBillingService } from './hanse-billing.service.js';

@Module({
  imports: [LeadsModule],
  controllers: [HanseController],
  providers: [HanseService, HanseCalendarService, HanseBillingService, SmsService, DatabaseService],
  exports: [HanseService],
})
export class HanseModule {}
