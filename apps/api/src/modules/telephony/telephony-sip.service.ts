import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem, runAsTenant } from '../../common/services/request-context.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { decryptJson, encryptJson } from '../../common/security/secret-box.js';
import { availableFunds } from '../../common/services/wallet.js';
import { PUBLIC_BASE_URL } from '../../common/services/site.js';
import { TelephonyShopService } from './telephony-shop.service.js';
import { unwrap } from './telnyx.client.js';

/** Address the softphones register with (an own DNS alias can hide the carrier: SIP_SERVER_HOST). */
export const SIP_SERVER = process.env.SIP_SERVER_HOST || 'sip.telnyx.com';
export const SIP_PROVIDER = 'TELNYX_SIP';

const alnum = (n: number) => {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = randomBytes(n);
  return Array.from(b, (x) => chars[x % chars.length]).join('');
};

/** One call detail record of the carrier, read defensively (field names vary by record version). */
export interface ParsedCdr {
  id: string;
  connectionId: string;
  outbound: boolean;
  from: string;
  to: string;
  seconds: number;
  billedSeconds: number;
  startedAt: string | null;
  cost: number | null;
  currency: string | null;
}

const pick = (r: any, keys: string[]) => {
  for (const k of keys) if (r?.[k] !== undefined && r[k] !== null && r[k] !== '') return r[k];
  return undefined;
};

export function parseCdr(r: any): ParsedCdr | null {
  const id = String(pick(r, ['id', 'uuid', 'call_leg_id', 'call_session_id', 'call_control_id']) ?? '');
  const connectionId = String(pick(r, ['connection_id', 'sip_connection_id', 'connection']) ?? '');
  if (!id || !connectionId) return null;
  const dir = String(pick(r, ['direction', 'call_direction']) ?? '').toLowerCase();
  const seconds = Math.max(0, Math.round(Number(pick(r, ['call_sec', 'duration_sec', 'duration', 'call_duration']) ?? 0)) || 0);
  const billed = Math.max(0, Math.round(Number(pick(r, ['billed_sec', 'billed_seconds', 'billable_sec']) ?? NaN)));
  const cost = Number(pick(r, ['cost', 'call_cost', 'total_cost']));
  return {
    id,
    connectionId,
    outbound: dir ? dir.startsWith('out') || dir === 'termination' : true,
    from: String(pick(r, ['cli', 'from', 'originating_number', 'caller_id_number', 'ani']) ?? ''),
    to: String(pick(r, ['cld', 'to', 'terminating_number', 'destination_number', 'dnis']) ?? ''),
    seconds,
    billedSeconds: Number.isFinite(billed) ? billed : seconds > 0 ? Math.ceil(seconds / 60) * 60 : 0,
    startedAt: (pick(r, ['started_at', 'start_time', 'date_time_start', 'created_at']) as string) || null,
    cost: Number.isFinite(cost) ? cost : null,
    currency: (pick(r, ['currency', 'cost_currency']) as string) || null,
  };
}

/**
 * SIP access per company on the platform's carrier account: the company's softphones register
 * with it, its numbers run over it, every call is read from the carrier's call records and paid
 * from the company's wallet; when the wallet runs empty the access is switched off.
 */
