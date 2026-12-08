import { Controller, Get, Post, Put, Body, Param, Query, Headers, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/guards/user.decorator.js';
import { getGitasisWebhookTokens, matchesAny } from '../../common/security/secrets.js';
import { MarketplaceService } from './marketplace.service.js';
import { PricingEngineService } from './pricing-engine.service.js';
import { WalletLedgerService } from './wallet-ledger.service.js';
import { ConnectorsService } from './connectors.service.js';
import { VipCallDeliveryService } from './vipcall-delivery.service.js';
import { LeadnodesDeliveryService } from './leadnodes-delivery.service.js';
import { TenantIntegrationsService } from '../integrations/tenant-integrations.service.js';
import { PlatformAdminGuard, Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { CurrentUser } from '../../common/guards/user.decorator.js';

/** Never expose buyer signing secrets / API keys to the browser. */
function redactBuyer<T extends { signingSecret?: string }>(buyer: T): T {
  if (!buyer || !buyer.signingSecret) return buyer;
  return { ...buyer, signingSecret: `${buyer.signingSecret.slice(0, 8)}…` };
}

@ApiTags('Marketplace, Buyers & Ping-Post')
@Controller('marketplace')
export class MarketplaceController {
  constructor(
    private readonly marketplaceService: MarketplaceService,
    private readonly pricingEngine: PricingEngineService,
    private readonly walletLedger: WalletLedgerService,
    private readonly connectors: ConnectorsService,
    private readonly vipcall: VipCallDeliveryService,
    private readonly leadnodes: LeadnodesDeliveryService,
    private readonly integrations: TenantIntegrationsService,
  ) {}

  @Get('aroundhome/leads/:id/preview')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')
  @ApiOperation({ summary: 'Prüft, ob ein Lead vollständig für Aroundhome (VIP Call) ist – ohne zu senden' })
  aroundhomePreview(@Param('id') id: string, @CurrentTenant() tenantId: string) {
    return this.vipcall.preview(tenantId, id);
  }

  @Post('aroundhome/leads/:id/send')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')
  @ApiOperation({ summary: 'Sendet einen Lead an Aroundhome (VIP Call API)' })
  aroundhomeSend(
    @Param('id') id: string,
    @Body() body: { force?: boolean },
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.vipcall.deliver(tenantId, id, { force: body?.force === true, actorId: user?.id });
  }

  @Get('delivery-mode')
  @ApiOperation({ summary: 'Sendet die Firma selbst an Abnehmer oder über die Plattform?' })
  deliveryMode(@CurrentTenant() tenantId: string) {
    return this.integrations.deliveryMode(tenantId);
  }

  @Get('leadnodes/lead-types')
  @ApiOperation({ summary: 'Projekte, für die ein Leadnodes-Lead-Typ hinterlegt ist (Slug -> Lead-Typ-ID)' })
  async leadnodesTypes(@CurrentTenant() tenantId: string) {
    if ((await this.integrations.deliveryMode(tenantId)).viaPlatform) return { leadTypes: {}, configured: false, dailyCaps: {}, viaPlatform: true };
    const creds = await this.leadnodes.credentials(tenantId);
    if (!creds) return { leadTypes: {}, configured: false, dailyCaps: {} };
    return { leadTypes: creds.leadTypes, configured: true, dailyCaps: creds.dailyCaps, source: creds.source };
  }

  @Get('leadnodes/check')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Leadnodes-Zugang prüfen: Lead-Typen mit unserem Token abrufen' })
  leadnodesCheck(@CurrentTenant() tenantId: string) {
    return this.leadnodes.checkAccess(tenantId);
  }

  @Post('leadnodes/test-lead')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  @ApiOperation({ summary: 'Technischen PV-Test-Lead an Leadnodes senden (eigene Testnummer/-E-Mail)' })
  leadnodesTestLead(@Body() body: { phone?: string; email?: string; companyName?: string }, @CurrentTenant() tenantId: string) {
    return this.leadnodes.sendTestLead(tenantId, body || {});
  }

  @Get('leadnodes/leads/:id/preview')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')
  @ApiOperation({ summary: 'Prüft, ob ein Lead vollständig für Leadnodes ist – ohne zu senden' })
  leadnodesPreview(@Param('id') id: string, @CurrentTenant() tenantId: string) {
    return this.leadnodes.preview(tenantId, id);
  }

  @Post('leadnodes/leads/:id/send')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')
  @ApiOperation({ summary: 'Sendet einen Lead an Leadnodes (Lead-Typ je Projekt, Photovoltaik = 668)' })
  leadnodesSend(
    @Param('id') id: string,
    @Body() body: { force?: boolean },
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.leadnodes.deliver(tenantId, id, { force: body?.force === true, actorId: user?.id });
  }

  @Get('buyers')
  @ApiOperation({ summary: 'List all buyer partner companies with caps, criteria, and return rates' })
  async getBuyers(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    await this.marketplaceService.refreshBuyers(tId);
    if ((await this.integrations.deliveryMode(tId)).viaPlatform) return [];
    const buyers: any[] = this.marketplaceService.getBuyers(tId).map(redactBuyer);
    // Companies with their own access see the built-in buyers as well (without any key)
    const ids = new Set(buyers.map((b) => b.id));
    const ownVip = await this.integrations.vipcall(tId);
    if (ownVip?.source === 'own' && !ids.has('buyer-aroundhome')) {
      buyers.push({ id: 'buyer-aroundhome', name: 'Aroundhome (eigener VIP-Call-Zugang)', isActive: true, ownAccess: true });
    }
    const ownLn = await this.integrations.leadnodes(tId);
    if (ownLn?.source === 'own' && !ids.has('buyer-leadnodes')) {
      buyers.push({ id: 'buyer-leadnodes', name: 'Leadnodes (eigener Zugang)', isActive: true, ownAccess: true });
    }
    return buyers;
  }

  @Get('buyers/:id')
  @ApiOperation({ summary: 'Get buyer details' })
  async getBuyer(@Param('id') id: string, @CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    await this.marketplaceService.refreshBuyers(tId);
    return redactBuyer(this.marketplaceService.getBuyer(tId, id));
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Post('buyers')
  @ApiOperation({ summary: 'Create a new partner company / lead buyer (e.g. Aroundhome GmbH)' })
  async createBuyer(
    @Body()
    body: {
      name: string;
      companyIdentifier?: string;
      postEndpoint?: string;
      pingEndpoint?: string;
      signingSecret?: string;
      dailyCap?: number;
      monthlyCap?: number;
      projects?: string[];
    },
    @CurrentTenant() tenantId?: string
  ) {
    const tId = tenantId;
    return redactBuyer(await this.marketplaceService.createBuyer(tId, body));
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Put('buyers/:id')
  @ApiOperation({ summary: 'Update a partner company / lead buyer settings' })
  async updateBuyer(
    @Param('id') id: string,
    @Body() body: any,
    @CurrentTenant() tenantId?: string
  ) {
    const tId = tenantId;
    await this.marketplaceService.refreshBuyers(tId);
    return redactBuyer(await this.marketplaceService.updateBuyer(tId, id, body));
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post('deliver')
  @ApiOperation({ summary: 'Deliver a lead directly to a partner/buyer (e.g. Aroundhome GmbH)' })
  async deliverLead(
    @Body()
    body: {
      leadId?: string;
      lead?: any;
      buyerId?: string;
      answers?: any[];
      audioFileName?: string;
      customPayload?: Record<string, any>;
    },
    @CurrentTenant() tenantId?: string
  ) {
    const tId = tenantId;
    const effectiveLeadId = body.leadId || body.lead?.id || `lead-${Date.now()}`;
    const payload = {
      ...(body.customPayload || {}),
      ...(body.lead || {}),
      answers: body.answers || body.lead?.answers,
      audioFileName: body.audioFileName || body.lead?.audioFileName,
    };

    return this.marketplaceService.deliverLeadDirectly({
      tenantId: tId,
      leadId: effectiveLeadId,
      buyerId: body.buyerId,
      customPayload: payload,
    });
  }

  @UseGuards(PlatformAdminGuard)

  @Post(['callbacks/partner', 'callbacks/:partnerSlug'])
  @ApiOperation({ summary: 'Inbound Webhook Callback: Partner reports back lead status (SOLD, REJECTED, ACCEPTED, etc.)' })
  async partnerCallback(
    @Body() body: any,
    @Param('partnerSlug') partnerSlug?: string
  ) {
    if (partnerSlug === 'gitasis') {
      return this.marketplaceService.processGitasisWebhook(body);
    }
    return this.marketplaceService.processPartnerCallback({
      ...body,
      partnerName: partnerSlug || body.partner || body.partnerName || 'Aroundhome GmbH',
    });
  }

  @UseGuards(PlatformAdminGuard)

  @Post('callbacks/gitasis')
  @ApiOperation({ summary: 'Gitasis (gitasis.com) Inbound Webhook for Appointments, Won, and Rejected Leads' })
  async gitasisCallback(
    @Body() body: any,
    @Query('token') queryToken?: string,
    @Headers('X-API-KEY') headerToken?: string
  ) {
    return this.marketplaceService.processGitasisWebhook(body, queryToken, headerToken);
  }

  @Get('callbacks/gitasis')
  @ApiOperation({ summary: 'Gitasis Webhook Health Check and URL Verification' })
  async gitasisHealthCheck(@Query('token') token?: string) {
    return {
      status: 'active',
      service: 'Linkora Gitasis Webhook Receiver',
      method: 'POST',
      acceptedFormats: ['application/json', 'application/x-www-form-urlencoded'],
      tokenValid: matchesAny(token, getGitasisWebhookTokens()),
      timestamp: new Date().toISOString(),
    };
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post('ping-post')
  @ApiOperation({ summary: 'Execute Ping-Post Waterfall matching for a lead' })
  async executePingPost(
    @Body()
    body: {
      leadId: string;
      leadData: Record<string, any>;
      score0100: number;
      scoreBand: 'A' | 'B' | 'C' | 'D';
    },
    @CurrentTenant() tenantId?: string
  ) {
    // The ping-post marketplace is not in use: Aroundhome leads go through VIP Call
    // (POST aroundhome/leads/:id/send). Kept switched off so no lead is offered with
    // client-supplied data or a default score.
    throw new BadRequestException('Ping-Post ist nicht aktiv. Aroundhome-Leads werden über VIP Call gesendet.');
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post('secondary-sale')
  @ApiOperation({ summary: 'Execute secondary sale of an existing lead (Multi-Sale without schema change)' })
  async executeSecondarySale(
    @Body()
    body: {
      leadId: string;
      secondaryBuyerId: string;
      discountFactor?: number;
    },
    @CurrentTenant() tenantId?: string
  ) {
    const tId = tenantId;
    return this.marketplaceService.executeSecondarySale({
      tenantId: tId,
      leadId: body.leadId,
      secondaryBuyerId: body.secondaryBuyerId,
      discountFactor: body.discountFactor,
    });
  }

  @Get('sales')
  @ApiOperation({ summary: 'List all lead sales transactions' })
  async getSales(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.marketplaceService.getSales(tId);
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post('returns')
  @ApiOperation({ summary: 'Process a lead return claim and issue an automated credit note' })
  async processReturn(
    @Body()
    body: {
      leadSaleId: string;
      buyerId: string;
      reasonCode: any;
      reasonDetail?: string;
    },
    @CurrentTenant() tenantId?: string
  ) {
    const tId = tenantId;
    return this.marketplaceService.processReturn({
      tenantId: tId,
      leadSaleId: body.leadSaleId,
      buyerId: body.buyerId,
      reasonCode: body.reasonCode,
      reasonDetail: body.reasonDetail,
    });
  }

  @Get('returns')
  @ApiOperation({ summary: 'List return requests' })
  async getReturns(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.marketplaceService.getReturns(tId);
  }

  @Get('credit-notes')
  @ApiOperation({ summary: 'List official credit notes (Gutschriften)' })
  async getCreditNotes(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.marketplaceService.getCreditNotes(tId);
  }

  @Get('quality-pool')
  @ApiOperation({ summary: 'Get high-quality leads available in the resale pool (Qualitätspool)' })
  async getQualityPool(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.marketplaceService.getQualityPool(tId);
  }

  @Get('pricing/quote')
  @ApiOperation({ summary: 'Calculate dynamic price quote for a lead' })
  async getPricingQuote(
    @Query('projectName') projectName: string,
    @Query('scoreBand') scoreBand: 'A' | 'B' | 'C' | 'D'
  ) {
    return this.pricingEngine.calculateQuote({
      projectName: projectName || 'Photovoltaik',
      scoreBand: scoreBand || 'A',
    });
  }

  @Get('pricing/list')
  @ApiOperation({ summary: 'Get versioned price list and product multipliers' })
  async getPriceList() {
    return this.pricingEngine.getPriceList();
  }

  @Get('wallet')
  @ApiOperation({ summary: 'Get current wallet balance, credit limit, and low balance alert' })
  async getWallet(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.walletLedger.getWalletFromDb(tId);
  }

  @Get('ledger')
  @ApiOperation({ summary: 'Get immutable double-entry ledger transactions' })
  async getLedger(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.walletLedger.getLedgerFromDb(tId);
  }

  @Get('webhooks')
  @ApiOperation({ summary: 'Get webhook delivery logs and Dead Letter Queue (DLQ)' })
  async getWebhooks() {
    return {
      deliveries: this.connectors.getWebhookLogs(),
      dlq: this.connectors.getDlq(),
    };
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Post('webhooks/replay/:id')
  @ApiOperation({ summary: 'Replay a failed webhook from the DLQ' })
  async replayWebhook(@Param('id') deliveryId: string) {
    return this.connectors.replayWebhook(deliveryId);
  }
}
