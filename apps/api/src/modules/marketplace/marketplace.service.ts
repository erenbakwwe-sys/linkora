import { PUBLIC_BASE_URL } from '../../common/services/site.js';
import { Injectable, Logger, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { PricingEngineService } from './pricing-engine.service.js';
import { WalletLedgerService } from './wallet-ledger.service.js';
import { ConnectorsService } from './connectors.service.js';
import { VipCallDeliveryService } from './vipcall-delivery.service.js';
import { vipCallToLeadStatus } from './vipcall.status.js';
export { vipCallToLeadStatus };
import { getGitasisWebhookTokens, matchesAny, getPlatformTenantId } from '../../common/security/secrets.js';
import {
  Buyer,
  BuyerCriteria,
  AnonymousPingPayload,
  FullPostPayload,
  LeadSaleRecord,
  ReturnRequest,
  CreditNoteRecord,
} from './types.js';

export const AROUNDHOME_BUYER_ID = 'buyer-aroundhome';
export const LEADNODES_BUYER_ID = 'buyer-leadnodes';

@Injectable()
export class MarketplaceService {
  private readonly logger = new Logger(MarketplaceService.name);

  // In-memory repositories for containerless dev
  private readonly inMemoryBuyers: Map<string, Buyer> = new Map();
  private readonly inMemoryCriteria: Map<string, BuyerCriteria[]> = new Map();
  private readonly inMemorySales: LeadSaleRecord[] = [];
  private readonly inMemoryReturns: ReturnRequest[] = [];
  private readonly inMemoryCreditNotes: CreditNoteRecord[] = [];

  constructor(
    private readonly db: DatabaseService,
    private readonly pricingEngine: PricingEngineService,
    private readonly walletLedger: WalletLedgerService,
    private readonly connectors: ConnectorsService,
    private readonly vipcall: VipCallDeliveryService,
  ) {
    this.seedDefaultGermanBuyers();
  }

  /** Built-in buyers: Aroundhome (via the VIP Call API) and Leadnodes (lead type per project, PV = 668). */
  private seedDefaultGermanBuyers() {
    const aroundhome: Buyer = {
      id: AROUNDHOME_BUYER_ID,
      tenantId: getPlatformTenantId(),
      name: 'Aroundhome GmbH (via VIP Call Live-API)',
      companyIdentifier: 'DE-AROUNDHOME',
      pingEndpoint: '',
      postEndpoint: process.env.VIPCALL_API_URL || 'https://vipcalldailer.com/api/v1/leads',
      signingSecret: process.env.VIPCALL_API_KEY || '',
      pingEnabled: false,
      dailyCap: 1000,
      monthlyCap: 20000,
      deliveredToday: 0,
      deliveredThisMonth: 0,
      returnWindowDays: 14,
      maxReturnRatePercent: 10.0,
      totalDelivered: 0,
      totalReturned: 0,
      isActive: true,
    };
    this.inMemoryBuyers.set(aroundhome.id, aroundhome);
    const leadnodes: Buyer = {
      ...aroundhome,
      id: LEADNODES_BUYER_ID,
      name: 'Leadnodes',
      companyIdentifier: 'LEADNODES',
      postEndpoint: process.env.LEADNODES_API_URL || 'https://app.leadnodes.com/api/v2/lead',
      signingSecret: process.env.LEADNODES_API_TOKEN || process.env.LEADNODES_TOKEN || '',
    };
    this.inMemoryBuyers.set(leadnodes.id, leadnodes);
    this.inMemoryCriteria.set(leadnodes.id, [
      {
        id: 'crit-leadnodes',
        buyerId: leadnodes.id,
        projectId: '*',
        projectName: 'Projekte mit Leadnodes-Lead-Typ',
        regions: ['*'],
        minScore: 0,
        maxScore: 100,
        exclusivityRequired: 'EXCLUSIVE',
        priorityWeight: 100,
        isActive: true,
      },
    ]);
    this.inMemoryCriteria.set(aroundhome.id, [
      {
        id: 'crit-aroundhome',
        buyerId: aroundhome.id,
        projectId: '*',
        projectName: 'Alle Projekte',
        regions: ['*'],
        minScore: 0,
        maxScore: 100,
        exclusivityRequired: 'EXCLUSIVE',
        priorityWeight: 100,
        isActive: true,
      },
    ]);
  }

  private mapDbBuyer(r: any): Buyer {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      companyIdentifier: r.company_identifier || '',
      pingEndpoint: r.ping_endpoint || '',
      postEndpoint: r.post_endpoint || '',
      signingSecret: r.signing_secret || '',
      pingEnabled: r.ping_enabled,
      dailyCap: r.daily_cap,
      monthlyCap: r.monthly_cap,
      deliveredToday: 0,
      deliveredThisMonth: 0,
      returnWindowDays: r.return_window_days,
      maxReturnRatePercent: Number(r.max_return_rate_percent),
      totalDelivered: 0,
      totalReturned: 0,
      isActive: r.is_active,
    };
  }

  /** Loads the tenant's buyers from the database and refreshes delivery counters. */
  public async refreshBuyers(tenantId: string): Promise<void> {
    if (!isDatabaseConfigured()) return;
    const res = await this.db.query(`SELECT * FROM buyers WHERE tenant_id = $1`, [tenantId]);
    for (const row of res.rows) {
      const existing = this.inMemoryBuyers.get(row.id);
      this.inMemoryBuyers.set(row.id, { ...this.mapDbBuyer(row), ...(existing ? {
        deliveredToday: existing.deliveredToday,
        deliveredThisMonth: existing.deliveredThisMonth,
        totalDelivered: existing.totalDelivered,
        totalReturned: existing.totalReturned,
      } : {}) });
      if (!this.inMemoryCriteria.has(row.id)) {
        this.inMemoryCriteria.set(row.id, [
          { id: `crit-${row.id}`, buyerId: row.id, projectId: '*', projectName: 'Alle Projekte', regions: ['*'], minScore: 0, maxScore: 100, exclusivityRequired: 'EXCLUSIVE', priorityWeight: 100, isActive: true },
        ]);
      }
    }
    // Real delivery counters for Aroundhome (leads forwarded via VIP Call)
    if (tenantId === getPlatformTenantId()) {
      const c = await this.db.query(
        `SELECT
           COUNT(*) FILTER (WHERE (extra_data->'aroundhomeDelivery'->>'sentAt')::timestamptz >= date_trunc('day', NOW()))::int AS today,
           COUNT(*) FILTER (WHERE (extra_data->'aroundhomeDelivery'->>'sentAt')::timestamptz >= date_trunc('month', NOW()))::int AS month,
           COUNT(*)::int AS total
         FROM leads WHERE tenant_id = $1 AND extra_data->'aroundhomeDelivery'->>'ok' = 'true'`,
        [tenantId],
      );
      const ah = this.inMemoryBuyers.get(AROUNDHOME_BUYER_ID);
      if (ah) {
        ah.deliveredToday = c.rows[0]?.today || 0;
        ah.deliveredThisMonth = c.rows[0]?.month || 0;
        ah.totalDelivered = c.rows[0]?.total || 0;
      }
      const ln = await this.db.query(
        `SELECT
           COUNT(*) FILTER (WHERE (extra_data->'leadnodesDelivery'->>'sentAt')::timestamptz >= date_trunc('day', NOW()))::int AS today,
           COUNT(*) FILTER (WHERE (extra_data->'leadnodesDelivery'->>'sentAt')::timestamptz >= date_trunc('month', NOW()))::int AS month,
           COUNT(*)::int AS total
         FROM leads WHERE tenant_id = $1 AND extra_data->'leadnodesDelivery'->>'ok' = 'true'`,
        [tenantId],
      );
      const lb = this.inMemoryBuyers.get(LEADNODES_BUYER_ID);
      if (lb) {
        lb.deliveredToday = ln.rows[0]?.today || 0;
        lb.deliveredThisMonth = ln.rows[0]?.month || 0;
        lb.totalDelivered = ln.rows[0]?.total || 0;
      }
    }
  }

  public getBuyers(tenantId: string): Buyer[] {
    return Array.from(this.inMemoryBuyers.values()).filter((b) => b.tenantId === tenantId);
  }

  public getBuyer(tenantId: string, buyerId: string): Buyer {
    const buyer = this.inMemoryBuyers.get(buyerId);
    if (!buyer || buyer.tenantId !== tenantId) {
      throw new NotFoundException(`Abnehmer ${buyerId} nicht gefunden.`);
    }
    return buyer;
  }

  public async createBuyer(
    tenantId: string,
    dto: {
      name: string;
      companyIdentifier?: string;
      postEndpoint?: string;
      pingEndpoint?: string;
      signingSecret?: string;
      dailyCap?: number;
      monthlyCap?: number;
      projects?: string[];
    }
  ): Promise<Buyer> {
    if (!dto?.name || !String(dto.name).trim()) throw new BadRequestException('Name des Abnehmers ist erforderlich.');
    const id = randomUUID();
    const buyer: Buyer = {
      id,
      tenantId,
      name: dto.name.trim(),
      companyIdentifier: dto.companyIdentifier?.trim() || dto.name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      postEndpoint: dto.postEndpoint?.trim() || '',
      pingEndpoint: dto.pingEndpoint?.trim() || '',
      signingSecret: dto.signingSecret?.trim() || `sec_${randomUUID().replace(/-/g, '')}`,
      pingEnabled: Boolean(dto.pingEndpoint),
      dailyCap: dto.dailyCap || 100,
      monthlyCap: dto.monthlyCap || 2500,
      deliveredToday: 0,
      deliveredThisMonth: 0,
      returnWindowDays: 14,
      maxReturnRatePercent: 12.0,
      totalDelivered: 0,
      totalReturned: 0,
      isActive: true,
    };
    this.inMemoryBuyers.set(id, buyer);

    const projects = dto.projects && dto.projects.length > 0 ? dto.projects : ['*'];
    const criteria: BuyerCriteria[] = projects.map((p, idx) => ({
      id: `crit-${id}-${idx}`,
      buyerId: id,
      projectId: `proj-${idx}`,
      projectName: p,
      regions: ['*'],
      minScore: 0,
      maxScore: 100,
      exclusivityRequired: 'EXCLUSIVE',
      priorityWeight: 100,
      isActive: true,
    }));
    this.inMemoryCriteria.set(id, criteria);

    if (isDatabaseConfigured()) {
      await this.db.query(
        `INSERT INTO buyers (id, tenant_id, name, company_identifier, ping_endpoint, post_endpoint, signing_secret,
                             ping_enabled, daily_cap, monthly_cap, return_window_days, max_return_rate_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, tenantId, buyer.name, buyer.companyIdentifier, buyer.pingEndpoint || null, buyer.postEndpoint || null,
         buyer.signingSecret, buyer.pingEnabled, buyer.dailyCap, buyer.monthlyCap, buyer.returnWindowDays, buyer.maxReturnRatePercent],
      );
    }
    return buyer;
  }

  public async updateBuyer(
    tenantId: string,
    id: string,
    dto: Partial<Buyer>
  ): Promise<Buyer> {
    const buyer = this.getBuyer(tenantId, id);
    if (dto.name !== undefined) buyer.name = dto.name;
    if (dto.postEndpoint !== undefined) buyer.postEndpoint = dto.postEndpoint;
    if (dto.pingEndpoint !== undefined) {
      buyer.pingEndpoint = dto.pingEndpoint;
      buyer.pingEnabled = Boolean(dto.pingEndpoint);
    }
    if (dto.signingSecret !== undefined) buyer.signingSecret = dto.signingSecret;
    if (dto.dailyCap !== undefined) buyer.dailyCap = dto.dailyCap;
    if (dto.monthlyCap !== undefined) buyer.monthlyCap = dto.monthlyCap;
    if (dto.isActive !== undefined) buyer.isActive = dto.isActive;

    if (isDatabaseConfigured() && id !== AROUNDHOME_BUYER_ID && id !== LEADNODES_BUYER_ID) {
      await this.db.query(
        `UPDATE buyers SET name = $3, post_endpoint = $4, ping_endpoint = $5, ping_enabled = $6, daily_cap = $7,
                monthly_cap = $8, is_active = $9, signing_secret = $10, updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2`,
        [id, tenantId, buyer.name, buyer.postEndpoint || null, buyer.pingEndpoint || null, buyer.pingEnabled,
         buyer.dailyCap, buyer.monthlyCap, buyer.isActive, buyer.signingSecret],
      );
    }
    return buyer;
  }

  /**
   * Directly dispatches a lead to a specified partner/buyer (e.g. Aroundhome GmbH).
   */
  /**
   * Forwards a lead to Aroundhome via the VIP Call Dialer API (real payload, no placeholder data,
   * no simulated success). Kept for existing callers (deliver endpoint, sale wrap-up).
   */
  public async deliverLeadDirectly(params: {
    tenantId: string;
    leadId: string;
    buyerId?: string;
    customPayload?: Record<string, any>;
  }) {
    const r = await this.vipcall.deliver(params.tenantId, params.leadId);
    return {
      success: r.ok,
      skipped: r.skipped || false,
      buyerName: 'Aroundhome GmbH (via VIP Call)',
      statusCode: r.httpStatus,
      message: r.message,
      errors: r.errors,
      response: r.response,
    };
  }

  /**
   * Processes incoming status webhook callback from a partner (e.g. Aroundhome GmbH).
   */
  public async processPartnerCallback(body: {
    leadId?: string;
    partnerLeadId?: string;
    externalRef?: string;
    status: 'ACCEPTED' | 'SOLD' | 'REJECTED' | 'APPOINTMENT_SET' | string;
    reason?: string;
    commissionEur?: number;
    partnerName?: string;
    metadata?: Record<string, any>;
  }) {
    const rawStatus = (body.status || 'ACCEPTED').toUpperCase().trim();
    const partnerId = body.partnerName || 'aroundhome-de';

    let normalizedStatus = 'IN_REVIEW';
    if (rawStatus === 'SOLD' || rawStatus === 'ABSCHLUSS' || rawStatus === 'GEWONNEN') {
      normalizedStatus = 'CONFIRMED';
    } else if (rawStatus === 'REJECTED' || rawStatus === 'STORNO' || rawStatus === 'REKLAMATION') {
      normalizedStatus = 'REJECTED';
    } else if (rawStatus === 'ACCEPTED' || rawStatus === 'ANGENOMMEN') {
      normalizedStatus = 'QUALIFIED';
    } else if (rawStatus === 'APPOINTMENT_SET' || rawStatus === 'TERMIN') {
      normalizedStatus = 'APPOINTMENT_SCHEDULED';
    }

    const leadIdentifier = body.leadId || body.partnerLeadId || body.externalRef || 'unknown';

    if (body.leadId) {
      try {
        await this.db.query(
          `UPDATE leads SET status = $1, updated_at = NOW() WHERE id::text = $2`,
          [normalizedStatus, body.leadId]
        );
      } catch {
        // Handled
      }
    }

    const log = this.connectors.recordCallbackLog(partnerId, {
      ...body,
      normalizedStatus,
      processedAt: new Date().toISOString(),
    });

    return {
      success: true,
      leadId: leadIdentifier,
      receivedStatus: rawStatus,
      linkoraStatus: normalizedStatus,
      reason: body.reason || 'Status erfolgreich via Partner-Webhook aktualisiert.',
      commissionCreditedEur: normalizedStatus === 'CONFIRMED' ? Number(body.commissionEur) || 0 : 0,
      callbackLogId: log.id,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Processes incoming customer appointments, sales, and status webhooks from Gitasis (gitasis.com).
   */
  public async processGitasisWebhook(
    body: any,
    queryToken?: string,
    headersToken?: string,
    options: { requireToken?: boolean } = {},
  ) {
    const rawData = body || {};

    // 1. Token validation. Unauthenticated (public) calls MUST carry a valid token, otherwise
    //    anyone could create leads / change lead status. Fails closed if no secret is configured.
    if (options.requireToken) {
      const providedToken = queryToken || headersToken || rawData.token || rawData.apiKey;
      if (!matchesAny(providedToken, getGitasisWebhookTokens())) {
        this.logger.warn('Gitasis webhook rejected: missing or invalid token.');
        throw new UnauthorizedException('Invalid or missing webhook token');
      }
    }
    if (rawData && typeof rawData === 'object') {
      delete rawData.token;
      delete rawData.apiKey;
    }

    // 2. Extract Customer Name
    const rawFullName = String(rawData.ad_soyad || rawData.isim || rawData.name || rawData.musteri_adi || '').trim();
    let firstName = String(rawData.ad || rawData.firstName || '').trim();
    let lastName = String(rawData.soyad || rawData.lastName || '').trim();

    if (!firstName && rawFullName) {
      const parts = rawFullName.split(/\s+/);
      if (parts.length > 1) {
        lastName = parts.pop()!;
        firstName = parts.join(' ');
      } else {
        firstName = rawFullName;
        lastName = 'Müşteri';
      }
    }
    firstName = firstName || 'Gitasis';
    lastName = lastName || 'Müşteri';

    // 3. Extract & Normalize Phone Number to E.164
    const rawPhone = String(rawData.telefon || rawData.tel || rawData.gsm || rawData.phone || rawData.phone_e164 || '').trim();
    const cleanedDigits = rawPhone.replace(/\D/g, '');
    let phoneE164 = rawPhone;
    let phoneCountry = 'TR';

    if (cleanedDigits.startsWith('90') && cleanedDigits.length >= 12) {
      phoneE164 = `+${cleanedDigits}`;
      phoneCountry = 'TR';
    } else if (cleanedDigits.startsWith('05') && cleanedDigits.length === 11) {
      phoneE164 = `+9${cleanedDigits}`;
      phoneCountry = 'TR';
    } else if (cleanedDigits.startsWith('5') && cleanedDigits.length === 10) {
      phoneE164 = `+90${cleanedDigits}`;
      phoneCountry = 'TR';
    } else if (cleanedDigits.startsWith('49') && cleanedDigits.length >= 11) {
      phoneE164 = `+${cleanedDigits}`;
      phoneCountry = 'DE';
    } else if (cleanedDigits.startsWith('01') || cleanedDigits.startsWith('02') || cleanedDigits.startsWith('03')) {
      phoneE164 = `+49${cleanedDigits.substring(1)}`;
      phoneCountry = 'DE';
    } else if (rawPhone.startsWith('+')) {
      phoneE164 = rawPhone;
    } else if (cleanedDigits.length >= 10) {
      phoneE164 = `+90${cleanedDigits}`;
    } else {
      phoneE164 = rawPhone || '+905550000000';
    }

    // 4. Disposition & Status Mapping
    // Handles: Randevular (Appointments), Geçen / Satış (Won), Olmayan / İptal (Rejected/Failed)
    const rawDisposition = String(
      rawData.durum || rawData.sonuc || rawData.status || rawData.cagri_sonucu || rawData.disposition || 'Randevu'
    ).trim();
    const lowerDisp = rawDisposition.toLowerCase();

    let normalizedStatus = 'QUALIFIED';
    let isAppointment = false;

    if (
      lowerDisp.includes('randevu') ||
      lowerDisp.includes('termin') ||
      lowerDisp.includes('ziyaret') ||
      lowerDisp.includes('appointment')
    ) {
      normalizedStatus = 'APPOINTMENT_SCHEDULED';
      isAppointment = true;
    } else if (
      lowerDisp.includes('geçen') ||
      lowerDisp.includes('gecen') ||
      lowerDisp.includes('satış') ||
      lowerDisp.includes('satis') ||
      lowerDisp.includes('olumlu') ||
      lowerDisp.includes('onay') ||
      lowerDisp.includes('won') ||
      lowerDisp.includes('başarılı') ||
      lowerDisp.includes('basarili')
    ) {
      normalizedStatus = 'CONFIRMED';
    } else if (
      lowerDisp.includes('olmayan') ||
      lowerDisp.includes('olumsuz') ||
      lowerDisp.includes('iptal') ||
      lowerDisp.includes('red') ||
      lowerDisp.includes('vazgeçti') ||
      lowerDisp.includes('storno') ||
      lowerDisp.includes('ulaşılamadı') ||
      lowerDisp.includes('ulasilamadi')
    ) {
      normalizedStatus = 'REJECTED';
    }

    // 5. Parse Appointment Date / Time
    let scheduledDate: Date | null = null;
    const rawDateStr = rawData.randevu_tarihi || rawData.appointment_date || rawData.tarih || rawData.randevu_zamani;
    const rawTimeStr = rawData.randevu_saati || rawData.appointment_time || rawData.saat;

    if (rawDateStr) {
      try {
        let fullDateStr = String(rawDateStr).trim();
        if (rawTimeStr && !fullDateStr.includes(':')) {
          fullDateStr += ` ${String(rawTimeStr).trim()}`;
        }
        if (/^\d{2}\.\d{2}\.\d{4}/.test(fullDateStr)) {
          const [d, m, yWithRest] = fullDateStr.split('.');
          const [y, ...timePart] = yWithRest.split(' ');
          fullDateStr = `${y}-${m}-${d} ${timePart.join(' ')}`.trim();
        }
        const parsed = new Date(fullDateStr);
        if (!isNaN(parsed.getTime())) {
          scheduledDate = parsed;
        }
      } catch {
        // Handled
      }
    }

    // 6. Address & Agent Fields
    const city = String(rawData.il || rawData.sehir || rawData.city || 'İstanbul').trim();
    const district = String(rawData.ilce || rawData.district || '').trim();
    const postalCode = String(rawData.posta_kodu || rawData.zip || '34000').trim();
    const street = String(rawData.adres || rawData.address || district || 'Gitasis Aktarımı').trim();
    const email = String(rawData.email || rawData.eposta || '').trim() || null;
    const notes = String(rawData.not || rawData.notlar || rawData.aciklama || rawData.notes || rawData.gorusme_notu || '').trim();
    const agentName = String(rawData.temsilci || rawData.agent || rawData.operator || rawData.personel || 'Gitasis Temsilcisi').trim();
    const gitasisRecordId = String(rawData.kayit_id || rawData.musteri_id || rawData.id || rawData.lead_id || '').trim();
    const audioRecordingUrl = rawData.ses_kaydi || rawData.ses_kayit_linki || rawData.recording_url || null;

    // Gitasis is the platform operator's partner: its leads belong to that company only
    const defaultTenantId = process.env.API_KEY_TENANT_ID || getPlatformTenantId();
    const defaultProjectId = 'cccccccc-0000-0000-0000-000000000001';

    let leadId: string = randomUUID();
    let isExisting = false;

    // 7. Upsert Lead in Database
    try {
      const searchRes = await this.db.query(
        `SELECT id, status, extra_data FROM leads WHERE tenant_id = $3 AND (phone_e164 = $1 OR phone_raw = $2) LIMIT 1`,
        [phoneE164, rawPhone, defaultTenantId]
      );

      if (searchRes.rows.length > 0) {
        isExisting = true;
        leadId = searchRes.rows[0].id;
        const currentExtra = searchRes.rows[0].extra_data || {};
        const updatedExtra = {
          ...currentExtra,
          gitasisRecordId: gitasisRecordId || currentExtra.gitasisRecordId,
          lastGitasisSync: new Date().toISOString(),
          lastAgent: agentName,
          lastDisposition: rawDisposition,
          audioRecordingUrl: audioRecordingUrl || currentExtra.audioRecordingUrl,
          gitasisNotes: notes
            ? `${currentExtra.gitasisNotes || ''}\n[${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR')}] (${agentName}): ${notes}`.trim()
            : currentExtra.gitasisNotes,
          rawPayload: rawData,
        };

        await this.db.query(
          `UPDATE leads 
           SET status = $1, 
               extra_data = $2::jsonb, 
               updated_at = NOW() 
           WHERE id = $3 AND tenant_id = $4`,
          [normalizedStatus, JSON.stringify(updatedExtra), leadId, defaultTenantId]
        );
      } else {
        const initialExtra = {
          source: 'gitasis.com',
          gitasisRecordId,
          agentName,
          rawDisposition,
          notes,
          audioRecordingUrl,
          district,
          rawPayload: rawData,
          createdAt: new Date().toISOString(),
        };

        await this.db.query(
          `INSERT INTO leads (
            id, tenant_id, project_id, first_name, last_name, 
            phone_raw, phone_e164, phone_country, line_type, 
            email, postal_code, city, street, status, 
            consent_verified, dnc_flag, extra_data, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, 
            $6, $7, $8, 'MOBILE', 
            $9, $10, $11, $12, $13, 
            true, false, $14::jsonb, NOW(), NOW()
          )`,
          [
            leadId,
            defaultTenantId,
            defaultProjectId,
            firstName,
            lastName,
            rawPhone || phoneE164,
            phoneE164,
            phoneCountry,
            email,
            postalCode,
            city,
            street,
            normalizedStatus,
            JSON.stringify(initialExtra),
          ]
        );
      }

      // 8. If an appointment was set, insert into callbacks table!
      if (isAppointment || scheduledDate) {
        const appointmentTime = scheduledDate || new Date(Date.now() + 24 * 60 * 60 * 1000); // Varsayılan 24 saat sonra
        const callbackId = randomUUID();
        const callbackNotes = `Gitasis Randevusu: ${agentName} tarafından kaydedildi. Müşteri: ${firstName} ${lastName}. Durum: ${rawDisposition}. Not: ${notes || '-'}`;

        await this.db.query(
          `INSERT INTO callbacks (
            id, tenant_id, lead_id, scheduled_at, timezone, notes, status, created_at
          ) VALUES ($1, $2, $3, $4, 'Europe/Istanbul', $5, 'PENDING', NOW())`,
          [callbackId, defaultTenantId, leadId, appointmentTime.toISOString(), callbackNotes]
        );
      }

      // 9. Record Lead Event
      await this.db.query(
        `INSERT INTO lead_events (
          id, lead_id, tenant_id, event_type, actor_type, payload, created_at
        ) VALUES ($1, $2, $3, 'GITASIS_WEBHOOK_RECEIVED', 'INTEGRATION_GITASIS', $4::jsonb, NOW())`,
        [randomUUID(), leadId, defaultTenantId, JSON.stringify({ disposition: rawDisposition, agent: agentName, scheduledDate, body: rawData })]
      );
    } catch (err: any) {
      this.logger.error(`Error saving Gitasis lead to database: ${err.message}`, err.stack);
    }

    // 10. Record in Connectors Log for UI visibility
    const log = this.connectors.recordCallbackLog('gitasis.com', {
      source: 'gitasis.com',
      leadId,
      customer: `${firstName} ${lastName}`,
      phone: phoneE164,
      disposition: rawDisposition,
      linkoraStatus: normalizedStatus,
      appointmentDate: scheduledDate ? scheduledDate.toISOString() : null,
      agent: agentName,
      city: `${city} ${district}`.trim(),
      notes,
      processedAt: new Date().toISOString(),
    });

    // 11. 🚀 SALE FORWARDING: If this is a CONFIRMED sale, automatically push to Aroundhome
    //     Lead stays in Linkora DB (already saved above) AND gets forwarded to Aroundhome.
    let aroundhomePushResult: any = null;
    if (normalizedStatus === 'CONFIRMED') {
      try {
        const aroundhomeBuyer = Array.from(this.inMemoryBuyers.values()).find(
          (b) => b.isActive && (b.id.includes('aroundhome') || b.name.toLowerCase().includes('aroundhome'))
        );

        if (aroundhomeBuyer) {
          const salePayload = {
            leadId,
            externalRef: `GIT-${leadId.slice(0, 8).toUpperCase()}`,
            source: 'gitasis.com',
            gitasisRecordId,
            timestamp: new Date().toISOString(),
            disposition: rawDisposition,
            agent: agentName,
            customer: {
              firstName,
              lastName,
              phone: phoneE164,
              email: email || undefined,
              address: {
                street,
                city,
                district,
                postalCode,
                country: phoneCountry === 'TR' ? 'TR' : 'DE',
              },
            },
            notes,
            audioRecordingUrl: audioRecordingUrl || undefined,
          };

          aroundhomePushResult = await this.connectors.deliverToGermanBuyer(aroundhomeBuyer, salePayload);

          aroundhomeBuyer.deliveredToday += 1;
          aroundhomeBuyer.deliveredThisMonth += 1;
          aroundhomeBuyer.totalDelivered += 1;

          // Record sale in inMemorySales
          const saleRecord: LeadSaleRecord = {
            id: `sale-git-${randomUUID()}`,
            tenantId: defaultTenantId,
            leadId,
            buyerId: aroundhomeBuyer.id,
            buyerName: aroundhomeBuyer.name,
            salePrice: 0, // Commission tracked separately
            currency: 'EUR',
            exclusivity: 'EXCLUSIVE',
            status: 'COMPLETED',
            soldAt: new Date().toISOString(),
            returnStatus: 'NONE',
            returnWindowExpiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          };
          this.inMemorySales.unshift(saleRecord);

          // Also record a sale event in lead_events
          try {
            await this.db.query(
              `INSERT INTO lead_events (
                id, lead_id, tenant_id, event_type, actor_type, payload, created_at
              ) VALUES ($1, $2, $3, 'SALE_FORWARDED_TO_AROUNDHOME', 'SYSTEM_MARKETPLACE', $4::jsonb, NOW())`,
              [
                randomUUID(),
                leadId,
                defaultTenantId,
                JSON.stringify({
                  buyer: aroundhomeBuyer.name,
                  deliveryId: aroundhomePushResult?.deliveryId,
                  statusCode: aroundhomePushResult?.statusCode,
                  disposition: rawDisposition,
                }),
              ]
            );
          } catch {
            // Non-critical
          }

          this.logger.log(
            `✅ SALE FORWARDED: Lead ${leadId} (${firstName} ${lastName}) → ${aroundhomeBuyer.name} | Delivery: ${aroundhomePushResult?.deliveryId}`
          );
        } else {
          this.logger.warn(`⚠️  No active Aroundhome buyer found for sale forwarding (leadId: ${leadId})`);
        }
      } catch (saleErr: any) {
        this.logger.error(`❌ Sale forwarding to Aroundhome failed for lead ${leadId}: ${saleErr.message}`);
      }
    }

    return {
      success: true,
      code: 200,
      message: normalizedStatus === 'CONFIRMED'
        ? `Satış kaydedildi ve Aroundhome'a iletildi. Lead Linkora veritabanında da saklanmaktadır.`
        : 'Gitasis çağrı ve randevu verisi Linkora sistemine başarıyla kaydedildi.',
      leadId,
      isExistingLead: isExisting,
      status: normalizedStatus,
      rawDisposition,
      appointmentScheduled: !!scheduledDate || isAppointment,
      callbackLogId: log.id,
      aroundhomeForward: aroundhomePushResult ? {
        forwarded: true,
        deliveryId: aroundhomePushResult.deliveryId,
        statusCode: aroundhomePushResult.statusCode,
        buyer: aroundhomePushResult.recipient,
      } : null,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Processes incoming Webhook events from VIP Call Dialer (vipcalldailer.com).
   * Events: ping, lead.created, lead.status_changed, lead.returned, lead.money_changed, schema.changed.
   */
  public async processVipCallWebhook(
    body: any,
    signatureHeader?: string,
    rawBody?: string | Buffer,
    deliveryId?: string,
    /** Webhook of one company (its own VIP Call account): only its leads, its secret, signature required. */
    company?: { tenantId: string; secret: string },
  ) {
    const rawData = body || {};
    const eventType = rawData.event || (rawData.ping ? 'ping' : 'lead.status_changed');
    const secret = company ? company.secret : process.env.VIPCALL_WEBHOOK_SECRET;
    const leadTenantId = company ? company.tenantId : getPlatformTenantId();
    if (company && !company.secret) {
      throw new UnauthorizedException('Für diese Firma ist kein VIP Call Webhook-Secret hinterlegt.');
    }

    // 1. Verify X-LK-Signature if header & secret are present
    let signatureValid = true;
    let signatureReason = 'No secret configured in environment (allowing test traffic)';

    if (secret && signatureHeader) {
      try {
        const parts = signatureHeader.split(',');
        let t = '';
        let v1 = '';
        for (const p of parts) {
          const [k, v] = p.trim().split('=');
          if (k === 't') t = v;
          if (k === 'v1') v1 = v;
        }

        if (t && v1) {
          const bodyString = typeof rawBody === 'string'
            ? rawBody
            : Buffer.isBuffer(rawBody)
            ? rawBody.toString('utf-8')
            : JSON.stringify(rawData);

          const payloadToSign = `${t}.${bodyString}`;
          const expected = createHmac('sha256', secret).update(payloadToSign).digest('hex');

          const v1Buf = Buffer.from(v1, 'hex');
          const expBuf = Buffer.from(expected, 'hex');

          // Replay protection: reject signatures older/newer than 5 minutes
          const tsSeconds = Number(t);
          const ageSeconds = Math.abs(Date.now() / 1000 - (tsSeconds > 1e12 ? tsSeconds / 1000 : tsSeconds));
          if (!Number.isFinite(tsSeconds) || ageSeconds > 300) {
            signatureValid = false;
            signatureReason = 'Signature timestamp outside the allowed tolerance';
          } else if (v1Buf.length === expBuf.length && timingSafeEqual(v1Buf, expBuf)) {
            signatureValid = true;
            signatureReason = 'HMAC-SHA256 signature verified successfully';
          } else {
            signatureValid = false;
            signatureReason = 'HMAC signature mismatch';
            this.logger.warn('[VIPCALL WEBHOOK] Signature mismatch');
          }
        } else {
          signatureValid = false;
          signatureReason = 'Malformed X-LK-Signature header format (expected t=...,v1=...)';
        }
      } catch (sigErr: any) {
        signatureValid = false;
        signatureReason = `Signature parsing error: ${sigErr.message}`;
        this.logger.error(`[VIPCALL WEBHOOK] Signature parsing error: ${sigErr.message}`);
      }
    } else if (secret && !signatureHeader) {
      signatureValid = false;
      signatureReason = 'Missing X-LK-Signature header when VIPCALL_WEBHOOK_SECRET is set';
      this.logger.warn(`[VIPCALL WEBHOOK] Missing signature header when secret is configured`);
    } else if (signatureHeader) {
      signatureReason = `Signature received (${signatureHeader.slice(0, 20)}...), awaiting VIPCALL_WEBHOOK_SECRET env setup`;
      this.logger.log('[VIPCALL WEBHOOK] Signature present but no secret configured');
    }

    // A signature that is present but wrong (or missing while a secret is configured) is always rejected.
    if (!signatureValid) {
      throw new UnauthorizedException(`Webhook signature rejected: ${signatureReason}`);
    }

    // 2. Handle 'ping' test event (Sent when user clicks "Test bildirimi" in VIP Call portal)
    if (eventType === 'ping' || rawData.ping) {
      this.logger.log(`[VIPCALL WEBHOOK] 🏓 PING received from VIP Call Dialer! Delivery: ${deliveryId || 'none'}`);

      const log = this.connectors.recordCallbackLog('vipcalldialer.com', {
        event: 'ping',
        deliveryId,
        signatureVerified: signatureValid,
        signatureReason,
        signatureHeader: signatureHeader || null,
        payload: rawData,
        receivedAt: new Date().toISOString(),
      });

      return {
        ok: true,
        event: 'ping',
        received: true,
        message: 'Pong! Linkora VIP Call Webhook receiver is active and verified.',
        deliveryId: deliveryId || log.id,
        signature: {
          verified: signatureValid,
          reason: signatureReason,
        },
        timestamp: new Date().toISOString(),
      };
    }

    // State-changing events require a verified signature (fail closed when no secret is configured).
    if (!secret) {
      this.logger.warn('[VIPCALL WEBHOOK] Rejected status event: VIPCALL_WEBHOOK_SECRET is not configured');
      throw new UnauthorizedException('VIPCALL_WEBHOOK_SECRET is not configured; status events are not accepted');
    }

    // 3. Handle Lead Status / Money / Returned Events
    const leadData = rawData.data?.lead || rawData.lead || {};
    const externalId = leadData.external_id || rawData.external_id;
    const leadId = leadData.lead_id || rawData.lead_id;
    const newStatus = leadData.status?.code || rawData.status;
    const money = leadData.money || {};

    this.logger.log(
      `[VIPCALL WEBHOOK] Event: ${eventType} | Lead: ${leadId} (${externalId}) | Status: ${newStatus || 'N/A'}`
    );

    // Our external_id is "LNK-<lead uuid>"; VIP Call's own numeric lead_id is stored at delivery time.
    // "LNKP-<lead uuid>": a company's lead the platform sent with its own contract (kept separately)
    const forwarded = typeof externalId === 'string' && externalId.startsWith('LNKP-');
    const ownId =
      typeof externalId === 'string' && externalId.startsWith('LNK-')
        ? externalId.slice(4)
        : forwarded
          ? externalId.slice(5)
          : null;
    if (ownId || leadId) {
      const code = typeof newStatus === 'string' ? newStatus : null;
      const partner = {
        ...(code ? { code } : {}),
        ...(leadData.status?.label ? { label: leadData.status.label } : {}),
        ...(leadData.status?.reason ? { reason: leadData.status.reason } : {}),
        ...(Object.keys(money).length ? { money } : {}),
        ...(leadId ? { vipcallLeadId: leadId } : {}),
        event: eventType,
        updatedAt: new Date().toISOString(),
      };
      const nextLeadStatus = vipCallToLeadStatus(code);
      const update = (key: 'aroundhomeDelivery' | 'platformAroundhome', byExternalId: string | null) =>
        this.db.query(
          `UPDATE leads
           SET extra_data = jsonb_set(
                 COALESCE(extra_data, '{}'::jsonb),
                 ARRAY[$6::text],
                 COALESCE(extra_data->($6::text), '{}'::jsonb)
                   || jsonb_build_object('partner', COALESCE(extra_data->($6::text)->'partner', '{}'::jsonb) || $1::jsonb)
                   || jsonb_build_object('history',
                        (COALESCE(extra_data->($6::text)->'history', '[]'::jsonb) || jsonb_build_array($1::jsonb)))
               ),
               -- forwarded company leads keep the company's own status
               status = CASE WHEN $6::text = 'aroundhomeDelivery' THEN COALESCE($2::text, status) ELSE status END,
               updated_at = NOW()
           WHERE (($6::text = 'aroundhomeDelivery' AND tenant_id = $5)
               OR ($6::text = 'platformAroundhome' AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = leads.tenant_id AND t.is_platform_customer)))
             AND (($3::text IS NOT NULL AND id::text = $3)
              OR ($4::text IS NOT NULL AND extra_data->($6::text)->'partner'->>'vipcallLeadId' = $4))
           RETURNING id, tenant_id`,
          [JSON.stringify(partner), nextLeadStatus, byExternalId, leadId != null ? String(leadId) : null, leadTenantId, key],
        );
      let res: any;
      if (forwarded && !company) {
        res = await update('platformAroundhome', ownId);
      } else {
        res = await update('aroundhomeDelivery', ownId);
        // only VIP Call's own number known: may be a forwarded company lead as well
        if (res.rows.length === 0 && !company && !ownId && leadId != null) res = await update('platformAroundhome', null);
      }
      for (const row of res.rows) {
        await this.db
          .query(
            `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
             VALUES ($1, $2, $3, $4, 'SYSTEM', $5)`,
            [randomUUID(), row.id, row.tenant_id, forwarded ? 'PLATFORM_AROUNDHOME_STATUS' : 'AROUNDHOME_STATUS', JSON.stringify(partner)],
          )
          .catch(() => undefined);
      }
      if (res.rows.length === 0) {
        this.logger.warn(`[VIPCALL WEBHOOK] No lead found for ${externalId || leadId}`);
      }
    }

    // Record in Connectors Log for UI visibility at /api-webhooks
    const log = this.connectors.recordCallbackLog('vipcalldialer.com', {
      event: eventType,
      leadId,
      externalId,
      status: newStatus,
      money,
      signatureVerified: signatureValid,
      signatureReason,
      deliveryId,
      rawPayload: rawData,
      receivedAt: new Date().toISOString(),
    });

    return {
      ok: true,
      received: true,
      event: eventType,
      leadId,
      externalId,
      status: newStatus,
      signature: {
        verified: signatureValid,
        reason: signatureReason,
      },
      callbackLogId: log.id,
      timestamp: new Date().toISOString(),
    };
  }

  public getVipCallWebhookHealth() {
    return {
      status: 'active',
      service: 'Linkora VIP Call Dialer Webhook Receiver',
      endpoints: {
        primary: `${PUBLIC_BASE_URL}/api/webhooks/vipcall`,
        alternate: `${PUBLIC_BASE_URL}/vipcall/webhook`,
      },
      acceptedMethod: 'POST',
      acceptedFormats: ['application/json'],
      signatureHeader: 'X-LK-Signature (format: t=<unix>,v1=<hmac_sha256>)',
      secretConfigured: !!process.env.VIPCALL_WEBHOOK_SECRET,
      eventsSupported: [
        'ping',
        'lead.created',
        'lead.status_changed',
        'lead.returned',
        'lead.money_changed',
        'lead.updated',
        'schema.changed',
        'client.mode_changed',
      ],
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Evaluates criteria and returns eligible buyers ranked by priority weight and remaining daily capacity.
   */
  public findEligibleBuyers(params: {
    tenantId: string;
    projectName: string;
    postalCode: string;
    score0100: number;
    scoreBand: 'A' | 'B' | 'C' | 'D';
  }): Array<{ buyer: Buyer; criteria: BuyerCriteria }> {
    const eligible: Array<{ buyer: Buyer; criteria: BuyerCriteria }> = [];
    const postalPrefix = params.postalCode.slice(0, 2);

    for (const buyer of this.inMemoryBuyers.values()) {
      if (!buyer.isActive || buyer.tenantId !== params.tenantId) continue;
      // Leadnodes takes leads only by direct push (POST leadnodes/leads/:id/send), never through the auction
      if (buyer.id === LEADNODES_BUYER_ID) continue;
      if (buyer.deliveredToday >= buyer.dailyCap) continue;

      const criteriaList = this.inMemoryCriteria.get(buyer.id) || [];
      for (const crit of criteriaList) {
        if (!crit.isActive) continue;

        // 1. Product Match
        if (crit.projectName !== params.projectName && crit.projectName !== '*') continue;

        // 2. Score Match
        if (params.score0100 < crit.minScore || params.score0100 > crit.maxScore) continue;

        // 3. Region Match (postal prefix or wildcard)
        const regionMatch = crit.regions.includes('*') || crit.regions.includes(postalPrefix);
        if (!regionMatch) continue;

        eligible.push({ buyer, criteria: crit });
        break;
      }
    }

    // Rank by priority weight descending
    eligible.sort((a, b) => b.criteria.priorityWeight - a.criteria.priorityWeight);
    return eligible;
  }

  /**
   * Executes the Ping-Post Waterfall matching workflow for a qualified lead.
   */
  public async executePingPostWaterfall(params: {
    tenantId: string;
    leadId: string;
    leadData: Record<string, any>;
    score0100: number;
    scoreBand: 'A' | 'B' | 'C' | 'D';
  }): Promise<{
    status: 'SOLD' | 'UNSOLD_POOLED';
    winningBuyer?: Buyer;
    sale?: LeadSaleRecord;
    pingPayload: AnonymousPingPayload;
    waterfallSteps: Array<{ buyerId: string; buyerName: string; action: string; outcome: string }>;
  }> {
    const d = params.leadData || {};
    const projectName = d.project_name || d.projectName;
    const postalCode = d.postal_code || d.postalCode;
    // Never fill in customer data or consent: a lead with gaps is not offered to buyers.
    const missing = [
      !projectName && 'Projekt',
      !postalCode && 'PLZ',
      !d.city && 'Ort',
      !d.first_name && 'Vorname',
      !d.last_name && 'Nachname',
      !d.phone_e164 && 'Telefon',
      !d.consent?.optInTimestamp && 'Einwilligungsnachweis',
    ].filter(Boolean);
    if (missing.length) {
      throw new BadRequestException(`Lead unvollständig – nicht angeboten (fehlt: ${missing.join(', ')})`);
    }

    // 1. Generate Anonymous Ping Payload (Strictly ZERO PII)
    const pingPayload: AnonymousPingPayload = {
      pingId: `ping-${randomUUID()}`,
      projectType: projectName,
      postalCodePrefix: postalCode.slice(0, 2),
      region: d.city,
      scoreBand: params.scoreBand,
      score0100: params.score0100,
      hasConsentProof: true,
      ...(typeof d.is_homeowner === 'boolean' ? { isHomeowner: d.is_homeowner } : {}),
    };

    // 2. Find eligible buyers
    const eligible = this.findEligibleBuyers({
      tenantId: params.tenantId,
      projectName,
      postalCode,
      score0100: params.score0100,
      scoreBand: params.scoreBand,
    });

    const waterfallSteps: Array<{ buyerId: string; buyerName: string; action: string; outcome: string }> = [];

    // 3. Waterfall iteration
    for (const { buyer } of eligible) {
      waterfallSteps.push({
        buyerId: buyer.id,
        buyerName: buyer.name,
        action: buyer.pingEnabled ? 'PING_DISPATCHED' : 'DIRECT_POST',
        outcome: 'ACCEPTED',
      });

      // Calculate sale price via dynamic pricing engine
      const quote = this.pricingEngine.calculateQuote({
        projectName,
        scoreBand: params.scoreBand,
      });

      // 4. Dispatch Full Post payload exclusively to winning buyer
      const postPayload: FullPostPayload = {
        postId: `post-${randomUUID()}`,
        leadId: params.leadId,
        firstName: d.first_name,
        lastName: d.last_name,
        phoneE164: d.phone_e164,
        email: d.email || '',
        street: [d.street, d.house_number].filter(Boolean).join(' '),
        city: d.city,
        postalCode,
        projectType: projectName,
        answers: d.answers || {},
        consentProof: {
          optInTimestamp: d.consent.optInTimestamp,
          consentTextVersion: d.consent.consentTextVersion || '',
          source: d.consent.source || '',
        },
      };

      // Deliver via Region Connector DE – a failed delivery is not a sale
      const delivery = await this.connectors.deliverToGermanBuyer(buyer, postPayload);
      if (!delivery.success) {
        waterfallSteps[waterfallSteps.length - 1].outcome = `DELIVERY_FAILED (${delivery.statusCode})`;
        continue;
      }

      // Increment buyer deliveries
      buyer.deliveredToday += 1;
      buyer.deliveredThisMonth += 1;
      buyer.totalDelivered += 1;

      // 5. Create Lead Sale Record (MANDATORY SEPARATION from leads)
      const returnExpires = new Date();
      returnExpires.setDate(returnExpires.getDate() + buyer.returnWindowDays);

      const sale: LeadSaleRecord = {
        id: `sale-${randomUUID()}`,
        tenantId: params.tenantId,
        leadId: params.leadId,
        buyerId: buyer.id,
        buyerName: buyer.name,
        salePrice: quote.finalPrice,
        currency: 'EUR',
        exclusivity: 'EXCLUSIVE',
        status: 'COMPLETED',
        soldAt: new Date().toISOString(),
        returnStatus: 'NONE',
        returnWindowExpiresAt: returnExpires.toISOString(),
      };

      this.inMemorySales.unshift(sale);

      // 6. Record Double-Entry Ledger Transaction
      this.walletLedger.applyLedgerTransaction({
        tenantId: params.tenantId,
        walletId: params.tenantId,
        txType: 'LEAD_SALE_CREDIT',
        amount: quote.finalPrice,
        referenceType: 'LEAD_SALE',
        referenceId: sale.id,
        idempotencyKey: `sale-credit-${sale.id}`,
        description: `Verkauf von Lead ${params.leadId.slice(0, 8)} (Band ${params.scoreBand}) an ${buyer.name}`,
      });

      return {
        status: 'SOLD',
        winningBuyer: buyer,
        sale,
        pingPayload,
        waterfallSteps,
      };
    }

    // Unsold leads go to quality resale pool
    return {
      status: 'UNSOLD_POOLED',
      pingPayload,
      waterfallSteps: [
        {
          buyerId: 'none',
          buyerName: 'Resale Pool',
          action: 'WATERFALL_EXHAUSTED',
          outcome: 'POOLED',
        },
      ],
    };
  }

  /**
   * SPEC REQUIREMENT: Proves that a lead can be sold a SECOND TIME without schema changes.
   */
  public executeSecondarySale(params: {
    tenantId: string;
    leadId: string;
    secondaryBuyerId: string;
    discountFactor?: number;
  }): LeadSaleRecord {
    const buyer = this.getBuyer(params.tenantId, params.secondaryBuyerId);
    const existingSales = this.inMemorySales.filter((s) => s.leadId === params.leadId);

    const discount = params.discountFactor || 0.75; // 25% discount for semi-exclusive 2nd sale
    const baseQuote = this.pricingEngine.calculateQuote({ scoreBand: 'A' });
    const finalPrice = Number((baseQuote.finalPrice * discount).toFixed(2));

    const returnExpires = new Date();
    returnExpires.setDate(returnExpires.getDate() + buyer.returnWindowDays);

    // Multi-Sale: Insert new row in lead_sales referencing the exact same leadId!
    const secondSale: LeadSaleRecord = {
      id: `sale-second-${randomUUID()}`,
      tenantId: params.tenantId,
      leadId: params.leadId,
      buyerId: buyer.id,
      buyerName: buyer.name,
      salePrice: finalPrice,
      currency: 'EUR',
      exclusivity: 'SEMI_EXCLUSIVE',
      status: 'COMPLETED',
      soldAt: new Date().toISOString(),
      returnStatus: 'NONE',
      returnWindowExpiresAt: returnExpires.toISOString(),
    };

    this.inMemorySales.unshift(secondSale);

    // Credit platform ledger
    this.walletLedger.applyLedgerTransaction({
      tenantId: params.tenantId,
      walletId: params.tenantId,
      txType: 'LEAD_SALE_CREDIT',
      amount: finalPrice,
      referenceType: 'LEAD_SALE',
      referenceId: secondSale.id,
      idempotencyKey: `sale-second-credit-${secondSale.id}`,
      description: `Zweitvermarktung (Semi-Exklusiv #${existingSales.length + 1}) für Lead ${params.leadId.slice(0, 8)} an ${buyer.name}`,
    });

    return secondSale;
  }

  /**
   * Returns & Credit Notes Workflow: Buyer flags defective lead -> refund issued -> lead back to pool.
   */
  public processReturn(params: {
    tenantId: string;
    leadSaleId: string;
    buyerId: string;
    reasonCode: ReturnRequest['reasonCode'];
    reasonDetail?: string;
  }): { returnRecord: ReturnRequest; creditNote: CreditNoteRecord } {
    const sale = this.inMemorySales.find((s) => s.id === params.leadSaleId);
    if (!sale) {
      throw new NotFoundException(`Verkaufstransaktion ${params.leadSaleId} nicht gefunden.`);
    }

    const buyer = this.getBuyer(params.tenantId, params.buyerId);

    // 1. Check Return Window (default 7 days)
    const now = new Date();
    const expiry = new Date(sale.returnWindowExpiresAt);
    if (now > expiry) {
      throw new BadRequestException(
        `Rückgabefrist abgelaufen. Gültig bis ${expiry.toLocaleDateString('de-DE')}.`
      );
    }

    // 2. Check Buyer Maximum Return Rate Cap (default 15%)
    const currentReturnRate = buyer.totalDelivered > 0 ? (buyer.totalReturned / buyer.totalDelivered) * 100 : 0;
    if (currentReturnRate >= buyer.maxReturnRatePercent) {
      throw new BadRequestException(
        `Maximale Rücklaufquote von ${buyer.maxReturnRatePercent}% für Abnehmer '${buyer.name}' erreicht (aktuell: ${currentReturnRate.toFixed(1)}%).`
      );
    }

    // 3. Approve Return
    buyer.totalReturned += 1;
    sale.status = 'RETURNED';
    sale.returnStatus = 'APPROVED';

    const returnRecord: ReturnRequest = {
      id: `ret-${randomUUID()}`,
      tenantId: params.tenantId,
      leadSaleId: sale.id,
      buyerId: buyer.id,
      reasonCode: params.reasonCode,
      reasonDetail: params.reasonDetail,
      status: 'APPROVED',
      refundAmount: sale.salePrice,
      createdAt: new Date().toISOString(),
    };
    this.inMemoryReturns.unshift(returnRecord);

    // 4. Generate Official Credit Note (Gutschrift)
    const creditNoteNumber = `GS-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const creditNote: CreditNoteRecord = {
      id: `cn-${randomUUID()}`,
      tenantId: params.tenantId,
      buyerId: buyer.id,
      returnId: returnRecord.id,
      creditNoteNumber,
      amount: sale.salePrice,
      currency: 'EUR',
      issuedAt: new Date().toISOString(),
    };
    this.inMemoryCreditNotes.unshift(creditNote);

    // 5. Apply Refund to Ledger
    this.walletLedger.applyLedgerTransaction({
      tenantId: params.tenantId,
      walletId: params.tenantId,
      txType: 'REFUND_CREDIT',
      amount: -sale.salePrice, // Deduct from platform revenue
      referenceType: 'RETURN',
      referenceId: returnRecord.id,
      idempotencyKey: `refund-ledger-${returnRecord.id}`,
      description: `Gutschrift ${creditNoteNumber} für berechtigten Rückläufer (${params.reasonCode}) an ${buyer.name}`,
    });

    return { returnRecord, creditNote };
  }

  public getSales(tenantId: string): LeadSaleRecord[] {
    return this.inMemorySales.filter((s) => s.tenantId === tenantId);
  }

  public getReturns(tenantId: string): ReturnRequest[] {
    return this.inMemoryReturns.filter((r) => r.tenantId === tenantId);
  }

  public getCreditNotes(tenantId: string): CreditNoteRecord[] {
    return this.inMemoryCreditNotes.filter((c) => c.tenantId === tenantId);
  }

  /** High-quality leads (score band A/B) that may be resold – from real lead scores. */
  public async getQualityPool(tenantId: string) {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT DISTINCT ON (l.id) l.id, l.first_name, l.last_name, l.city, l.postal_code, p.name AS product,
              s.score_band, s.score_0_100
       FROM leads l
       JOIN lead_scores s ON s.lead_id = l.id
       LEFT JOIN projects p ON p.id = l.project_id
       WHERE l.tenant_id = $1 AND s.score_band IN ('A', 'B') AND l.consent_verified = true AND l.dnc_flag = false
       ORDER BY l.id, s.created_at DESC
       LIMIT 200`,
      [tenantId],
    );
    return res.rows.map((r: any) => {
      return {
        leadId: r.id,
        customerName: `${r.first_name} ${r.last_name}`,
        city: `${r.city || ''} (${r.postal_code || ''})`,
        product: r.product,
        scoreBand: r.score_band,
        score0100: Number(r.score_0_100),
        initialSalePrice: null,
        resalePriceRecommended: null,
        salesCount: this.inMemorySales.filter((s) => s.leadId === r.id).length,
        eligibleForResale: true,
      };
    });
  }
}
