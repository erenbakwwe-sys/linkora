import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getJwtSecret } from './secrets.js';

/**
 * Encryption of integration credentials (API keys, tokens, SIP passwords) stored in the database.
 * AES-256-GCM. Key: INTEGRATION_ENCRYPTION_KEY (32 bytes as 64 hex chars or base64); without it the
 * key is derived from JWT_SECRET (server-only secret). Changing the key makes stored credentials
 * unreadable – they then have to be entered again.
 */
function key(): Buffer {
  const raw = (process.env.INTEGRATION_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  if (raw) {
    const b = Buffer.from(raw, 'base64');
    if (b.length === 32) return b;
  }
  return createHash('sha256').update(`linkora-integrations:${getJwtSecret()}`).digest();
}

/** `v1.<iv>.<tag>.<ciphertext>` (base64url parts). */
export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value ?? {}), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptJson<T = Record<string, string>>(box: string | null | undefined): T | null {
  if (!box) return null;
  const [v, iv, tag, data] = String(box).split('.');
  if (v !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const plain = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

/** What may be shown about a secret: only that it exists and its last 4 characters. */
export function secretHint(value: string | null | undefined): string | null {
  const v = String(value || '');
  return v ? `…${v.slice(-4)}` : null;
}
