import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { LeadsService } from '../leads/leads.service.js';
import { VipCallDeliveryService } from '../marketplace/vipcall-delivery.service.js';
import { LeadnodesDeliveryService } from '../marketplace/leadnodes-delivery.service.js';
import { HanseService } from '../hanse/hanse.service.js';
import { legalVersions } from '../security/security.service.js';
import { getPlatformTenantId, isPlatformTenant } from '../../common/security/secrets.js';

/** Other leads (any company) of the same customer: same phone number or same e-mail address. */
const DUPLICATES_SQL = `(SELECT COUNT(*) FROM leads d WHERE d.id <> l.id
  AND COALESCE(d.extra_data->'hanseSource'->>'leadId', '') <> l.id::text
  AND COALESCE(l.extra_data->'hanseSource'->>'leadId', '') <> d.id::text
  AND ((l.phone_e164 IS NOT NULL AND l.phone_e164 <> '' AND d.phone_e164 = l.phone_e164)
    OR (l.email IS NOT NULL AND l.email <> '' AND lower(d.email) = lower(l.email))))::int`;
import { hashPassword } from '../../common/security/password.js';

/** Decisions of the platform operator about a company's lead (lead status the company sees). */
export const REVIEW_DECISIONS: Record<string, { status: string; label: string; needsReason: boolean }> = {
  CONFIRMED: { status: 'CONFIRMED', label: 'Bestätigt', needsReason: false },
  SOLD: { status: 'SOLD', label: 'Verkauft', needsReason: false },
  STORNO: { status: 'STORNO', label: 'Storno', needsReason: true },
  RETURNED: { status: 'RETURNED', label: 'Rückfrage', needsReason: true },
  OPEN: { status: 'QC_PENDING', label: 'In Prüfung', needsReason: false },
};

/** Invitation links are valid for 7 days. */
const INVITE_DAYS = 7;

export interface PlatformCustomer {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  users: number;
  activeUsers: number;
  leads: number;
  admin: { name: string; email: string; accepted: boolean; inviteExpiresAt: string | null } | null;
  directDeliveryAllowed?: boolean;
}

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'firma'
  );
}

