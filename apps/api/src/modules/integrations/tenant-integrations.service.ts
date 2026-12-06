import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { decryptJson, encryptJson, secretHint } from '../../common/security/secret-box.js';

export type IntegrationProvider = 'vipcall' | 'leadnodes' | 'sip' | 'telnyx';

/** Which fields of a provider are secret (stored encrypted) and which are plain settings. */
const FIELDS: Record<IntegrationProvider, { secrets: string[]; settings: string[] }> = {
  vipcall: { secrets: ['apiKey', 'webhookSecret'], settings: ['apiUrl'] },
  leadnodes: { secrets: ['token'], settings: ['apiUrl', 'leadTypes', 'dailyCaps'] },
  sip: { secrets: ['password'], settings: ['sipServer', 'sipPort', 'username', 'realm', 'callerId', 'transport'] },
  // platform operator only: phone numbers sold to the companies
  telnyx: { secrets: ['apiKey'], settings: ['connectionId', 'apiUrl'] },
};

export interface TelnyxCredentials {
  source: 'own' | 'platform';
  apiKey: string;
  apiUrl: string;
  connectionId: string | null;
}

export const PROVIDERS = Object.keys(FIELDS) as IntegrationProvider[];

export interface VipCallCredentials {
  source: 'own' | 'platform';
  apiKey: string;
  apiUrl: string;
  webhookSecret: string;
}
export interface LeadnodesCredentials {
  source: 'own' | 'platform';
  token: string;
  apiUrl: string;
  leadTypes: Record<string, number>;
  dailyCaps: Record<string, number>;
}
export interface SipCredentials {
  source: 'own';
  sipServer: string;
  sipPort: number;
  username: string;
  password: string;
  realm: string;
  callerId: string;
  transport: string;
}

const VIPCALL_URL = 'https://vipcalldailer.com/api/v1/leads';
const LEADNODES_URL = 'https://app.leadnodes.com/api/v2/lead';

/** { slug: positive integer } – used for Leadnodes lead types and daily caps. */
export function parseSlugNumberMap(value: unknown, { min = 1 } = {}): Record<string, number> {
  let obj: any = value;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return {};
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = Object.fromEntries(raw.split(',').map((p) => p.split(':').map((x) => x.trim())));
    }
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const n = Number(v);
    const slug = String(k).toLowerCase().trim();
    if (slug && Number.isInteger(n) && n >= min) out[slug] = n;
  }
  return out;
}

function envLeadnodes(): Omit<LeadnodesCredentials, 'source'> {
  const types = { photovoltaik: 668, ...parseSlugNumberMap(process.env.LEADNODES_LEAD_TYPES) };
  const caps = { treppenlift: 5, ...parseSlugNumberMap(process.env.LEADNODES_DAILY_CAPS, { min: 0 }) };
  return {
    token: (process.env.LEADNODES_API_TOKEN || process.env.LEADNODES_TOKEN || '').trim(),
    apiUrl: process.env.LEADNODES_API_URL || LEADNODES_URL,
    leadTypes: types,
    dailyCaps: caps,
  };
}

/**
 * Credentials of each company for buyers and telephony. A company's own credentials are stored
 * encrypted in `tenant_integrations` and are never sent back to the browser (only a hint such as
 * "…ab12"). The platform company falls back to the server environment variables it used so far.
 */
@Injectable()
export class TenantIntegrationsService {
  constructor(@Optional() private readonly db?: DatabaseService) {}

  private async row(tenantId: string, provider: IntegrationProvider) {
    if (!this.db || !isDatabaseConfigured() || !tenantId) return null;
    try {
      const res = await this.db.query(
        `SELECT settings, secrets_enc, updated_at FROM tenant_integrations WHERE tenant_id = $1 AND provider = $2`,
        [tenantId, provider],
      );
      return res.rows[0] || null;
    } catch {
      return null;
    }
  }

  private async own(tenantId: string, provider: IntegrationProvider) {
    const r = await this.row(tenantId, provider);
    if (!r) return null;
    return { settings: (r.settings || {}) as Record<string, any>, secrets: decryptJson(r.secrets_enc) || {}, updatedAt: r.updated_at };
  }

  /**
   * Companies on the platform send their leads through the platform operator unless the operator
   * allowed them to deliver to buyers themselves (tenants.direct_delivery_allowed).
   */
  async deliveryMode(tenantId: string): Promise<{ direct: boolean; viaPlatform: boolean }> {
    if (!this.db || !isDatabaseConfigured() || !tenantId || isPlatformTenant(tenantId)) return { direct: true, viaPlatform: false };
    try {
      const r = await this.db.query(`SELECT is_platform_customer, direct_delivery_allowed FROM tenants WHERE id = $1`, [tenantId]);
      const t = r.rows[0];
      const viaPlatform = !!t?.is_platform_customer && !t?.direct_delivery_allowed;
      return { direct: !viaPlatform, viaPlatform };
    } catch {
      return { direct: true, viaPlatform: false };
    }
  }

