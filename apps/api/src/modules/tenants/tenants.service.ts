import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/security/password.js';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';

export interface ProvisionSubCompanyResult {
  tenant: {
    id: string;
    parent_tenant_id: string;
    name: string;
    slug: string;
    type: string;
    branding: any;
  };
  adminUser: {
    id: string;
    email: string;
    name: string;
    role: string;
  };
  wallet: {
    id: string;
    balance: number;
    currency: string;
  };
  sampleProject: {
    id: string;
    name: string;
  };
  provisionedAt: string;
  provisionDurationMs: number;
}

export interface SubCompanyItem {
  id: string;
  name: string;
  revenueSharePercent: number;
  adminUsername: string;
  userCount: number;
  status: 'Aktiv' | 'Deaktiviert';
  createdAt: string;
}

@Injectable()
export class TenantsService {
  constructor(private db: DatabaseService) {}

  async getAccessibleTenants(currentTenantId: string) {
    try {
      const res = await this.db.query(
        `WITH RECURSIVE tenant_tree AS (
           SELECT id, parent_tenant_id, name, slug, type, branding, is_active, 0 as level
           FROM tenants WHERE id = $1
           UNION ALL
           SELECT t.id, t.parent_tenant_id, t.name, t.slug, t.type, t.branding, t.is_active, tt.level + 1
           FROM tenants t INNER JOIN tenant_tree tt ON t.parent_tenant_id = tt.id
         )
         SELECT * FROM tenant_tree ORDER BY level ASC, name ASC`,
        [currentTenantId]
      );
      return (res.rows || []).filter((r: any) => r.is_active !== false);
    } catch (err) {
      if (isDatabaseConfigured()) throw err;
    }
    return [];
  }

  async updateBranding(tenantId: string, branding: { brand_name: string; primary_color: string; logo_url: string | null }) {
    if (!branding.brand_name || !branding.primary_color) {
      throw new BadRequestException('brand_name and primary_color are required');
    }

    try {
      const res = await this.db.query(
        `UPDATE tenants
         SET branding = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING id, name, slug, branding`,
        [JSON.stringify(branding), tenantId]
      );
      if (res.rows?.[0]) return res.rows[0];
    } catch (err) {
      if (isDatabaseConfigured()) throw err;
    }
    throw new NotFoundException('Firma nicht gefunden.');
  }

  /**
   * SPEC REQUIREMENT: 1-Click Provisioning of a new sub-company in under 10 minutes.
   */
  async provisionSubCompany(parentTenantId: string, params: {
    name: string;
    brandName?: string;
    adminEmail?: string;
    adminName?: string;
    adminPassword?: string;
    revenueSharePercent?: number;
  }) {
    const startTime = Date.now();
    const sub = await this.createSubCompany(parentTenantId, {
      name: params?.name,
      adminUsername: params?.adminName || params?.adminEmail || '',
      adminEmail: params?.adminEmail,
      password: params?.adminPassword,
      revenueSharePercent: params?.revenueSharePercent,
    });
    return { subCompany: sub, provisionedAt: new Date().toISOString(), provisionDurationMs: Date.now() - startTime };
  }

  // ------------------------------------------------------------------ Sub-companies (child tenants)

  private slugify(name: string) {
    const base = name
      .toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return base || 'firma';
  }

  private mapSub(r: any): SubCompanyItem {
    return {
      id: r.id,
      name: r.name,
      revenueSharePercent: Number(r.revenue_share_percent ?? 70),
      adminUsername: r.admin_name || '—',
      userCount: r.user_count || 0,
      status: r.is_active ? 'Aktiv' : 'Deaktiviert',
      createdAt: new Date(r.created_at).toLocaleDateString('de-DE'),
    };
  }

  async getSubCompanies(parentTenantId: string): Promise<SubCompanyItem[]> {
    if (!isDatabaseConfigured()) return [];
    const res = await this.db.query(
      `SELECT t.id, t.name, t.is_active, t.created_at, t.revenue_share_percent,
              (SELECT COUNT(*)::int FROM users u WHERE u.tenant_id = t.id) AS user_count,
              (SELECT COALESCE(u.display_name, u.email) FROM users u
                 JOIN user_roles ur ON ur.user_id = u.id AND ur.tenant_id = t.id
                 JOIN roles r ON r.id = ur.role_id AND r.slug = 'COMPANY_ADMIN'
               WHERE u.tenant_id = t.id ORDER BY u.created_at LIMIT 1) AS admin_name
       FROM tenants t WHERE t.parent_tenant_id = $1 ORDER BY t.created_at DESC`,
      [parentTenantId],
    );
    return res.rows.map((r: any) => this.mapSub(r));
  }