/** Only administrators of the platform company may manage other companies. */
export function assertPlatformAdmin(user: { tenantId?: string; role?: string; mfa?: boolean } | undefined) {
  if (!user || !isPlatformTenant(user.tenantId) || !['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(user.role))) {
    throw new ForbiddenException('Nur Administratoren der Plattform dürfen Firmen verwalten.');
  }
  // Access to other companies' data requires the two-factor sign-in
  if (!user.mfa && process.env.PLATFORM_REQUIRE_2FA !== 'false') {
    throw new ForbiddenException({
      statusCode: 403,
      code: 'MFA_REQUIRED',
      message: 'Für die Plattform-Verwaltung ist die Zwei-Faktor-Anmeldung nötig. Bitte unter „Sicherheit“ einrichten und neu anmelden.',
    });
  }
}

/**
 * Companies that use Linkora for their own call center (independent tenants, invite only).
 * They are top-level tenants: no other company – including the platform operator – sees their data
 * through row level security. The operator only sees counts here.
 */
@Injectable()
export class PlatformService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly leads?: LeadsService,
    @Optional() private readonly vipcall?: VipCallDeliveryService,
    @Optional() private readonly leadnodes?: LeadnodesDeliveryService,
    @Optional() private readonly hanse?: HanseService,
  ) {}

  /**
   * Leads of all companies on the platform (not the platform company's own leads), newest first.
   * Read-only view for the platform operator.
   */
  async listCustomerLeads(
    query: { tenantId?: string; status?: string; search?: string; review?: string; page?: number; limit?: number } = {},
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    if (!isDatabaseConfigured()) return { data: [], meta: { page, limit, total: 0, totalPages: 1 }, companies: [] };
    return runAsSystem(async () => {
      const params: any[] = [];
      let where = 'WHERE t.is_platform_customer = true';
      if (query.tenantId && /^[0-9a-f-]{36}$/i.test(query.tenantId)) {
        params.push(query.tenantId);
        where += ` AND l.tenant_id = $${params.length}`;
      }
      if (query.status && query.status !== 'ALL') {
        params.push(query.status);
        where += ` AND l.status = $${params.length}`;
      }
      if (query.review === 'open') where += ` AND NOT (l.extra_data ? 'platformReview')`;
      if (query.review === 'decided') where += ` AND (l.extra_data ? 'platformReview')`;
      if (query.search && query.search.trim()) {
        params.push(`%${query.search.trim()}%`);
        const n = params.length;
        where += ` AND (l.first_name ILIKE $${n} OR l.last_name ILIKE $${n} OR l.phone_e164 ILIKE $${n}
                   OR l.email ILIKE $${n} OR l.city ILIKE $${n} OR l.postal_code ILIKE $${n} OR t.name ILIKE $${n})`;
      }
      const [rows, count, companies] = await Promise.all([
        this.db.query(
          `SELECT l.id, l.tenant_id, t.name AS tenant_name, l.first_name, l.last_name, l.phone_e164, l.email,
                  l.postal_code, l.city, l.street, l.house_number, l.status, l.consent_verified, l.dnc_flag,
                  l.created_at, p.name AS project_name, p.slug AS project_slug,
                  (l.extra_data->'aroundhomeDelivery'->>'ok') = 'true' AS sent_aroundhome,
                  (l.extra_data->'leadnodesDelivery'->>'ok') = 'true' AS sent_leadnodes,
                  l.extra_data->'platformAroundhome' AS platform_aroundhome,
                  l.extra_data->'platformLeadnodes' AS platform_leadnodes,
                  l.extra_data->'platformReview' AS platform_review,
                  l.extra_data->'hanse' AS hanse,
                  ${DUPLICATES_SQL} AS duplicates
             FROM leads l
             JOIN tenants t ON t.id = l.tenant_id
             LEFT JOIN projects p ON p.id = l.project_id
             ${where}
            ORDER BY l.created_at DESC
            LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
          params,
        ),
        this.db.query(`SELECT COUNT(*)::int AS total FROM leads l JOIN tenants t ON t.id = l.tenant_id ${where}`, params),
        this.db.query(
          `SELECT t.id, t.name, COUNT(l.id)::int AS leads,
                  COUNT(l.id) FILTER (WHERE l.created_at >= date_trunc('day', NOW()))::int AS today,
                  COUNT(l.id) FILTER (WHERE l.created_at >= date_trunc('month', NOW()))::int AS month,
                  COUNT(l.id) FILTER (WHERE l.consent_verified)::int AS with_consent,
                  COUNT(l.id) FILTER (WHERE NOT (l.extra_data ? 'platformReview'))::int AS open_review,
                  t.direct_delivery_allowed,
                  COUNT(l.id) FILTER (WHERE l.extra_data->'platformAroundhome'->>'ok' = 'true'
                                         OR l.extra_data->'platformLeadnodes'->>'ok' = 'true')::int AS forwarded,
                  COUNT(l.id) FILTER (WHERE lower(l.extra_data->'platformAroundhome'->'partner'->>'code') IN ('approved','accepted','paid','sold'))::int AS sold,
                  COUNT(l.id) FILTER (WHERE lower(l.extra_data->'platformAroundhome'->'partner'->>'code') IN ('rejected','qc_rejected','storno','duplicate'))::int AS storno,
                  COALESCE(SUM(CASE WHEN lower(l.extra_data->'platformAroundhome'->'partner'->>'code') IN ('approved','accepted','paid','sold')
                                     AND (l.extra_data->'platformAroundhome'->'partner'->'money'->>'amount') ~ '^[0-9]+(\\.[0-9]+)?$'
                                    THEN (l.extra_data->'platformAroundhome'->'partner'->'money'->>'amount')::numeric END), 0)::float AS revenue_eur,
                  COUNT(l.id) FILTER (WHERE ${DUPLICATES_SQL} > 0)::int AS duplicates
             FROM tenants t LEFT JOIN leads l ON l.tenant_id = t.id
            WHERE t.is_platform_customer = true
            GROUP BY t.id, t.name, t.direct_delivery_allowed ORDER BY t.name`,
        ),
      ]);
      const total = count.rows[0]?.total || 0;
      return {
        data: rows.rows,
        meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        companies: companies.rows,
      };
    });
  }

  /**
   * Sends company leads to a buyer with the platform operator's own contract (Aroundhome via VIP Call,
   * Leadnodes). Leads whose customer was already sent to that buyer – by the platform or through
   * another company – are skipped (duplicate).
   */
  async forwardLeads(leadIds: string[], target: 'aroundhome' | 'leadnodes', actorId?: string) {
    const ids = Array.from(new Set((leadIds || []).filter((id) => /^[0-9a-f-]{36}$/i.test(String(id))))).slice(0, 200);
    if (!ids.length) throw new BadRequestException('Keine Leads ausgewählt.');
    if (target !== 'aroundhome' && target !== 'leadnodes') throw new BadRequestException('Unbekannter Abnehmer.');
    const service: any = target === 'aroundhome' ? this.vipcall : this.leadnodes;
    if (!service) throw new BadRequestException('Abnehmer nicht verfügbar.');
    const results: { leadId: string; tenantId?: string; ok: boolean; skipped?: boolean; message: string }[] = [];
    for (const id of ids) {
      try {
        const row = (
          await runAsSystem(() =>
            this.db.query(
              `SELECT l.id, l.tenant_id, l.phone_e164, l.email, t.name AS tenant_name
                 FROM leads l JOIN tenants t ON t.id = l.tenant_id
                WHERE l.id = $1 AND t.is_platform_customer = true`,
              [id],
            ),
          )
        ).rows[0];
        if (!row) {
          results.push({ leadId: id, ok: false, message: 'Lead nicht gefunden.' });
          continue;
        }
        const dup = await this.findForwardedDuplicate(row, target);
        if (dup) {
          results.push({ leadId: id, tenantId: row.tenant_id, ok: false, skipped: true, message: `Doppelt – derselbe Kunde wurde bereits gesendet (${dup}).` });
          continue;
        }
        const r: any = await runAsTenant(row.tenant_id, () => service.deliver(row.tenant_id, id, { viaPlatform: true, actorId }));
        results.push({ leadId: id, tenantId: row.tenant_id, ok: !!r.ok, skipped: r.skipped, message: r.message });
      } catch (err: any) {
        results.push({ leadId: id, ok: false, message: err?.message || 'Fehler' });
      }
      if (ids.length > 1) await new Promise((res) => setTimeout(res, 300));
    }
    return {
      total: results.length,
      sent: results.filter((r) => r.ok && !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
      failed: results.filter((r) => !r.ok && !r.skipped).length,
      results,
    };
  }

  /**
   * The platform operator decides the status of company leads (Bestätigt, Verkauft, Storno, Rückfrage).
   * The company sees the decision and the reason; buyer results and fees stay with the platform.
   */
  async reviewLeads(leadIds: string[], decision: string, reason?: string, actor?: { id?: string; email?: string }) {
    const d = REVIEW_DECISIONS[String(decision || '').toUpperCase()];
    if (!d) throw new BadRequestException('Unbekannte Entscheidung.');
    const why = String(reason || '').trim().slice(0, 500);
    if (d.needsReason && why.length < 3) throw new BadRequestException(`Für „${d.label}“ ist eine Begründung nötig.`);
    const ids = Array.from(new Set((leadIds || []).filter((id) => /^[0-9a-f-]{36}$/i.test(String(id))))).slice(0, 500);
    if (!ids.length) throw new BadRequestException('Keine Leads ausgewählt.');
    const owners = await runAsSystem(() =>
      this.db.query(
        `SELECT l.id, l.tenant_id FROM leads l JOIN tenants t ON t.id = l.tenant_id
          WHERE l.id = ANY($1::uuid[]) AND t.is_platform_customer = true`,
        [ids],
      ),
    );
    const review = {
      decision: String(decision).toUpperCase(),
      label: d.label,
      reason: why || null,
      at: new Date().toISOString(),
      by: actor?.email || null,
    };
    let updated = 0;
    for (const row of owners.rows) {
      await runAsTenant(row.tenant_id, async () => {
        const r = await this.db.query(
          `UPDATE leads
              SET status = $3,
                  extra_data = CASE WHEN $5::boolean
                                    THEN COALESCE(extra_data, '{}'::jsonb) - 'platformReview'
                                    ELSE COALESCE(extra_data, '{}'::jsonb) || jsonb_build_object('platformReview', $4::jsonb) END,
                  updated_at = NOW()
            WHERE id = $1 AND tenant_id = $2`,
          [row.id, row.tenant_id, d.status, JSON.stringify(review), review.decision === 'OPEN'],
        );
        updated += r.rowCount || 0;
        // Hanse Wasserfilter: a confirmed sale books the company's commission (150 / 200 €)
        if (this.hanse) {
          await this.hanse.syncCommission(row.tenant_id, row.id, review.decision === 'SOLD');
          if (review.decision === 'SOLD') await this.hanse.markSold(row.tenant_id, row.id, actor);
        }
        await this.db
          .query(
            `INSERT INTO lead_events (lead_id, tenant_id, event_type, actor_type, payload)
             VALUES ($1, $2, 'PLATFORM_REVIEW', 'USER', $3)`,
            [row.id, row.tenant_id, JSON.stringify(review)],
          )
          .catch(() => undefined);
      });
    }
    return {
      updated,
      notFound: ids.length - owners.rows.length,
      decision: review.decision,
      label: d.label,
      items: owners.rows.map((r: any) => ({ leadId: r.id, tenantId: r.tenant_id })),
    };
  }

  /** Was this customer (same phone or e-mail) already sent to the buyer by the platform? */
  private async findForwardedDuplicate(lead: any, target: 'aroundhome' | 'leadnodes'): Promise<string | null> {
    const own = target === 'aroundhome' ? 'aroundhomeDelivery' : 'leadnodesDelivery';
    const fwd = target === 'aroundhome' ? 'platformAroundhome' : 'platformLeadnodes';
    const res = await runAsSystem(() =>
      this.db.query(
        `SELECT t.name, (d.tenant_id = $5) AS platform_own
           FROM leads d JOIN tenants t ON t.id = d.tenant_id
          WHERE d.id <> $1
            AND ((d.phone_e164 IS NOT NULL AND d.phone_e164 <> '' AND d.phone_e164 = $2)
              OR ($3::text IS NOT NULL AND $3 <> '' AND lower(d.email) = lower($3)))
            AND ((d.tenant_id = $5 AND d.extra_data->($4::text)->>'ok' = 'true')
              OR d.extra_data->($6::text)->>'ok' = 'true')
          LIMIT 1`,
        [lead.id, lead.phone_e164 || null, lead.email || null, own, getPlatformTenantId(), fwd],
      ),
    );
    const d = res.rows[0];
    return d ? (d.platform_own ? 'eigener Lead der Plattform' : `über ${d.name}`) : null;
  }

  /** CSV (Excel, semicolon separated) of company leads with the same filters as the list. */
  async exportCustomerLeads(query: { tenantId?: string; status?: string; search?: string }) {
    const rows: any[] = [];
    for (let page = 1; page <= 25; page++) {
      const r = await this.listCustomerLeads({ ...query, page, limit: 200 });
      rows.push(...r.data);
      if (page >= r.meta.totalPages) break;
    }
    const head = ['Eingang', 'Firma', 'Vorname', 'Nachname', 'Telefon', 'E-Mail', 'Straße', 'PLZ', 'Ort', 'Projekt', 'Status',
      'Einwilligung', 'Doppelt', 'Über Plattform an Aroundhome', 'Aroundhome-Status', 'Vergütung EUR', 'Über Plattform an Leadnodes'];
    const cell = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = rows.map((r) => {
      const pa = r.platform_aroundhome || {};
      const amount = Number(pa.partner?.money?.amount);
      return [
        new Date(r.created_at).toLocaleString('de-DE'),
        r.tenant_name,
        r.first_name,
        r.last_name,
        r.phone_e164,
        r.email,
        [r.street, r.house_number].filter(Boolean).join(' '),
        r.postal_code,
        r.city,
        r.project_name,
        r.status,
        r.consent_verified ? 'ja' : 'nein',
        r.duplicates > 0 ? `ja (${r.duplicates})` : 'nein',
        pa.ok ? 'ja' : '',
        pa.partner?.label || pa.partner?.code || '',
        Number.isFinite(amount) && amount > 0 ? amount.toFixed(2).replace('.', ',') : '',
        r.platform_leadnodes?.ok ? 'ja' : '',
      ]
        .map(cell)
        .join(';');
    });
    const companies: Record<string, number> = {};
    for (const r of rows) companies[r.tenant_id] = (companies[r.tenant_id] || 0) + 1;
    return {
      filename: `leads-aller-firmen-${new Date().toISOString().slice(0, 10)}.csv`,
      rows: rows.length,
      companies,
      csv: '\ufeff' + [head.map(cell).join(';'), ...lines].join('\n'),
    };
  }

  /** Full lead file of a lead that belongs to a company on the platform. */
  async customerLeadDetail(leadId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(leadId || '')) throw new NotFoundException('Lead nicht gefunden.');
    const owner = await runAsSystem(() =>
      this.db.query(
        `SELECT l.tenant_id, t.name FROM leads l JOIN tenants t ON t.id = l.tenant_id
          WHERE l.id = $1 AND t.is_platform_customer = true`,
        [leadId],
      ),
    );
    const row = owner.rows[0];
    if (!row || !this.leads) throw new NotFoundException('Lead nicht gefunden.');
    const detail = await runAsTenant(row.tenant_id, () => this.leads!.getLeadDetail(row.tenant_id, leadId));
    return { ...detail, company: { id: row.tenant_id, name: row.name } };
  }

  async listCustomers(): Promise<PlatformCustomer[]> {
    if (!isDatabaseConfigured()) return [];
    return runAsSystem(async () => {
      const res = await this.db.query(
        `SELECT t.id, t.name, t.slug, t.is_active, t.created_at, t.direct_delivery_allowed,
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id)::int AS users,
                (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.is_active)::int AS active_users,
                (SELECT COUNT(*) FROM leads l WHERE l.tenant_id = t.id)::int AS leads,
                a.email AS admin_email, COALESCE(a.display_name, TRIM(a.first_name || ' ' || a.last_name)) AS admin_name,
                a.is_active AS admin_active,
                (SELECT MAX(i.expires_at) FROM user_invites i WHERE i.user_id = a.id AND i.used_at IS NULL) AS invite_expires_at
           FROM tenants t
           LEFT JOIN LATERAL (
             SELECT u.* FROM users u
               JOIN user_roles ur ON ur.user_id = u.id AND ur.tenant_id = u.tenant_id
               JOIN roles r ON r.id = ur.role_id AND r.slug = 'COMPANY_ADMIN'
              WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1
           ) a ON true
          WHERE t.is_platform_customer = true
          ORDER BY t.created_at DESC`,
      );
      return res.rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        isActive: r.is_active,
        directDeliveryAllowed: !!r.direct_delivery_allowed,
        createdAt: new Date(r.created_at).toISOString(),
        users: r.users,
        activeUsers: r.active_users,
        leads: r.leads,
        admin: r.admin_email
          ? {
              name: r.admin_name,
              email: r.admin_email,
              accepted: !!r.admin_active,
              inviteExpiresAt: r.invite_expires_at ? new Date(r.invite_expires_at).toISOString() : null,
            }
          : null,
      }));
    });
  }

  /** Creates the company, its wallet and call outcomes, and an invited (inactive) administrator. */
  async createCustomer(input: { name?: string; adminName?: string; adminEmail?: string }, createdBy?: string) {
    const name = String(input?.name || '').trim();
    const adminName = String(input?.adminName || '').trim();
    const adminEmail = String(input?.adminEmail || '').trim().toLowerCase();
    if (name.length < 2) throw new BadRequestException('Firmenname ist erforderlich.');
    if (adminName.length < 2) throw new BadRequestException('Name des Firmen-Admins ist erforderlich.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) throw new BadRequestException('Gültige E-Mail des Firmen-Admins ist erforderlich.');
    if (!isDatabaseConfigured()) throw new BadRequestException('Keine Datenbank konfiguriert.');

    return runAsSystem(async () => {
      const taken = await this.db.query(`SELECT app.email_in_use($1) AS taken`, [adminEmail]);
      if (taken.rows[0]?.taken) throw new BadRequestException('Diese E-Mail-Adresse wird bereits verwendet.');

      let slug = slugify(name);
      const slugTaken = await this.db.query(`SELECT 1 FROM tenants WHERE slug = $1`, [slug]);
      if (slugTaken.rows.length) slug = `${slug}-${randomBytes(3).toString('hex')}`;

      const platform = await this.db.query(`SELECT minute_rate_eur, low_balance_threshold_eur FROM tenants WHERE id = $1`, [
        getPlatformTenantId(),
      ]);
      const t = await this.db.query(
        `INSERT INTO tenants (parent_tenant_id, name, slug, type, branding, minute_rate_eur, low_balance_threshold_eur, is_platform_customer)
         VALUES (NULL, $1, $2, 'AGENCY_PARENT', $3, $4, $5, true) RETURNING id`,
        [
          name,
          slug,
          JSON.stringify({ brand_name: name, primary_color: '#0b1220', logo_url: null }),
          platform.rows[0]?.minute_rate_eur ?? 0.04,
          platform.rows[0]?.low_balance_threshold_eur ?? 10,
        ],
      );
      const tenantId = t.rows[0].id;
      await this.db.query(`INSERT INTO wallets (tenant_id, balance, currency) VALUES ($1, 0, 'EUR') ON CONFLICT (tenant_id) DO NOTHING`, [
        tenantId,
      ]);
      // Call outcomes for the shared standard products, copied from the platform company
      await this.db.query(
        `INSERT INTO wrapup_codes (tenant_id, project_id, code, label, category, counts_as_conversion)
         SELECT $1, w.project_id, w.code, w.label, w.category, w.counts_as_conversion
           FROM wrapup_codes w JOIN projects p ON p.id = w.project_id AND p.is_template
          WHERE w.tenant_id = $2`,
        [tenantId, getPlatformTenantId()],
      );

      const [first, ...rest] = adminName.split(/\s+/);
      // No usable password until the invitation is accepted
      const u = await this.db.query(
        `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, default_mode, display_name, is_active)
         VALUES ($1, $2, $3, $4, $5, 'MANAGER', $6, false) RETURNING id`,
        [tenantId, adminEmail, hashPassword(randomBytes(32).toString('hex')), first, rest.join(' '), adminName],
      );
      await this.db.query(
        `INSERT INTO user_roles (user_id, role_id, tenant_id)
         SELECT $1, r.id, $2 FROM roles r WHERE r.slug = 'COMPANY_ADMIN' AND r.tenant_id IS NULL`,
        [u.rows[0].id, tenantId],
      );
      const invite = await this.issueInvite(tenantId, u.rows[0].id, createdBy);
      return { tenantId, slug, adminEmail, ...invite };
    });
  }

  /** New invitation link for the company's administrator (older open links stop working). */
  async reinvite(tenantId: string, createdBy?: string) {
    return runAsSystem(async () => {
      const a = await this.db.query(
        `SELECT u.id, u.is_active FROM users u
           JOIN user_roles ur ON ur.user_id = u.id AND ur.tenant_id = u.tenant_id
           JOIN roles r ON r.id = ur.role_id AND r.slug = 'COMPANY_ADMIN'
           JOIN tenants t ON t.id = u.tenant_id AND t.is_platform_customer
          WHERE u.tenant_id = $1 ORDER BY u.created_at LIMIT 1`,
        [tenantId],
      );
      if (!a.rows[0]) throw new NotFoundException('Firma oder Firmen-Admin nicht gefunden.');
      if (a.rows[0].is_active) throw new BadRequestException('Der Firmen-Admin hat die Einladung bereits angenommen.');
      return this.issueInvite(tenantId, a.rows[0].id, createdBy);
    });
  }

  async updateCustomer(tenantId: string, input: { isActive?: boolean; directDeliveryAllowed?: boolean }) {
    return runAsSystem(async () => {
      const res = await this.db.query(
        `UPDATE tenants
            SET is_active = COALESCE($2, is_active),
                direct_delivery_allowed = COALESCE($3, direct_delivery_allowed),
                updated_at = NOW()
          WHERE id = $1 AND is_platform_customer
          RETURNING id, is_active, direct_delivery_allowed`,
        [
          tenantId,
          typeof input?.isActive === 'boolean' ? input.isActive : null,
          typeof input?.directDeliveryAllowed === 'boolean' ? input.directDeliveryAllowed : null,
        ],
      );
      if (!res.rows[0]) throw new NotFoundException('Firma nicht gefunden.');
      return { id: tenantId, isActive: res.rows[0].is_active, directDeliveryAllowed: res.rows[0].direct_delivery_allowed };
    });
  }

  private async issueInvite(tenantId: string, userId: string, createdBy?: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
    await this.db.query(`UPDATE user_invites SET expires_at = NOW() WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()`, [userId]);
    await this.db.query(
      `INSERT INTO user_invites (tenant_id, user_id, token_hash, expires_at, created_by) VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, sha256(token), expiresAt, createdBy && /^[0-9a-f-]{36}$/i.test(createdBy) ? createdBy : null],
    );
    return { invitePath: `/einladung?token=${token}`, inviteExpiresAt: expiresAt.toISOString() };
  }

  // ------------------------------------------------------------------ invitation (public)

  private async findInvite(token: string) {
    if (!token || token.length < 20) return null;
    const res = await this.db.query(
      `SELECT i.id, i.user_id, i.tenant_id, i.expires_at, i.used_at, u.email,
              COALESCE(u.display_name, TRIM(u.first_name || ' ' || u.last_name)) AS name, t.name AS tenant_name, t.is_active AS tenant_active
         FROM user_invites i JOIN users u ON u.id = i.user_id JOIN tenants t ON t.id = i.tenant_id
        WHERE i.token_hash = $1`,
      [sha256(token)],
    );
    return res.rows[0] || null;
  }

  async describeInvite(token: string) {
    return runAsSystem(async () => {
      const inv = await this.findInvite(token);
      if (!inv) return { valid: false, reason: 'Einladungslink ungültig.' };
      if (inv.used_at) return { valid: false, reason: 'Diese Einladung wurde bereits angenommen. Bitte normal anmelden.' };
      if (new Date(inv.expires_at) < new Date()) return { valid: false, reason: 'Der Einladungslink ist abgelaufen. Bitte einen neuen anfordern.' };
      if (!inv.tenant_active) return { valid: false, reason: 'Diese Firma ist deaktiviert.' };
      return { valid: true, email: inv.email, name: inv.name, tenantName: inv.tenant_name };
    });
  }

  /** Sets the password, activates the account and uses up the link. Returns the e-mail for login. */
  async acceptInvite(
    token: string,
    password: string,
    consent: { agb?: boolean; avv?: boolean; ip?: string | null; userAgent?: string | null } = {},
  ) {
    const pwd = String(password || '');
    if (pwd.length < 10) throw new BadRequestException('Das Passwort muss mindestens 10 Zeichen lang sein.');
    if (consent.agb !== true || consent.avv !== true) {
      throw new BadRequestException('Bitte AGB und Auftragsverarbeitungsvertrag (AVV) akzeptieren.');
    }
    return runAsSystem(async () => {
      const inv = await this.findInvite(token);
      if (!inv || inv.used_at || new Date(inv.expires_at) < new Date() || !inv.tenant_active) {
        throw new BadRequestException('Einladungslink ungültig oder abgelaufen.');
      }
      // Marking the link as used first makes a second, parallel use fail
      const used = await this.db.query(`UPDATE user_invites SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING id`, [inv.id]);
      if (!used.rows[0]) throw new BadRequestException('Einladungslink ungültig oder abgelaufen.');
      await this.db.query(`UPDATE users SET password_hash = $2, is_active = true, updated_at = NOW() WHERE id = $1`, [
        inv.user_id,
        hashPassword(pwd),
      ]);
      // AGB + AVV in the current version, with time, IP address and browser
      const versions = legalVersions();
      for (const doc of ['AGB', 'AVV'] as const) {
        await this.db.query(
          `INSERT INTO legal_acceptances (tenant_id, user_id, user_email, document, version, client_ip, user_agent)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [inv.tenant_id, inv.user_id, inv.email, doc, versions[doc],
            String(consent.ip || '').split(',')[0].trim().replace(/^::ffff:/, '').slice(0, 64) || null,
            String(consent.userAgent || '').slice(0, 500) || null],
        );
      }
      return { email: inv.email };
    });
  }
}
