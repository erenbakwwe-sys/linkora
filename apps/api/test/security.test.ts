import { JwtService } from '@nestjs/jwt';
import { base32Encode, generateRecoveryCodes, hashRecoveryCode, totpCode, verifyTotp } from '../src/common/security/totp.js';
import { encryptJson } from '../src/common/security/secret-box.js';
import { hashPassword } from '../src/common/security/password.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { SecurityService } from '../src/modules/security/security.service.js';

describe('TOTP (RFC 6238)', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('matches the official test vectors', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totpCode(secret, 59_000)).toBe('287082');
    expect(totpCode(secret, 1_111_111_109_000)).toBe('081804');
    expect(totpCode(secret, 1_234_567_890_000)).toBe('005924');
  });

  it('accepts ±30 s of clock drift, nothing more', () => {
    const t = 1_234_567_890_000;
    expect(verifyTotp(secret, totpCode(secret, t - 30_000), t)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, t + 30_000), t)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, t - 90_000), t)).toBe(false);
    expect(verifyTotp(secret, 'abcdef', t)).toBe(false);
  });

  it('creates recovery codes that are only stored as hashes', () => {
    const { codes, hashes } = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(hashes[0]).toBe(hashRecoveryCode(codes[0]));
    expect(hashes[0]).not.toContain(codes[0]);
  });
});

describe('Two-factor sign-in', () => {
  const secret = base32Encode(Buffer.from('abcdefghijabcdefghij'));
  const recovery = generateRecoveryCodes(2);
  const userRow = () => ({
    id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    email: 'admin@calendra.example',
    first_name: 'Ada',
    tenant_id: '11111111-1111-1111-1111-111111111111',
    password_hash: hashPassword('Sehr-Geheim-123'),
    role_slug: 'COMPANY_ADMIN',
    totp_enabled: true,
    totp_secret_enc: encryptJson({ secret }),
    totp_recovery: [...recovery.hashes],
  });

  const make = () => {
    const row = userRow();
    const db = {
      row,
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM users u')) return { rows: [row] };
        if (sql.startsWith('UPDATE users SET totp_recovery')) row.totp_recovery = JSON.parse(params[1]);
        return { rows: [] };
      },
    };
    const jwt = new JwtService({ secret: 'test-secret-test-secret-test-secret' });
    const auth = new AuthService(db as any, jwt, { log: async () => 'x' } as any, {} as any);
    return { auth, db, jwt };
  };

  it('asks for the code after the password and only then issues tokens', async () => {
    const { auth, jwt } = make();
    const step1: any = await auth.login('admin@calendra.example', 'Sehr-Geheim-123');
    expect(step1.mfaRequired).toBe(true);
    expect(step1.accessToken).toBeUndefined();
    await expect(auth.verifyMfa(step1.mfaToken, '000000')).rejects.toThrow('falsch');
    const done: any = await auth.verifyMfa(step1.mfaToken, totpCode(secret));
    const claims: any = jwt.decode(done.accessToken);
    expect(claims.mfa).toBe(true);
    expect(done.user.mfa).toBe(true);
  });

  it('accepts each recovery code once', async () => {
    const { auth, db } = make();
    const step1: any = await auth.login('admin@calendra.example', 'Sehr-Geheim-123');
    await auth.verifyMfa(step1.mfaToken, recovery.codes[0]);
    expect(db.row.totp_recovery).toHaveLength(1);
    await expect(auth.verifyMfa(step1.mfaToken, recovery.codes[0])).rejects.toThrow();
  });

  it('does not accept the half-finished sign-in token as a login', async () => {
    const { auth } = make();
    const step1: any = await auth.login('admin@calendra.example', 'Sehr-Geheim-123');
    await expect(auth.verifyMfa('kaputt', totpCode(secret))).rejects.toThrow('abgelaufen');
    expect(step1.mfaToken.split('.')).toHaveLength(3);
  });
});

describe('Setting up two-factor sign-in', () => {
  it('needs a correct code from the app before it is switched on', async () => {
    const row: any = { id: 'u1', email: 'a@b.de', tenant_id: 't1', totp_enabled: false, totp_secret_enc: null, totp_recovery: null };
    const db = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.startsWith('SELECT id, email, tenant_id, totp_enabled')) return { rows: [row] };
        if (sql.startsWith('UPDATE users SET totp_secret_enc')) row.totp_secret_enc = params[1];
        if (sql.startsWith('UPDATE users SET totp_enabled = true')) {
          row.totp_enabled = true;
          row.totp_recovery = JSON.parse(params[1]);
        }
        return { rows: [] };
      },
    };
    const svc = new SecurityService(db as any);
    const setup = await svc.twoFactorSetup('u1');
    expect(setup.otpauthUrl).toContain('otpauth://totp/Linkora');
    expect(row.totp_secret_enc).not.toContain(setup.secret);
    await expect(svc.twoFactorEnable('u1', '000000')).rejects.toThrow('stimmt nicht');
    const on = await svc.twoFactorEnable('u1', totpCode(setup.secret));
    expect(on.recoveryCodes).toHaveLength(8);
    expect(row.totp_enabled).toBe(true);
  });
});