@Injectable()
export class TelephonySipService {
  private readonly logger = new Logger(TelephonySipService.name);
  private static lastSync = 0;
  private static syncing: Promise<any> | null = null;
  private static loggedShape = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly shop: TelephonyShopService,
  ) {}

  private async row(tenantId: string) {
    const r = await runAsSystem(() => this.db.query(`SELECT * FROM sip_accounts WHERE tenant_id = $1`, [tenantId]));
    return r.rows[0] || null;
  }

  private map(a: any) {
    return a
      ? {
          exists: true,
          server: SIP_SERVER,
          userName: a.user_name,
          active: !!a.active,
          blockedReason: a.blocked_reason,
          createdAt: new Date(a.created_at).toISOString(),
        }
      : { exists: false, server: SIP_SERVER };
  }

  async account(tenantId: string) {
    if (!isDatabaseConfigured()) return { exists: false, server: SIP_SERVER };
    return this.map(await this.row(tenantId));
  }

  async password(tenantId: string) {
    const a = await this.row(tenantId);
    if (!a) throw new NotFoundException('Noch kein SIP-Zugang.');
    return { userName: a.user_name, password: decryptJson<{ password: string }>(a.password_enc)?.password || '', server: SIP_SERVER };
  }

  /** Carrier profile for outbound calls (Germany only), created once and kept in the settings. */
  private async outboundProfile() {
    const s = await this.shop.settings();
    if (s.outboundProfileId) return s.outboundProfileId;
    const telnyx = await this.shop.client();
    const p = unwrap(await telnyx.createOutboundProfile('Linkora Deutschland'));
    await this.shop.saveSettings({ outboundProfileId: p.id });
    return p.id as string;
  }

  /** Creates the company's SIP access and moves its numbers onto it. */
  async create(tenantId: string) {
    if (isPlatformTenant(tenantId)) throw new BadRequestException('Der Plattformbetreiber nutzt seine eigene Leitung.');
    const existing = await this.row(tenantId);
    if (existing) return this.map(existing);
    const telnyx = await this.shop.client();
    const profileId = await this.outboundProfile();
    const t = await runAsSystem(() => this.db.query(`SELECT name FROM tenants WHERE id = $1`, [tenantId]));
    const own = await runAsSystem(() =>
      this.db.query(`SELECT e164 FROM phone_numbers WHERE tenant_id = $1 AND status = 'ACTIVE' ORDER BY created_at LIMIT 1`, [tenantId]),
    );
    const userName = `lk${alnum(12).toLowerCase()}`;
    const password = alnum(24);
    const conn = unwrap(
      await telnyx.createCredentialConnection({
        connection_name: `Linkora ${String(t.rows[0]?.name || tenantId).slice(0, 40)}`,
        user_name: userName,
        password,
        active: true,
        anchorsite_override: 'Amsterdam, Netherlands',
        webhook_event_url: `${PUBLIC_BASE_URL}/api/webhooks/telnyx`,
        webhook_api_version: '2',
        outbound: {
          outbound_voice_profile_id: profileId,
          channel_limit: 20,
          ...(own.rows[0] ? { ani_override: own.rows[0].e164, ani_override_type: 'normal' } : {}),
        },
      }),
    );
    if (!conn?.id) throw new BadRequestException('SIP-Zugang konnte nicht angelegt werden.');
    await runAsTenant(tenantId, () =>
      this.db.query(
        `INSERT INTO sip_accounts (tenant_id, provider_connection_id, user_name, password_enc) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id) DO NOTHING`,
        [tenantId, String(conn.id), userName, encryptJson({ password })],
      ),
    );
    await this.attachNumbers(tenantId).catch((e) => this.logger.warn(`Nummern nicht umgehängt: ${e?.message}`));
    await this.enforce(tenantId).catch(() => undefined);
    return this.map(await this.row(tenantId));
  }

  /** Puts the company's active numbers on its SIP access. */
  async attachNumbers(tenantId: string) {
    const a = await this.row(tenantId);
    if (!a) return { moved: 0 };
    const telnyx = await this.shop.client();
    const nums = await runAsSystem(() =>
      this.db.query(`SELECT id, e164 FROM phone_numbers WHERE tenant_id = $1 AND status = 'ACTIVE'`, [tenantId]),
    );
    let moved = 0;
    for (const n of nums.rows) {
      const found = unwrap(await telnyx.findNumber(n.e164));
      const providerId = Array.isArray(found) ? found[0]?.id : null;
      if (!providerId) continue;
      await telnyx.updatePhoneNumber(providerId, { connection_id: a.provider_connection_id });
      await runAsSystem(() => this.db.query(`UPDATE phone_numbers SET provider_number_id = $2 WHERE id = $1`, [n.id, providerId]));
      moved++;
    }
    return { moved };
  }

  /** Switches the access off when the wallet is below the limit, and on again after a top-up. */
  async enforce(tenantId: string) {
    const a = await this.row(tenantId);
    if (!a || isPlatformTenant(tenantId)) return null;
    const s = await this.shop.settings();
    const funds = await runAsSystem(() => availableFunds(this.db, tenantId));
    const shouldBlock = funds < (s.blockBelowEur ?? 0);
    if (shouldBlock && a.active) {
      await (await this.shop.client()).updateCredentialConnection(a.provider_connection_id, { active: false });
      await runAsSystem(() =>
        this.db.query(`UPDATE sip_accounts SET active = false, blocked_reason = 'Guthaben aufgebraucht', updated_at = NOW() WHERE id = $1`, [a.id]),
      );
      this.logger.log(`SIP-Zugang gesperrt (Guthaben): ${tenantId}`);
      return { active: false };
    }
    if (!shouldBlock && !a.active && a.blocked_reason === 'Guthaben aufgebraucht') {
      await (await this.shop.client()).updateCredentialConnection(a.provider_connection_id, { active: true });
      await runAsSystem(() =>
        this.db.query(`UPDATE sip_accounts SET active = true, blocked_reason = NULL, updated_at = NOW() WHERE id = $1`, [a.id]),
      );
      this.logger.log(`SIP-Zugang wieder freigegeben: ${tenantId}`);
      return { active: true };
    }
    return { active: !!a.active };
  }

  /** Runs the call sync at most once a minute (webhooks and page loads trigger it). */
  syncSoon() {
    const now = Date.now();
    if (TelephonySipService.syncing || now - TelephonySipService.lastSync < 60_000) return;
    TelephonySipService.lastSync = now;
    TelephonySipService.syncing = this.syncCalls()
      .catch((e) => this.logger.warn(`Gesprächsabgleich: ${e?.message}`))
      .finally(() => {
        TelephonySipService.syncing = null;
      });
  }

  /**
   * Reads the carrier's call records and bills every new outbound call of a company once
   * (unique per record), then applies the balance limit.
   */
  async syncCalls(): Promise<{ read: number; billed: number }> {
    if (!isDatabaseConfigured()) return { read: 0, billed: 0 };
    const accounts = await runAsSystem(() => this.db.query(`SELECT tenant_id, provider_connection_id FROM sip_accounts`));
    if (!accounts.rows.length) return { read: 0, billed: 0 };
    const byConnection = new Map<string, string>(accounts.rows.map((a: any) => [String(a.provider_connection_id), a.tenant_id]));
    const s = await this.shop.settings();
    const telnyx = await this.shop.client();
    const ranges = new Date().getUTCDate() <= 2 ? ['last_month', 'this_month'] : ['this_month'];
    let read = 0;
    let billed = 0;
    const touched = new Set<string>();
    for (const range of ranges) {
      for (let page = 1; page <= 20; page++) {
        const res = await telnyx.sipCallRecords(page, range);
        const rows = res.data || [];
        if (rows.length && !TelephonySipService.loggedShape) {
          TelephonySipService.loggedShape = true;
          this.logger.log(`CDR-Felder: ${Object.keys(rows[0]).join(', ')}`);
        }
        for (const raw of rows) {
          read++;
          const c = parseCdr(raw);
          if (!c || !c.outbound) continue;
          const tenantId = byConnection.get(c.connectionId);
          if (!tenantId || c.billedSeconds <= 0) continue;
          const done = await this.billCall(tenantId, c, s.eurPerUsd).catch((e) => {
            this.logger.warn(`Gespräch ${c.id}: ${e?.message}`);
            return false;
          });
          if (done) {
            billed++;
            touched.add(tenantId);
          }
        }
        const pages = Number(res.meta?.total_pages || 1);
        if (page >= pages || !rows.length) break;
      }
    }
    for (const t of touched) await this.enforce(t).catch(() => undefined);
    return { read, billed };
  }

  private async billCall(tenantId: string, c: ParsedCdr, eurPerUsd: number | null) {
    const charge = await this.shop.callCharge(tenantId, c.to, c.billedSeconds);
    const carrierCost =
      c.cost === null ? charge.cost : !c.currency || c.currency === 'EUR' ? c.cost : c.currency === 'USD' && eurPerUsd ? c.cost * eurPerUsd : charge.cost;
    const ins = await runAsTenant(tenantId, () =>
      this.db.query(
        `INSERT INTO calls (tenant_id, telephony_provider, provider_call_id, direction, caller_number, callee_number, start_time, end_time,
                            duration_seconds, billable_seconds, cost_eur, destination_type, provider_cost_eur)
         VALUES ($1, $2, $3, 'OUTBOUND', $4, $5, COALESCE($6::timestamptz, NOW()), COALESCE($6::timestamptz, NOW()) + make_interval(secs => $7::int),
                 $7::int, $8::int, $9, $10, $11)
         ON CONFLICT DO NOTHING RETURNING id`,
        [tenantId, SIP_PROVIDER, c.id, c.from.slice(0, 30), c.to.slice(0, 30), c.startedAt, c.seconds, c.billedSeconds, charge.sell, charge.type,
          carrierCost === null ? null : Math.round(carrierCost * 10000) / 10000],
      ),
    );
    const id = ins.rows[0]?.id;
    if (!id) return false; // already billed
    if (charge.sell > 0) await this.shop.chargeCall(tenantId, id, charge.sell, c.to);
    return true;
  }

  /** Platform: every company's SIP access. */
  async all() {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT s.*, t.name AS company, w.balance FROM sip_accounts s JOIN tenants t ON t.id = s.tenant_id
           LEFT JOIN wallets w ON w.tenant_id = s.tenant_id ORDER BY t.name`,
      ),
    );
    return r.rows.map((a: any) => ({ ...this.map(a), tenantId: a.tenant_id, company: a.company, balance: Number(a.balance || 0) }));
  }
}
