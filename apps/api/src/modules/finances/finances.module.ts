import { Module } from '@nestjs/common';
import { FinancesService } from './finances.service.js';
import { TelephonyModule } from '../telephony/telephony.module.js';
import { FinancesController } from './finances.controller.js';
import { DatabaseService } from '../../common/services/database.service.js';
import { TelegramService } from '../../common/services/telegram.service.js';

@Module({
  imports: [TelephonyModule],
  controllers: [FinancesController],
  providers: [FinancesService, DatabaseService, TelegramService],
  exports: [FinancesService],
})
export class FinancesModule {}
