import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/services/database.service.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { TelephonyController, TelnyxWebhookController } from './telephony.controller.js';
import { TelephonySipService } from './telephony-sip.service.js';
import { TelephonyShopService } from './telephony-shop.service.js';

@Module({
  imports: [IntegrationsModule],
  controllers: [TelephonyController, TelnyxWebhookController],
  providers: [TelephonyShopService, TelephonySipService, DatabaseService],
  exports: [TelephonyShopService, TelephonySipService],
})
export class TelephonyModule {}
