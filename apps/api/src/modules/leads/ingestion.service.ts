import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { normalizePhoneNumber, LeadIngestInput, ProvenanceInput } from '@linkora/shared';

export interface IngestionBatchResult {
  batchId: string;
  isDuplicateBatch: boolean;
  totalRows: number;
  acceptedRows: number;
  duplicateRows: number;
  quarantinedRows: number;
  quarantineIds: string[];
  createdLeadIds: string[];
}

export interface IngestSingleRowResult {
  success: boolean;
  leadId?: string;
  isDuplicate?: boolean;
  isQuarantined?: boolean;
  quarantineId?: string;
  error?: string;
  consentVerified: boolean;
  dncFlag: boolean;
  phoneE164?: string;
}

// In-memory fallback stores
export const memoryBatches = new Map<string, IngestionBatchResult>();
export const memoryLeads = new Map<string, any>();
export const memoryQuarantine = new Map<string, any>();
export const memoryProvenance = new Map<string, any[]>();
export const memoryEvents = new Map<string, any[]>();

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Check batch idempotency using file hash or idempotency key.
   */
  async checkBatchIdempotency(tenantId: string, fileHash: string): Promise<IngestionBatchResult | null> {
    const memoryKey = `${tenantId}:${fileHash}`;
    if (memoryBatches.has(memoryKey)) {
      return memoryBatches.get(memoryKey)!;
    }

    try {
      const res = await this.db.query(
        `SELECT id, total_rows, accepted_rows, duplicate_rows, quarantined_rows, status
         FROM lead_batches
         WHERE tenant_id = $1 AND file_hash = $2
         LIMIT 1`,
        [tenantId, fileHash]
      );

      if (res.rows.length > 0) {
        const batch = res.rows[0];
        const result: IngestionBatchResult = {
          batchId: batch.id,
          isDuplicateBatch: true,
          totalRows: batch.total_rows,
          acceptedRows: batch.accepted_rows,
          duplicateRows: batch.duplicate_rows,
          quarantinedRows: batch.quarantined_rows,
          quarantineIds: [],
          createdLeadIds: [],
        };
        memoryBatches.set(memoryKey, result);
        return result;
      }
    } catch {
      // DB offline, rely on memory store
    }

    return null;
  }

  /**
   * Records a new batch.
   */
  async createBatch(
    tenantId: string,
    fileHash: string,
    fileName: string,
    channel: string,
    totalRows: number,
  ): Promise<string> {
    const batchId = randomUUID();
    try {
      await this.db.query(
        `INSERT INTO lead_batches (id, tenant_id, file_name, file_hash, channel, total_rows, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'PROCESSING')`,
        [batchId, tenantId, fileName, fileHash, channel, totalRows]
      );
    } catch {
      // DB offline
    }
    return batchId;
  }

  /**
   * Updates batch totals.
   */
  async finalizeBatch(
    tenantId: string,
    batchId: string,
    fileHash: string,
    accepted: number,
    duplicates: number,
    quarantined: number,
    quarantineIds: string[],
    createdLeadIds: string[],
  ): Promise<IngestionBatchResult> {
    const total = accepted + duplicates + quarantined;
    const result: IngestionBatchResult = {
      batchId,
      isDuplicateBatch: false,
      totalRows: total,
      acceptedRows: accepted,
      duplicateRows: duplicates,
      quarantinedRows: quarantined,
      quarantineIds,
      createdLeadIds,
    };

    memoryBatches.set(`${tenantId}:${fileHash}`, result);

    try {
      await this.db.query(
        `UPDATE lead_batches
         SET accepted_rows = $1, duplicate_rows = $2, quarantined_rows = $3, status = 'COMPLETED'
         WHERE id = $4`,
        [accepted, duplicates, quarantined, batchId]
      );
    } catch {
      // DB offline
    }

    return result;
  }

  /**
   * Ingest a single lead row with all validation, phone normalization, dedup, DNC, consent checks, and quarantine routing.
   */
  async ingestLeadRow(
    tenantId: string,
    input: LeadIngestInput,
    options: {
      batchId?: string;
      channel?: string;
      actorId?: string;
      rawPayload?: any;
    } = {}
  ): Promise<IngestSingleRowResult> {
    const rawData = options.rawPayload || input;
    const errors: string[] = [];

    // 1. Mandatory Name Validation
    if (!input.firstName?.trim()) {
      errors.push('Vorname ist ein Pflichtfeld');
    }
    if (!input.lastName?.trim()) {
      errors.push('Nachname ist ein Pflichtfeld');
    }

    // 2. Phone Normalization (E.164 via google-libphonenumber)
    const phoneResult = normalizePhoneNumber(input.phone, input.phoneCountry || 'DE');
    if (!phoneResult.isValid) {
      errors.push(`Ungültige Telefonnummer: ${phoneResult.error || 'Entspricht nicht dem E.164 Standard'}`);
    }

    // If critical validation fails -> Route to Quarantine (Never silently delete!)
    if (errors.length > 0) {
      const quarantineId = await this.saveToQuarantine(tenantId, options.batchId, rawData, errors);
      return {
        success: false,
        isQuarantined: true,
        quarantineId,
        error: errors.join(', '),
        consentVerified: false,
        dncFlag: false,
      };
    }

    const phoneE164 = phoneResult.e164;
    const lineType = phoneResult.lineType;

    // 3. DNC (Suppression) Check
    const isDnc = await this.checkDnc(tenantId, phoneE164);

    // 4. Consent & Provenance Verification
    // SPEC.md: Source, campaign, opt-in timestamp, consent text + version, consent channel are required.
    // If missing -> flag consent_verified = false (cannot be dialed or sold!)
    const prov = input.provenance;
    let consentVerified = false;

    if (
      prov &&
      prov.source?.trim() &&
      prov.optInTimestamp &&
      prov.consentText &&
      prov.consentText.trim().length >= 10 &&
      prov.consentChannel
    ) {
      consentVerified = true;
    }

    // 5. Deduplication Check (Per project and phone within tenant - each project is its own lead)
    const existingLead = await this.findExistingLead(tenantId, phoneE164, input.projectId);

    if (existingLead) {
      // Merge Provenance into existing lead: One lead, multiple provenance records
      await this.saveProvenance(tenantId, existingLead.id, prov, options.channel || 'MERGED_SOURCE');
      await this.recordLeadEvent(tenantId, existingLead.id, 'LEAD_MERGED', {
        reason: 'Duplicate phone and project match, added new provenance source',
        source: prov?.source || 'UNKNOWN',
      });

      return {
        success: true,
        leadId: existingLead.id,
        isDuplicate: true,
        phoneE164,
        consentVerified: existingLead.consent_verified || consentVerified,
        dncFlag: existingLead.dnc_flag || isDnc,
      };
    }

    // 6. Create New Lead
    const leadId = randomUUID();
    const projectInfo: Record<string, { name: string; slug: string; icon: string }> = {
      'cccccccc-0000-0000-0000-000000000001': { name: 'Photovoltaik', slug: 'photovoltaik', icon: 'Sun' },
      'cccccccc-0000-0000-0000-000000000002': { name: 'Wärmepumpe', slug: 'waermepumpe', icon: 'Flame' },
      'cccccccc-0000-0000-0000-000000000003': { name: 'Treppenlift', slug: 'treppenlift', icon: 'MoveUp' },
      'cccccccc-0000-0000-0000-000000000004': { name: 'Badsanierung', slug: 'badsanierung', icon: 'Bath' },
      'cccccccc-0000-0000-0000-000000000005': { name: 'Elektromobil', slug: 'elektromobil', icon: 'Zap' },
      'cccccccc-0000-0000-0000-000000000006': { name: 'Hausnotruf', slug: 'hausnotruf', icon: 'BellRing' },
      'cccccccc-0000-0000-0000-000000000007': { name: 'Hanse Wasserfilter', slug: 'hansewasserfilter', icon: 'Droplets' },
    };
    const proj = projectInfo[input.projectId] || {
      name: (rawData as any)?.projectName || 'Photovoltaik',
      slug: ((rawData as any)?.projectName || 'Photovoltaik').toLowerCase(),
      icon: 'Sun',
    };

    const newLead = {
      id: leadId,
      tenantId,
      tenant_id: tenantId,
      batchId: options.batchId || null,
      batch_id: options.batchId || null,
      projectId: input.projectId,
      project_id: input.projectId,
      firstName: input.firstName.trim(),
      first_name: input.firstName.trim(),
      lastName: input.lastName.trim(),
      last_name: input.lastName.trim(),
      phoneRaw: input.phone.trim(),
      phone_raw: input.phone.trim(),
      phoneE164,
      phone_e164: phoneE164,
      phoneCountry: phoneResult.countryCode || 'DE',
      phone_country: phoneResult.countryCode || 'DE',
      lineType,
      line_type: lineType,
      email: input.email?.trim() || null,
      postalCode: input.postalCode?.trim() || null,
      postal_code: input.postalCode?.trim() || null,
      city: input.city?.trim() || null,
      street: input.street?.trim() || null,
      houseNumber: input.houseNumber?.trim() || null,
      house_number: input.houseNumber?.trim() || null,
      status: 'NEW',
      consentVerified,
      consent_verified: consentVerified,
      dncFlag: isDnc,
      dnc_flag: isDnc,
      project_name: proj.name,
      projectName: proj.name,
      project_slug: proj.slug,
      projectSlug: proj.slug,
      project_icon: proj.icon,
      projectIcon: proj.icon,
      formattedAnswers: (rawData as any)?.formattedAnswers || [],
      answers: input.answers || {},
      notiz: (rawData as any)?.notiz || (rawData as any)?.notes || null,
      notes: (rawData as any)?.notes || (rawData as any)?.notiz || null,
      audioFileName: (rawData as any)?.audioFileName || null,
      extraData: (input.extraData || {}) as Record<string, any>,
      createdAt: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    // Questionnaire answers, notes etc. are stored with the lead (lead_answers needs question ids
    // that the free-form agent questionnaire does not have).
    const raw: any = rawData || {};
    const extraData = {
      ...(input.extraData || {}),
      ...(input.answers && Object.keys(input.answers).length > 0 ? { answers: input.answers } : {}),
      ...(Array.isArray(raw.formattedAnswers) && raw.formattedAnswers.length > 0 ? { formattedAnswers: raw.formattedAnswers } : {}),
      ...(raw.notes || raw.notiz ? { notes: raw.notes || raw.notiz } : {}),
      ...(raw.salutation ? { anrede: raw.salutation } : {}),
      ...(raw.audioFileName ? { audioFileName: raw.audioFileName } : {}),
      ...(raw.callbackAt ? { callbackAt: raw.callbackAt } : {}),
      // Who entered the lead (used for agent rankings)
      ...(options.actorId && /^[0-9a-f-]{36}$/i.test(options.actorId) ? { createdBy: options.actorId } : {}),
    };
    newLead.extraData = extraData;

    if (!isDatabaseConfigured()) {
      memoryLeads.set(leadId, newLead);
    }

    try {
      await this.db.query(
        `INSERT INTO leads (
           id, tenant_id, batch_id, project_id, first_name, last_name,
           phone_raw, phone_e164, phone_country, line_type, email,
           postal_code, city, street, house_number, status,
           consent_verified, dnc_flag, extra_data
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
        [
          leadId,
          tenantId,
          options.batchId || null,
          input.projectId,
          newLead.firstName,
          newLead.lastName,
          newLead.phoneRaw,
          phoneE164,
          newLead.phoneCountry,
          lineType,
          newLead.email,
          newLead.postalCode,
          newLead.city,
          newLead.street,
          newLead.houseNumber,
          newLead.status,
          consentVerified,
          isDnc,
          JSON.stringify(extraData),
        ]
      );
    } catch (dbErr) {
      if (isDatabaseConfigured()) {
        // Never pretend success: the lead would only exist in this server's memory and vanish
        this.logger.error(`Lead insert failed: ${dbErr}`);
        throw new InternalServerErrorException('Lead konnte nicht gespeichert werden.');
      }
      this.logger.warn(`No database configured, lead kept in memory only: ${dbErr}`);
    }

    // 7. Save Provenance & Consent
    if (prov) {
      await this.saveProvenance(tenantId, leadId, prov, options.channel || 'INGEST_API');
      if (consentVerified) {
        await this.saveConsentRecord(tenantId, leadId, prov.consentChannel);
      }
    }

    // 8. Questionnaire answers are stored in leads.extra_data (see above)

    // 9. Timeline Event & Audit Log
    await this.recordLeadEvent(tenantId, leadId, 'LEAD_CREATED', {
      source: prov?.source || 'DIRECT_INGEST',
      consentVerified,
      dncFlag: isDnc,
    });

    await this.auditService.log({
      tenantId,
      actorId: options.actorId || null,
      actorType: options.actorId ? 'USER' : 'SYSTEM',
      action: 'LEAD_INGEST',
      entityTable: 'leads',
      entityId: leadId,
      diff: { firstName: newLead.firstName, lastName: newLead.lastName, phoneE164 },
    });

    return {
      success: true,
      leadId,
      isDuplicate: false,
      isQuarantined: false,
      consentVerified,
      dncFlag: isDnc,
      phoneE164,
    };
  }

  /**
   * Save malformed row into quarantine table. Never delete!
   */
  async saveToQuarantine(
    tenantId: string,
    batchId: string | undefined,
    rawData: any,
    errors: string[]
  ): Promise<string> {
    const qId = randomUUID();
    const record = {
      id: qId,
      tenantId,
      batchId: batchId || null,
      rawData,
      errorReasons: errors,
      status: 'PENDING_REVIEW',
      createdAt: new Date().toISOString(),
    };

    memoryQuarantine.set(qId, record);

    try {
      await this.db.query(
        `INSERT INTO quarantine_records (id, tenant_id, batch_id, raw_data, error_reasons, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING_REVIEW')`,
        [qId, tenantId, batchId || null, JSON.stringify(rawData), JSON.stringify(errors)]
      );
    } catch {
      // Memory fallback
    }

    return qId;
  }

  /**
   * Check DNC suppression table.
   */
  async checkDnc(tenantId: string, phoneE164: string): Promise<boolean> {
    try {
      const res = await this.db.query(
        `SELECT id FROM dnc_entries
         WHERE (tenant_id = $1 OR scope = 'GLOBAL')
           AND phone_e164 = $2
           AND (expires_at IS NULL OR expires_at > NOW())
         LIMIT 1`,
        [tenantId, phoneE164]
      );
      return res.rows.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Find existing lead for dedup (checking tenant, phone, and optional projectId).
   */
  async findExistingLead(tenantId: string, phoneE164: string, projectId?: string): Promise<any | null> {
    // Check memory first
    for (const l of memoryLeads.values()) {
      const matchProject = !projectId || l.projectId === projectId || l.project_id === projectId;
      if (l.tenantId === tenantId && (l.phoneE164 === phoneE164 || l.phone_e164 === phoneE164) && matchProject) {
        return l;
      }
    }

    try {
      let sql = `SELECT id, tenant_id, phone_e164, consent_verified, dnc_flag
         FROM leads
         WHERE tenant_id = $1 AND phone_e164 = $2`;
      const params: any[] = [tenantId, phoneE164];
      if (projectId) {
        sql += ` AND project_id = $3`;
        params.push(projectId);
      }
      sql += ` LIMIT 1`;
      const res = await this.db.query(sql, params);
      return res.rows[0] || null;
    } catch {
      return null;
    }
  }

  private async saveProvenance(tenantId: string, leadId: string, prov?: ProvenanceInput, defaultSource?: string) {
    const provId = randomUUID();
    const source = prov?.source || defaultSource || 'UNKNOWN';
    const optIn = prov?.optInTimestamp ? new Date(prov.optInTimestamp).toISOString() : new Date().toISOString();
    const consentText = prov?.consentText || 'Standard advertising consent statement';
    const channel = prov?.consentChannel || 'ONLINE_FORM';

    const pRecord = {
      id: provId,
      leadId,
      tenantId,
      source,
      campaignName: prov?.campaignName || null,
      optInTimestamp: optIn,
      ipAddress: prov?.ipAddress || null,
      landingPageUrl: prov?.landingPageUrl || null,
      consentText,
      consentVersion: prov?.consentVersion || 'v1.0',
      consentChannel: channel,
      createdAt: new Date().toISOString(),
    };

    const existing = memoryProvenance.get(leadId) || [];
    existing.push(pRecord);
    memoryProvenance.set(leadId, existing);

    try {
      await this.db.query(
        `INSERT INTO lead_provenance (
           id, lead_id, tenant_id, source, campaign_name, opt_in_timestamp,
           ip_address, landing_page_url, consent_text, consent_version, consent_channel
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          provId,
          leadId,
          tenantId,
          source,
          pRecord.campaignName,
          optIn,
          pRecord.ipAddress,
          pRecord.landingPageUrl,
          consentText,
          pRecord.consentVersion,
          channel,
        ]
      );
    } catch {
      // Memory fallback
    }
  }

  private async saveConsentRecord(tenantId: string, leadId: string, channel: string) {
    try {
      await this.db.query(
        `INSERT INTO lead_consents (id, lead_id, tenant_id, consent_type, channel, granted_at, is_valid)
         VALUES ($1, $2, $3, 'MARKETING_CALLS', $4, NOW(), true)`,
        [randomUUID(), leadId, tenantId, channel]
      );
    } catch {
      // Memory fallback
    }
  }

  private async saveAnswers(tenantId: string, leadId: string, answers: Record<string, any>) {
    for (const [key, val] of Object.entries(answers)) {
      try {
        await this.db.query(
          `INSERT INTO lead_answers (id, lead_id, value_raw, value_normalized)
           VALUES ($1, $2, $3, $4)`,
          [randomUUID(), leadId, String(val), JSON.stringify(val)]
        );
      } catch {
        // Fallback
      }
    }
  }

  private async recordLeadEvent(tenantId: string, leadId: string, eventType: string, payload: any) {
    const event = {
      id: randomUUID(),
      leadId,
      tenantId,
      eventType,
      payload,
      createdAt: new Date().toISOString(),
    };

    const existing = memoryEvents.get(leadId) || [];
    existing.push(event);
    memoryEvents.set(leadId, existing);

    try {
      await this.db.query(
        `INSERT INTO lead_events (id, lead_id, tenant_id, event_type, actor_type, payload)
         VALUES ($1, $2, $3, $4, 'SYSTEM', $5)`,
        [event.id, leadId, tenantId, eventType, JSON.stringify(payload)]
      );
    } catch {
      // Fallback
    }
  }

  // Quarantine query helper
  async getQuarantineRecords(tenantId: string) {
    try {
      const res = await this.db.query(
        `SELECT id, batch_id, raw_data, error_reasons, status, created_at
         FROM quarantine_records
         WHERE tenant_id = $1
         ORDER BY created_at DESC`,
        [tenantId]
      );
      if (res.rows.length > 0) {
        return res.rows;
      }
    } catch {
      // DB offline
    }

    const list = [];
    for (const q of memoryQuarantine.values()) {
      if (q.tenantId === tenantId) {
        list.push(q);
      }
    }
    return list;
  }
}
