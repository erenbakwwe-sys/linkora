import { randomBytes, scryptSync } from 'node:crypto';
import { safeEqual } from './secrets.js';

/** Salt used by the first password format (same for every account). Only read, never written. */
const LEGACY_SALT = 'linkora-secure-salt-2026';
const PREFIX = 'scrypt$';

/** Password hash with its own random salt per account: `scrypt$<salt hex>$<hash hex>`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${PREFIX}${salt}$${hash}`;
}

/** Checks a password against both the current and the first (shared-salt) format. */
export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!password || !stored || typeof stored !== 'string') return false;
  if (stored.startsWith(PREFIX)) {
    const [salt, hash] = stored.slice(PREFIX.length).split('$');
    if (!salt || !hash) return false;
    return safeEqual(scryptSync(password, salt, 32).toString('hex'), hash);
  }
  return safeEqual(scryptSync(password, LEGACY_SALT, 32).toString('hex'), stored);
}

/** True for hashes in the first format; they are replaced at the next successful login. */
export function needsRehash(stored: string | null | undefined): boolean {
  return !!stored && !stored.startsWith(PREFIX);
}
