import { Module } from '@nestjs/common';
import { MarketplaceService } from './marketplace.service.js';
import { MarketplaceController } from './marketplace.controller.js';
import { WebhooksController, VipCallWebhookController } from './webhooks.controller.js';
import { PricingEngineService } from './pricing-engine.service.js';
import { WalletLedgerService } from './wallet-ledger.service.js';
import { ConnectorsService } from './connectors.service.js';
import { VipCallDeliveryService } from './vipcall-delivery.service.js';
import { LeadnodesDeliveryService } from './leadnodes-delivery.service.js';
import { DatabaseService } from '../../common/services/database.service.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';

@Module({
  imports: [IntegrationsModule],
  controllers: [MarketplaceController, WebhooksController, VipCallWebhookController],
  providers: [
    MarketplaceService,
    PricingEngineService,
    WalletLedgerService,
    ConnectorsService,
    VipCallDeliveryService,
    LeadnodesDeliveryService,
    DatabaseService,
  ],
  exports: [MarketplaceService, PricingEngineService, WalletLedgerService, ConnectorsService, VipCallDeliveryService, LeadnodesDeliveryService],
})
export class MarketplaceModule {}