  async vipcall(tenantId: string): Promise<VipCallCredentials | null> {
    const o = await this.own(tenantId, 'vipcall');
    if (o?.secrets.apiKey) {
      return {
        source: 'own',
        apiKey: o.secrets.apiKey,
        webhookSecret: o.secrets.webhookSecret || '',
        apiUrl: o.settings.apiUrl || VIPCALL_URL,
      };
    }
    if (isPlatformTenant(tenantId) && process.env.VIPCALL_API_KEY) {
      return {
        source: 'platform',
        apiKey: process.env.VIPCALL_API_KEY,
        webhookSecret: process.env.VIPCALL_WEBHOOK_SECRET || '',
        apiUrl: process.env.VIPCALL_API_URL || VIPCALL_URL,
      };
    }
    return null;
  }

  /** The webhook secret only (also when the company has no API key yet). */
  async vipcallWebhookSecret(tenantId: string): Promise<string> {
    const o = await this.own(tenantId, 'vipcall');
    if (o?.secrets.webhookSecret) return o.secrets.webhookSecret;
    return isPlatformTenant(tenantId) ? process.env.VIPCALL_WEBHOOK_SECRET || '' : '';
  }

  async leadnodes(tenantId: string): Promise<LeadnodesCredentials | null> {
    const o = await this.own(tenantId, 'leadnodes');
    if (o?.secrets.token) {
      return {
        source: 'own',
        token: o.secrets.token,
        apiUrl: o.settings.apiUrl || LEADNODES_URL,
        leadTypes: parseSlugNumberMap(o.settings.leadTypes),
        dailyCaps: parseSlugNumberMap(o.settings.dailyCaps, { min: 0 }),
      };
    }
    if (isPlatformTenant(tenantId)) {
      const env = envLeadnodes();
      if (env.token) return { source: 'platform', ...env };
    }
    return null;
  }

  async sip(tenantId: string): Promise<SipCredentials | null> {
    const o = await this.own(tenantId, 'sip');
    if (!o?.settings.sipServer || !o.settings.username) return null;
    return {
      source: 'own',
      sipServer: o.settings.sipServer,
      sipPort: Number(o.settings.sipPort) || 5060,
      username: o.settings.username,
      password: o.secrets.password || '',
      realm: o.settings.realm || o.settings.sipServer,
      callerId: o.settings.callerId || '',
      transport: o.settings.transport || 'UDP',
    };
  }

  /** Access to Telnyx (phone numbers): stored by the platform company, or from the environment. */
  async telnyx(platformTenantId: string): Promise<TelnyxCredentials | null> {
    const o = await this.own(platformTenantId, 'telnyx');
    const apiUrl = String(o?.settings.apiUrl || process.env.TELNYX_API_URL || 'https://api.telnyx.com/v2').replace(/\/+$/, '');
    const connectionId = o?.settings.connectionId || process.env.TELNYX_CONNECTION_ID || null;
    if (o?.secrets.apiKey) return { source: 'own', apiKey: o.secrets.apiKey, apiUrl, connectionId };
    if (process.env.TELNYX_API_KEY) return { source: 'platform', apiKey: process.env.TELNYX_API_KEY, apiUrl, connectionId };
    return null;
  }

  /** Overview for the settings page – never contains a secret, only hints. */
  async describe(tenantId: string) {
    const out: Record<string, any> = {};
    for (const provider of PROVIDERS) {
      if (provider === 'telnyx' && !isPlatformTenant(tenantId)) continue;
      const o = await this.own(tenantId, provider);
      const hints: Record<string, string | null> = {};
      for (const f of FIELDS[provider].secrets) hints[f] = secretHint(o?.secrets?.[f]);
      out[provider] = {
        configured: !!o,
        settings: o?.settings || {},
        secrets: hints,
        updatedAt: o?.updatedAt ? new Date(o.updatedAt).toISOString() : null,
      };
    }
    const platform = isPlatformTenant(tenantId);
    out.vipcall.platformFallback = platform && !!process.env.VIPCALL_API_KEY;
    out.leadnodes.platformFallback = platform && !!envLeadnodes().token;
    out.sip.platformFallback = platform;
    if (out.telnyx) out.telnyx.platformFallback = !!process.env.TELNYX_API_KEY;
    return out;
  }

