import { scryptSync } from 'node:crypto';
import { hashPassword, needsRehash, verifyPassword } from '../src/common/security/password.js';
import { PlatformService, assertPlatformAdmin, sha256, slugify } from '../src/modules/tenants/platform.service.js';

describe('Password hashing', () => {
  it('uses a random salt per account', () => {
    const a = hashPassword('Geheim-Passwort-1');
    const b = hashPassword('Geheim-Passwort-1');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('Geheim-Passwort-1', a)).toBe(true);
    expect(verifyPassword('falsch', a)).toBe(false);
    expect(needsRehash(a)).toBe(false);
  });

  it('still accepts the first (shared-salt) format and marks it for renewal', () => {
    const legacy = scryptSync('Altes-Passwort-1', 'linkora-secure-salt-2026', 32).toString('hex');
    expect(verifyPassword('Altes-Passwort-1', legacy)).toBe(true);
    expect(verifyPassword('anders', legacy)).toBe(false);
    expect(needsRehash(legacy)).toBe(true);
    expect(verifyPassword('x', '')).toBe(false);
  });
});

describe('Platform administration', () => {
  const platform = '11111111-1111-1111-1111-111111111111';

  it('only lets administrators of the platform company manage companies', () => {
    expect(() => assertPlatformAdmin({ tenantId: platform, role: 'COMPANY_ADMIN', mfa: true })).not.toThrow();
    // other companies' data only with the two-factor sign-in
    expect(() => assertPlatformAdmin({ tenantId: platform, role: 'COMPANY_ADMIN' })).toThrow();
    expect(() => assertPlatformAdmin({ tenantId: platform, role: 'AGENT' })).toThrow();
    expect(() => assertPlatformAdmin({ tenantId: 'andere-firma', role: 'COMPANY_ADMIN' })).toThrow();
    expect(() => assertPlatformAdmin({ tenantId: 'andere-firma', role: 'SUPER_ADMIN' })).toThrow();
    expect(() => assertPlatformAdmin(undefined)).toThrow();
  });

  it('builds readable company slugs', () => {
    expect(slugify('Müller & Söhne Callcenter GmbH')).toBe('mueller-soehne-callcenter-gmbh');
    expect(slugify('!!!')).toBe('firma');
  });
});

describe('Invitations', () => {
  const token = 'a'.repeat(43);
  const invite = (over: Record<string, any> = {}) => ({
    id: 'inv-1',
    user_id: 'u-1',
    tenant_id: 't-1',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    used_at: null,
    email: 'chefin@firma.example',
    name: 'Chefin',
    tenant_name: 'Firma GmbH',
    tenant_active: true,
    ...over,
  });

  const service = (row: any, calls: any[] = []) =>
    new PlatformService({
      query: async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM user_invites i')) return { rows: row ? [row] : [] };
        if (sql.startsWith('UPDATE user_invites SET used_at')) return { rows: row && !row.used_at ? [{ id: row.id }] : [] };
        return { rows: [] };
      },
    } as any);

  it('looks up invitations by the hash of the token only', async () => {
    const calls: any[] = [];
    const res = await service(invite(), calls).describeInvite(token);
    expect(res).toEqual({ valid: true, email: 'chefin@firma.example', name: 'Chefin', tenantName: 'Firma GmbH' });
    expect(calls[0].params).toEqual([sha256(token)]);
    expect(JSON.stringify(calls)).not.toContain(token);
  });

  it('rejects used, expired or unknown links', async () => {
    expect((await service(invite({ used_at: new Date().toISOString() })).describeInvite(token)).valid).toBe(false);
    expect((await service(invite({ expires_at: new Date(Date.now() - 1000).toISOString() })).describeInvite(token)).valid).toBe(false);
    expect((await service(null).describeInvite(token)).valid).toBe(false);
    expect((await service(invite({ tenant_active: false })).describeInvite(token)).valid).toBe(false);
  });

  it('sets a hashed password, activates the account and uses up the link', async () => {
    const calls: any[] = [];
    await expect(service(invite()).acceptInvite(token, 'Sicheres-Passwort-1')).rejects.toThrow('AGB');
    const res = await service(invite(), calls).acceptInvite(token, 'Sicheres-Passwort-1', { agb: true, avv: true, ip: '203.0.113.7', userAgent: 'Test' });
    expect(res).toEqual({ email: 'chefin@firma.example' });
    const userUpdate = calls.find((c) => c.sql.startsWith('UPDATE users SET password_hash'));
    expect(userUpdate.params[0]).toBe('u-1');
    expect(verifyPassword('Sicheres-Passwort-1', userUpdate.params[1])).toBe(true);
    expect(userUpdate.sql).toContain('is_active = true');
    // AGB and AVV recorded with version, IP and browser
    const legal = calls.filter((c) => c.sql.includes('INSERT INTO legal_acceptances'));
    expect(legal.map((c) => c.params[3])).toEqual(['AGB', 'AVV']);
    expect(legal[0].params.slice(5)).toEqual(['203.0.113.7', 'Test']);
  });

  it('refuses short passwords and links that were already used', async () => {
    await expect(service(invite()).acceptInvite(token, 'kurz')).rejects.toThrow('mindestens 10');
    await expect(service(invite({ used_at: new Date().toISOString() })).acceptInvite(token, 'Sicheres-Passwort-1', { agb: true, avv: true })).rejects.toThrow();
  });
});

describe('Leads of all companies', () => {
  it('only reads leads of companies on the platform and filters by company', async () => {
    const calls: any[] = [];
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test';
    const svc = new PlatformService({
      query: async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        return { rows: sql.includes('COUNT(*)::int AS total') ? [{ total: 1 }] : [] };
      },
    } as any);
    const res = await svc.listCustomerLeads({ tenantId: '33333333-3333-3333-3333-333333333333', search: 'Muster' });
    expect(res.meta.total).toBe(1);
    const list = calls.find((c) => c.sql.includes('FROM leads l') && c.sql.includes('ORDER BY l.created_at DESC'));
    expect(list.sql).toContain('t.is_platform_customer = true');
    expect(list.params).toEqual(['33333333-3333-3333-3333-333333333333', '%Muster%']);
  });
});
