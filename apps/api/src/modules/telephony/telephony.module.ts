import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { TelephonyController } from './telephony.controller.js';
import { TelephonyShopService } from './telephony-shop.service.js';

@Module({
  imports: [IntegrationsModule],
  controllers: [TelephonyController],
  providers: [TelephonyShopService, DatabaseService],
  exports: [TelephonyShopService],
})
export class TelephonyModule {}
