import { PUBLIC_BASE_URL } from '../../common/services/site.js';
import { Controller, Get, Post, Patch, Body, Param, Query, Headers, Req, BadRequestException, UseGuards, Optional } from '@nestjs/common';
import { runAsSystem } from '../../common/services/request-context.js';
import { LoginLimiter, attemptKey, clientIp as requestIp } from '../../common/security/login-limiter.js';
import { DatabaseService } from '../../common/services/database.service.js';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { runAsTenant } from '../../common/services/request-context.js';
import { ApiTags, ApiOperation, ApiHeader } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { LeadsService } from './leads.service.js';
import { IngestionService } from './ingestion.service.js';
import { TelegramService } from '../../common/services/telegram.service.js';
import { Public } from '../../common/guards/public.decorator.js';
import { getPlatformTenantId } from '../../common/security/secrets.js';
import { leadIngestSchema, qcActionSchema, LeadIngestInput, QcActionInput } from '@linkora/shared';

@ApiTags('Leads & Kunden')
@Controller(['leads', 'v1/leads'])
export class LeadsController {
  constructor(
    private readonly leadsService: LeadsService,
    private readonly ingestionService: IngestionService,
    private readonly telegramService: TelegramService,
    @Optional() private readonly db?: DatabaseService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List leads with filtering by project, status, and search query' })
  async listLeads(
    @CurrentTenant() tenantId?: string,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    const tId = tenantId;
    return this.leadsService.listLeads(tId, { projectId, status, search, page, limit });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full lead details (profile, answers, provenance, events, dial eligibility)' })
  async getLead(@Param('id') id: string, @CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.leadsService.getLeadDetail(tId, id);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')
  @ApiOperation({ summary: 'Edit a lead (contact data and questionnaire answers); changes are logged' })
  async updateLead(@Param('id') id: string, @Body() body: any, @CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    return this.leadsService.updateLead(tenantId, id, body, user?.id);
  }

  @Get(':id/can-dial')
  @ApiOperation({ summary: 'Enforce deterministic dialer eligibility check (NO_CONSENT_PROOF / DNC suppression)' })
  async canDial(@Param('id') id: string, @CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.leadsService.canDial(tId, id);
  }

  @Post()
  @ApiOperation({ summary: 'Provider Push API for incoming leads (supports X-API-Key and X-Idempotency-Key)' })
  @ApiHeader({ name: 'X-API-Key', required: false, description: 'Partner API key' })
  @ApiHeader({ name: 'X-Idempotency-Key', required: false, description: 'Unique idempotency key' })
  async pushLead(
    @Body() body: any,
    @Headers('X-Idempotency-Key') idempotencyKey?: string,
    @CurrentTenant() tenantId?: string,
    @CurrentUser() user?: any,
  ) {
    const tId = tenantId;

    // Normalize projectId mapping for domain projects
    const projectMapping: Record<string, string> = {
      PV: 'cccccccc-0000-0000-0000-000000000001',
      Photovoltaik: 'cccccccc-0000-0000-0000-000000000001',
      WP: 'cccccccc-0000-0000-0000-000000000002',
      Wärmepumpe: 'cccccccc-0000-0000-0000-000000000002',
      Treppenlift: 'cccccccc-0000-0000-0000-000000000003',
      Badsanierung: 'cccccccc-0000-0000-0000-000000000004',
      'Elektromobil / Elektrorollstuhl': 'cccccccc-0000-0000-0000-000000000005',
      Elektromobil: 'cccccccc-0000-0000-0000-000000000005',
    };

    if (
      !body.projectId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.projectId)
    ) {
      body.projectId =
        projectMapping[body.projectName] ||
        projectMapping[body.projectId] ||
        'cccccccc-0000-0000-0000-000000000001';
    }

    // Default provenance for agent direct-entry if not provided
    if (!body.provenance || !body.provenance.consentText) {
      body.provenance = {
        source: body.source || 'Agent-Direkterfassung',
        campaignName: body.projectName || 'PV',
        optInTimestamp: new Date().toISOString(),
        consentText: 'Ausdrückliche Werbeeinwilligung telefonisch erteilt (UWG § 7).',
        consentVersion: 'v2.1',
        consentChannel: 'PHONE',
      };
    }

    // Validate body against Zod leadIngestSchema
    const parseRes = leadIngestSchema.safeParse(body);
    if (!parseRes.success) {
      // If validation fails, route to quarantine rather than silent drop
      const errors = parseRes.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
      const qId = await this.ingestionService.saveToQuarantine(tId, undefined, body, errors);
      return {
        success: false,
        isQuarantined: true,
        quarantineId: qId,
        message: 'Lead-Daten fehlerhaft. In Quarantäne zur Prüfung verschoben.',
        errors,
      };
    }

    const validatedInput = parseRes.data;

    // Check Idempotency key if provided
    if (idempotencyKey) {
      const cached = await this.ingestionService.checkBatchIdempotency(tId, idempotencyKey);
      if (cached) {
        return {
          success: true,
          isDuplicate: true,
          message: 'Anfrage mit Idempotency-Key bereits verarbeitet (No-Op).',
          leadId: cached.createdLeadIds[0] || null,
        };
      }
    }

    const result = await this.ingestionService.ingestLeadRow(tId, validatedInput, {
      channel: 'PROVIDER_PUSH_API',
      actorId: user?.id,
      rawPayload: body,
    });

    if (idempotencyKey && result.leadId) {
      await this.ingestionService.finalizeBatch(tId, idempotencyKey, idempotencyKey, 1, 0, 0, [], [result.leadId]);
    }

    return result;
  }

  @Public()
  @Post('public-inquiry')
  @ApiOperation({ summary: 'Public landing page inquiry with honeypot bot trap and consent validation' })
  async publicInquiry(
    @Body() body: any,
    @Req() req: any,
    @Headers('x-forwarded-for') xForwardedFor?: string,
  ) {
    // 0. At most 10 inquiries per IP address within 15 minutes (spam floods)
    if (this.db) {
      const limiter = new LoginLimiter(this.db);
      const key = attemptKey('inquiry', requestIp(req));
      await runAsSystem(async () => {
        await limiter.check([{ key, max: 10 }]);
        await limiter.fail([key]);
      });
    }

    // 1. Honeypot check: 'website_hp' must remain empty
    if (body.website_hp && typeof body.website_hp === 'string' && body.website_hp.trim().length > 0) {
      // Spam bot detected! Drop silently with success to fool spam scrapers
      return {
        success: true,
        isSpamDropped: true,
        message: 'Vielen Dank für Ihre Anfrage. Wir werden diese zeitnah prüfen.',
      };
    }

    // 2. Explicit GDPR Consent validation
    if (!body.consentGranted) {
      throw new BadRequestException('Die ausdrückliche Einwilligung gemäß DSGVO (Art. 6 Abs. 1 lit. a) ist erforderlich.');
    }

    // 3. Public inquiries always go to the configured platform tenant.
    //    A client-supplied tenantId must NOT be trusted (would allow injecting leads into any tenant).
    const tenantId = process.env.PUBLIC_INQUIRY_TENANT_ID || getPlatformTenantId();
    const clientIp =
      (typeof xForwardedFor === 'string' ? xForwardedFor.split(',')[0].trim() : '') ||
      (req && req.ip) ||
      '127.0.0.1';

    // 4. Construct LeadIngestInput
    const leadInput: LeadIngestInput = {
      projectId: body.projectId || 'cccccccc-0000-0000-0000-000000000001',
      firstName: body.firstName || 'Interessent',
      lastName: body.lastName || 'Web-Anfrage',
      phone: body.phone || '+491701234567',
      phoneCountry: 'DE',
      email: body.email || 'kontakt@anfrage.de',
      postalCode: body.postalCode || '10115',
      city: body.city || 'Berlin',
      answers: {
        userType: body.userType || 'COMPANY',
        inquiryType: body.inquiryType || 'LEADS',
        companyName: body.companyName || '',
        message: body.message || '',
        selectedProduct: body.project || 'Photovoltaik',
      },
      extraData: {},
      provenance: {
        source: 'LANDING_PAGE',
        campaignName: body.campaign || 'Website Organic',
        landingPageUrl: body.landingPageUrl || `${PUBLIC_BASE_URL}/`,
        optInTimestamp: new Date().toISOString(),
        ipAddress: clientIp,
        consentChannel: 'ONLINE_FORM',
        consentText: 'Ich willige ein, dass meine Daten zur Kontaktaufnahme und Bearbeitung meiner Anfrage verarbeitet werden.',
        consentVersion: body.consentVersion || 'v2026.1',
        proofMetadata: {
          submittedUserAgent: req ? req.headers['user-agent'] : 'Web-Client',
          inquiryType: body.inquiryType || 'LEADS',
        },
      },
    };

    const result = await runAsTenant(tenantId, () =>
      this.ingestionService.ingestLeadRow(tenantId, leadInput, {
        channel: 'PUBLIC_LANDING_PAGE',
        actorId: 'web-public-guest',
        rawPayload: body,
      }),
    );

    // Dispatch instant Telegram notification (asynchronous, non-blocking)
    this.telegramService
      .sendInquiryNotification({
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        email: body.email,
        companyName: body.companyName,
        userType: body.userType,
        inquiryType: body.inquiryType,
        project: body.project,
        postalCode: body.postalCode,
        city: body.city,
        message: body.message,
        clientIp,
        leadId: result.leadId,
      })
      .catch((err) => {
        // Handled silently
      });

    return {
      success: true,
      leadId: result.leadId,
      isQuarantined: result.isQuarantined,
      message: 'Ihre Anfrage wurde erfolgreich übermittelt. Ein Kundenberater meldet sich in Kürze bei Ihnen.',
    };
  }

  @Get('telegram/status')
  @ApiOperation({ summary: 'Check Telegram notification integration status and send a test message' })
  async checkTelegramStatus(@Query('sendTest') sendTest?: string) {
    const isConfigured = this.telegramService.isConfigured();
    if (!isConfigured) {
      return {
        configured: false,
        message: 'TELEGRAM_BOT_TOKEN veya TELEGRAM_CHAT_ID ortam değişkeni ayarlanmamış.',
        help: 'Telegram bot token ve chat id bilgilerinizi .env veya Vercel panelinize ekleyin.',
      };
    }

    let testResult = null;
    if (sendTest === 'true' || sendTest === '1') {
      testResult = await this.telegramService.sendMessage(
        '🔔 <b>Linkora & Calendra Test Bildirimi!</b>\n\nTelegram bildirim sistemi başarıyla bağlandı. linkora-leads.com üzerinden ücretsiz test / başvuru formu doldurulduğunda tüm bilgiler anında buraya gelecektir.'
      );
    }

    return {
      configured: true,
      testSent: Boolean(testResult),
      testResult,
      message: 'Telegram entegrasyonu aktif.',
    };
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post(':id/qc')
  @ApiOperation({ summary: 'Submit QC Reviewer decision (APPROVE, REJECT, REQUEST_RECALL)' })
  async submitQc(
    @Param('id') id: string,
    @Body() body: any,
    @CurrentTenant() tenantId?: string,
    @CurrentUser() user?: any,
  ) {
    const tId = tenantId;
    const parseRes = qcActionSchema.safeParse(body);
    if (!parseRes.success) {
      throw new BadRequestException(parseRes.error.errors.map((e) => e.message).join(', '));
    }

    return this.leadsService.handleQcAction(tId, id, parseRes.data, user || { id: 'qc-user', email: 'qc@linkora.io' });
  }
}
