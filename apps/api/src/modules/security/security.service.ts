import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem } from '../../common/services/request-context.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { decryptJson, encryptJson } from '../../common/security/secret-box.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../../common/security/totp.js';
import { AuditService } from '../audit/audit.service.js';

/** Current versions of the platform terms (AGB) and the data processing agreement (AVV). */
export function legalVersions(): Record<'AGB' | 'AVV', string> {
  return {
    AGB: process.env.LEGAL_AGB_VERSION || '2026-12',
    AVV: process.env.LEGAL_AVV_VERSION || '2026-12',
  };
}

export interface RequestInfo {
  ip?: string | null;
  userAgent?: string | null;
}

/** Actions of the platform operator on a company's data (shown to the company). */
export const ACCESS_ACTIONS: Record<string, string> = {
  PLATFORM_VIEW_LEAD: 'Lead-Akte angesehen',
  PLATFORM_LIST_LEADS: 'Lead-Liste angesehen',
  PLATFORM_EXPORT_LEADS: 'Leads exportiert (Excel)',
  PLATFORM_FORWARD_LEAD: 'An Abnehmer weitergeleitet',
  PLATFORM_REVIEW_LEAD: 'Status festgelegt',
};

const ipOf = (ip?: string | null) => {
  const v = String(ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
  return /^[0-9a-f.:]{3,45}$/i.test(v) ? v : null;
};

@Injectable()
export class SecurityService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  // ------------------------------------------------------------------ two-factor sign-in

  private async userRow(userId: string) {
    const r = await this.db.query(
      `SELECT id, email, tenant_id, totp_enabled, totp_secret_enc, totp_recovery, totp_enabled_at FROM users WHERE id = $1`,
      [userId],
    );
    if (!r.rows[0]) throw new BadRequestException('Benutzer nicht gefunden.');
    return r.rows[0];
  }

  async twoFactorStatus(userId: string) {
    const u = await this.userRow(userId);
    return {
      enabled: !!u.totp_enabled,
      enabledAt: u.totp_enabled_at ? new Date(u.totp_enabled_at).toISOString() : null,
      recoveryCodesLeft: Array.isArray(u.totp_recovery) ? u.totp_recovery.length : 0,
    };
  }

  /** Step 1: new secret (not active until a code from the app is confirmed). */
  async twoFactorSetup(userId: string) {
    const u = await this.userRow(userId);
    if (u.totp_enabled) throw new BadRequestException('Die Zwei-Faktor-Anmeldung ist bereits aktiv.');
    const secret = generateTotpSecret();
    await this.db.query(`UPDATE users SET totp_secret_enc = $2 WHERE id = $1`, [userId, encryptJson({ secret })]);
    return { secret, otpauthUrl: otpauthUrl('Linkora', u.email, secret) };
  }

  /** Step 2: first code from the app; returns the one-time recovery codes (shown once). */
  async twoFactorEnable(userId: string, code: string) {
    const u = await this.userRow(userId);
    if (u.totp_enabled) throw new BadRequestException('Die Zwei-Faktor-Anmeldung ist bereits aktiv.');
    const secret = decryptJson<{ secret: string }>(u.totp_secret_enc)?.secret;
    if (!secret) throw new BadRequestException('Bitte zuerst die Einrichtung starten.');
    if (!verifyTotp(secret, code)) throw new BadRequestException('Der Code stimmt nicht. Bitte den aktuellen Code aus der App eingeben.');
    const { codes, hashes } = generateRecoveryCodes();
    await this.db.query(
      `UPDATE users SET totp_enabled = true, totp_enabled_at = NOW(), totp_recovery = $2::jsonb WHERE id = $1`,
      [userId, JSON.stringify(hashes)],
    );
    await this.log(u.tenant_id, userId, 'AUTH_MFA_ENABLED', 'users', userId, {});
    return { enabled: true, recoveryCodes: codes };
  }

  /** Turning it off needs a current code (or a recovery code). */
  async twoFactorDisable(userId: string, code: string) {
    const u = await this.userRow(userId);
    if (!u.totp_enabled) return { enabled: false };
    const secret = decryptJson<{ secret: string }>(u.totp_secret_enc)?.secret || '';
    const recovery: string[] = Array.isArray(u.totp_recovery) ? u.totp_recovery : [];
    if (!verifyTotp(secret, code) && !recovery.includes(hashRecoveryCode(code))) {
      throw new BadRequestException('Der Code stimmt nicht.');
    }
    await this.db.query(
      `UPDATE users SET totp_enabled = false, totp_secret_enc = NULL, totp_recovery = NULL, totp_enabled_at = NULL WHERE id = $1`,
      [userId],
    );
    await this.log(u.tenant_id, userId, 'AUTH_MFA_DISABLED', 'users', userId, {});
    return { enabled: false };
  }

  // ------------------------------------------------------------------ AGB / AVV

  /**
   * Companies on the platform must accept the current AGB and AVV (once per company, by an
   * administrator). Returns what is still missing.
   */
  async legalStatus(tenantId: string, role?: string) {
    const versions = legalVersions();
    if (!isDatabaseConfigured() || isPlatformTenant(tenantId)) return { required: false, missing: [], versions, accepted: [] };
    const t = await this.db.query(`SELECT is_platform_customer FROM tenants WHERE id = $1`, [tenantId]);
    if (!t.rows[0]?.is_platform_customer) return { required: false, missing: [], versions, accepted: [] };
    const r = await this.db.query(
      // the newest acceptance per document, preferring the current version
      `SELECT DISTINCT ON (document) document, version, accepted_at, user_email
         FROM legal_acceptances WHERE tenant_id = $1
        ORDER BY document, (document = 'AGB' AND version = $2 OR document = 'AVV' AND version = $3) DESC, accepted_at DESC`,
      [tenantId, versions.AGB, versions.AVV],
    );
    const accepted = r.rows.map((x: any) => ({ document: x.document, version: x.version, acceptedAt: x.accepted_at, by: x.user_email }));
    const missing = (Object.keys(versions) as ('AGB' | 'AVV')[]).filter(
      (d) => !accepted.some((a: any) => a.document === d && a.version === versions[d]),
    );
    const isAdmin = ['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(role || ''));
    return { required: missing.length > 0, canAccept: isAdmin, missing, versions, accepted };
  }

  async acceptLegal(
    tenantId: string,
    user: { id?: string; sub?: string; email?: string },
    documents: string[],
    req: RequestInfo = {},
  ) {
    const versions = legalVersions();
    const docs = Array.from(new Set((documents || []).map((d) => String(d).toUpperCase()))).filter((d) => d === 'AGB' || d === 'AVV');
    if (!docs.length) throw new BadRequestException('Keine Dokumente angegeben.');
    const userId = user?.id || user?.sub || null;
    for (const d of docs) {
      await this.db.query(
        `INSERT INTO legal_acceptances (tenant_id, user_id, user_email, document, version, client_ip, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [tenantId, userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null, user?.email || null, d, versions[d as 'AGB' | 'AVV'], ipOf(req.ip), String(req.userAgent || '').slice(0, 500) || null],
      );
    }
    if (userId) await this.log(tenantId, userId, 'LEGAL_ACCEPTED', 'tenants', tenantId, { documents: docs, versions }, req);
    return this.legalStatus(tenantId, 'COMPANY_ADMIN');
  }

  /** AGB/AVV acceptance per company (platform overview). */
  async legalOverview() {
    if (!isDatabaseConfigured()) return [];
    const versions = legalVersions();
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT t.id AS tenant_id, a.document, a.version, MAX(a.accepted_at) AS accepted_at
           FROM tenants t JOIN legal_acceptances a ON a.tenant_id = t.id
          WHERE t.is_platform_customer = true
          GROUP BY t.id, a.document, a.version`,
      ),
    );
    const out: Record<string, { AGB: string | null; AVV: string | null }> = {};
    for (const row of r.rows) {
      if (row.version !== versions[row.document as 'AGB' | 'AVV']) continue;
      out[row.tenant_id] = out[row.tenant_id] || { AGB: null, AVV: null };
      (out[row.tenant_id] as any)[row.document] = new Date(row.accepted_at).toISOString();
    }
    return out;
  }

  // ------------------------------------------------------------------ access log

  private async log(tenantId: string | null, actorId: string | null, action: string, table: string, entityId: string, diff: any, req: RequestInfo = {}) {
    if (!this.audit) return;
    try {
      await this.audit.log({
        tenantId,
        actorId: actorId && /^[0-9a-f-]{36}$/i.test(actorId) ? actorId : null,
        actorType: 'USER',
        action,
        entityTable: table,
        entityId,
        clientIp: ipOf(req.ip) || undefined,
        userAgent: req.userAgent ? String(req.userAgent).slice(0, 500) : undefined,
        diff,
      });
    } catch {
      /* logging must never block the action */
    }
  }

  /** Records an access of the platform operator to a company's data. */
  async recordPlatformAccess(
    user: { id?: string; sub?: string; email?: string } | undefined,
    tenantId: string,
    action: keyof typeof ACCESS_ACTIONS,
    entityId: string,
    details: Record<string, any> = {},
    req: RequestInfo = {},
  ) {
    await runAsSystem(() =>
      this.log(tenantId, user?.id || user?.sub || null, action, 'leads', entityId, { by: user?.email || null, ...details }, req),
    );
  }

  /** What the platform operator did with this company's data. */
  async companyAccessLog(tenantId: string, limit = 200) {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT a.id, a.action, a.entity_id, a.diff, a.created_at, l.first_name, l.last_name
           FROM audit_log a LEFT JOIN leads l ON l.id = a.entity_id AND l.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1 AND a.action LIKE 'PLATFORM\\_%'
          ORDER BY a.created_at DESC LIMIT $2`,
        [tenantId, Math.min(Math.max(limit, 1), 500)],
      ),
    );
    return r.rows.map((x: any) => ({
      id: x.id,
      action: x.action,
      label: ACCESS_ACTIONS[x.action] || x.action,
      lead: x.first_name ? `${x.first_name} ${x.last_name || ''}`.trim() : null,
      by: x.diff?.by || null,
      details: x.diff || {},
      at: new Date(x.created_at).toISOString(),
    }));
  }

  /** All accesses of the platform operator (platform view). */
  async platformAccessLog(limit = 300) {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT a.id, a.action, a.entity_id, a.diff, a.created_at, a.client_ip, t.name AS company, l.first_name, l.last_name
           FROM audit_log a JOIN tenants t ON t.id = a.tenant_id
           LEFT JOIN leads l ON l.id = a.entity_id AND l.tenant_id = a.tenant_id
          WHERE a.action LIKE 'PLATFORM\\_%' AND t.is_platform_customer = true
          ORDER BY a.created_at DESC LIMIT $1`,
        [Math.min(Math.max(limit, 1), 1000)],
      ),
    );
    return r.rows.map((x: any) => ({
      id: x.id,
      company: x.company,
      action: x.action,
      label: ACCESS_ACTIONS[x.action] || x.action,
      lead: x.first_name ? `${x.first_name} ${x.last_name || ''}`.trim() : null,
      by: x.diff?.by || null,
      ip: x.client_ip || null,
      at: new Date(x.created_at).toISOString(),
    }));
  }
}
