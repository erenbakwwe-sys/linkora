import { PlatformAdminGuard } from '../src/common/guards/roles.guard.js';
import { LoginLimiter, attemptKey } from '../src/common/security/login-limiter.js';
import { FinancesController } from '../src/modules/finances/finances.controller.js';

const PLATFORM = '11111111-1111-1111-1111-111111111111';
const FIRMA = '55555555-5555-5555-5555-555555555555';
const ctx = (user: any) => ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as any;

describe('Money is only credited by the platform', () => {
  const calls: string[] = [];
  const svc: any = {
    platformTopUp: async () => calls.push('topup'),
    decideTopupRequest: async () => calls.push('decide'),
  };
  const c = new FinancesController(svc);
  const firmAdmin = { id: 'u1', tenantId: FIRMA, role: 'COMPANY_ADMIN', mfa: true };
  const platformAdmin = { id: 'u2', tenantId: PLATFORM, role: 'COMPANY_ADMIN', mfa: true };

  it('refuses a company admin topping up its own wallet or approving its own transfer', async () => {
    expect(() => c.topUpWallet({ amount: 1000 }, firmAdmin, FIRMA)).toThrow();
    expect(() => c.approveTopupRequest('r1', firmAdmin)).toThrow();
    expect(() => c.rejectTopupRequest('r1', firmAdmin)).toThrow();
    expect(calls).toEqual([]);
  });

  it('lets the platform administrator (with second factor) do it', async () => {
    await c.topUpWallet({ amount: 10, tenantId: FIRMA }, platformAdmin, PLATFORM);
    await c.approveTopupRequest('r1', platformAdmin);
    expect(calls).toEqual(['topup', 'decide']);
    expect(() => c.approveTopupRequest('r1', { ...platformAdmin, mfa: false })).toThrow();
  });
});

describe('Platform-only endpoints', () => {
  it('admits only administrators of the platform company', () => {
    const g = new PlatformAdminGuard();
    expect(g.canActivate(ctx({ tenantId: PLATFORM, role: 'COMPANY_ADMIN' }))).toBe(true);
    expect(g.canActivate(ctx({ tenantId: PLATFORM, role: 'AGENT' }))).toBe(false);
    expect(g.canActivate(ctx({ tenantId: FIRMA, role: 'COMPANY_ADMIN' }))).toBe(false);
    expect(g.canActivate(ctx(undefined))).toBe(false);
  });
});

describe('Failed sign-in limit', () => {
  const prev = process.env.DATABASE_URL;
  beforeAll(() => {
    process.env.DATABASE_URL = prev || 'postgres://test';
  });
  afterAll(() => {
    if (prev === undefined) delete process.env.DATABASE_URL;
  });

  it('blocks after too many failures and never stores the account name in clear text', async () => {
    const rows: string[] = [];
    const db: any = {
      query: async (sql: string, params: any[]) => {
        if (sql.startsWith('INSERT')) rows.push(...params[0]);
        if (sql.startsWith('SELECT')) {
          const keys: string[] = params[0];
          return { rows: keys.map((k) => ({ key: k, n: rows.filter((r) => r === k).length })) };
        }
        return { rows: [] };
      },
    };
    const l = new LoginLimiter(db);
    const key = attemptKey('login', 'Clara@Example.de');
    expect(key).toBe(attemptKey('login', ' clara@example.de '));
    expect(key).not.toContain('clara');
    for (let i = 0; i < 3; i++) await l.fail([key]);
    await expect(l.check([{ key, max: 4 }])).resolves.toBeUndefined();
    await l.fail([key]);
    await expect(l.check([{ key, max: 4 }])).rejects.toThrow('Zu viele');
  });
});