  async createSubCompany(
    parentTenantId: string,
    params: { name: string; revenueSharePercent?: number; adminUsername: string; password?: string; adminEmail?: string },
  ): Promise<SubCompanyItem> {
    const name = String(params?.name || '').trim();
    const adminName = String(params?.adminUsername || '').trim();
    const password = String(params?.password || '').trim();
    if (!name) throw new BadRequestException('Firmenname ist erforderlich.');
    if (!adminName) throw new BadRequestException('Admin-Benutzername ist erforderlich.');
    if (password.length < 8) throw new BadRequestException('Das Admin-Passwort muss mindestens 8 Zeichen lang sein.');
    const share = Number(params?.revenueSharePercent ?? 70);
    if (!Number.isFinite(share) || share < 0 || share > 100) throw new BadRequestException('Umsatzbeteiligung muss zwischen 0 und 100 liegen.');
    if (!isDatabaseConfigured()) throw new BadRequestException('Keine Datenbank konfiguriert.');

    let slug = this.slugify(name);
    const taken = await this.db.query(`SELECT 1 FROM tenants WHERE slug = $1`, [slug]);
    if (taken.rows.length) slug = `${slug}-${randomUUID().slice(0, 6)}`;

    const parent = await this.db.query(`SELECT minute_rate_eur, low_balance_threshold_eur FROM tenants WHERE id = $1`, [parentTenantId]);
    const t = await this.db.query(
      `INSERT INTO tenants (parent_tenant_id, name, slug, type, branding, minute_rate_eur, low_balance_threshold_eur, revenue_share_percent)
       VALUES ($1, $2, $3, 'CALL_CENTER_SUB', $4, $5, $6, $7) RETURNING id`,
      [
        parentTenantId,
        name,
        slug,
        JSON.stringify({ brand_name: name, primary_color: '#0b1220', logo_url: null }),
        parent.rows[0]?.minute_rate_eur ?? 0.04,
        parent.rows[0]?.low_balance_threshold_eur ?? 10,
        share,
      ],
    );
    const tenantId = t.rows[0].id;
    await this.db.query(`INSERT INTO wallets (tenant_id, balance, currency) VALUES ($1, 0, 'EUR') ON CONFLICT (tenant_id) DO NOTHING`, [tenantId]);

    const email = params.adminEmail?.includes('@')
      ? params.adminEmail.trim()
      : adminName.includes('@')
      ? adminName
      : `${this.slugify(adminName)}@${slug}.linkora`;
    const [first, ...rest] = adminName.includes('@') ? [adminName.split('@')[0]] : adminName.split(/\s+/);
    const hash = hashPassword(password);
    const u = await this.db.query(
      `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, default_mode, display_name)
       VALUES ($1, $2, $3, $4, $5, 'MANAGER', $6) RETURNING id`,
      [tenantId, email, hash, first, rest.join(' '), adminName],
    );
    await this.db.query(
      `INSERT INTO user_roles (user_id, role_id, tenant_id)
       SELECT $1, r.id, $2 FROM roles r WHERE r.slug = 'COMPANY_ADMIN' AND r.tenant_id IS NULL`,
      [u.rows[0].id, tenantId],
    );
    return (await this.getSubCompanies(parentTenantId)).find((s) => s.id === tenantId)!;
  }

  async updateSubCompany(
    parentTenantId: string,
    id: string,
    params: { name?: string; revenueSharePercent?: number; adminUsername?: string; status?: 'Aktiv' | 'Deaktiviert' },
  ): Promise<SubCompanyItem> {
    if (!isDatabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException(`Unterfirma ${id} nicht gefunden`);
    const sets: string[] = [];
    const values: any[] = [];
    const add = (col: string, v: any) => {
      values.push(v);
      sets.push(`${col} = $${values.length}`);
    };
    if (params?.name !== undefined && String(params.name).trim()) add('name', String(params.name).trim());
    if (params?.revenueSharePercent !== undefined) {
      const share = Number(params.revenueSharePercent);
      if (!Number.isFinite(share) || share < 0 || share > 100) throw new BadRequestException('Umsatzbeteiligung muss zwischen 0 und 100 liegen.');
      add('revenue_share_percent', share);
    }
    if (params?.status !== undefined) add('is_active', params.status === 'Aktiv');
    if (sets.length) {
      values.push(id, parentTenantId);
      const res = await this.db.query(
        `UPDATE tenants SET ${sets.join(', ')}, updated_at = NOW()
         WHERE id = $${values.length - 1} AND parent_tenant_id = $${values.length} RETURNING id`,
        values,
      );
      if (!res.rows[0]) throw new NotFoundException(`Unterfirma ${id} nicht gefunden`);
    }
    const sub = (await this.getSubCompanies(parentTenantId)).find((s) => s.id === id);
    if (!sub) throw new NotFoundException(`Unterfirma ${id} nicht gefunden`);
    return sub;
  }

  /** Sub-companies are deactivated, never hard-deleted (their leads and bookings stay intact). */
  async deleteSubCompany(parentTenantId: string, id: string): Promise<boolean> {
    if (!isDatabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return false;
    const res = await this.db.query(
      `UPDATE tenants SET is_active = false, updated_at = NOW() WHERE id = $1 AND parent_tenant_id = $2 RETURNING id`,
      [id, parentTenantId],
    );
    return res.rows.length > 0;
  }
}