  /**
   * Saves a provider's settings. Secret fields: a non-empty value replaces the stored one, an empty
   * value keeps it, `null` removes it.
   */
  async save(tenantId: string, provider: IntegrationProvider, input: Record<string, any>, userId?: string) {
    if (!PROVIDERS.includes(provider)) throw new BadRequestException('Unbekannte Integration.');
    if (provider === 'telnyx' && !isPlatformTenant(tenantId)) throw new BadRequestException('Nur für den Plattformbetreiber.');
    if (!this.db || !isDatabaseConfigured()) throw new BadRequestException('Keine Datenbank konfiguriert.');
    const current = await this.own(tenantId, provider);
    const secrets: Record<string, string> = { ...(current?.secrets || {}) };
    for (const f of FIELDS[provider].secrets) {
      const v = input?.[f];
      if (v === null) delete secrets[f];
      else if (typeof v === 'string' && v.trim()) secrets[f] = v.trim();
    }
    const settings: Record<string, any> = {};
    for (const f of FIELDS[provider].settings) {
      const v = input?.[f];
      if (v === undefined || v === null || v === '') continue;
      settings[f] = typeof v === 'string' ? v.trim() : v;
    }
    this.validate(provider, settings, secrets);
    if (provider === 'leadnodes') {
      settings.leadTypes = parseSlugNumberMap(settings.leadTypes);
      settings.dailyCaps = parseSlugNumberMap(settings.dailyCaps, { min: 0 });
    }
    await this.db.query(
      `INSERT INTO tenant_integrations (tenant_id, provider, settings, secrets_enc, updated_by, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, NOW())
       ON CONFLICT (tenant_id, provider) DO UPDATE
         SET settings = EXCLUDED.settings, secrets_enc = EXCLUDED.secrets_enc, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [tenantId, provider, JSON.stringify(settings), encryptJson(secrets), userId && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null],
    );
    return (await this.describe(tenantId))[provider];
  }

  async remove(tenantId: string, provider: IntegrationProvider) {
    if (!this.db || !isDatabaseConfigured()) return { removed: false };
    const res = await this.db.query(`DELETE FROM tenant_integrations WHERE tenant_id = $1 AND provider = $2`, [tenantId, provider]);
    return { removed: (res.rowCount || 0) > 0 };
  }

  private validate(provider: IntegrationProvider, settings: Record<string, any>, secrets: Record<string, string>) {
    // https only; plain http just for local test servers outside production
    const localDev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
    const httpsUrl = (v: any) =>
      !v || /^https:\/\/[^\s]+$/i.test(String(v)) || (localDev && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(String(v)));
    if (provider === 'vipcall') {
      if (!secrets.apiKey) throw new BadRequestException('VIP Call API-Key fehlt.');
      if (!httpsUrl(settings.apiUrl)) throw new BadRequestException('API-URL muss mit https:// beginnen.');
    }
    if (provider === 'leadnodes') {
      if (!secrets.token) throw new BadRequestException('Leadnodes API-Token fehlt.');
      if (!httpsUrl(settings.apiUrl)) throw new BadRequestException('API-URL muss mit https:// beginnen.');
      if (!Object.keys(parseSlugNumberMap(settings.leadTypes)).length) {
        throw new BadRequestException('Mindestens ein Leadnodes-Lead-Typ (Projekt → ID) ist erforderlich.');
      }
    }
    if (provider === 'telnyx') {
      if (!secrets.apiKey) throw new BadRequestException('Telnyx API-Key fehlt.');
      if (!httpsUrl(settings.apiUrl ? `${settings.apiUrl}/` : '')) throw new BadRequestException('API-URL muss mit https:// beginnen.');
      if (settings.connectionId && !/^[A-Za-z0-9_-]{4,64}$/.test(String(settings.connectionId))) throw new BadRequestException('Connection-ID ungültig.');
    }
    if (provider === 'sip') {
      if (!settings.sipServer || !/^[a-z0-9.-]+$/i.test(String(settings.sipServer))) throw new BadRequestException('SIP-Server fehlt oder ist ungültig.');
      if (!settings.username) throw new BadRequestException('SIP-Benutzername fehlt.');
      const port = Number(settings.sipPort || 5060);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new BadRequestException('SIP-Port ungültig.');
      if (settings.callerId && !/^\+?[0-9 ]{6,20}$/.test(String(settings.callerId))) {
        throw new BadRequestException('Anrufer-ID muss eine Telefonnummer sein (z. B. +49 30 1234567).');
      }
    }
  }
}
