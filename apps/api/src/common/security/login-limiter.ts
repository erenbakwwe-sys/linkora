import { HttpException, HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { DatabaseService } from '../services/database.service.js';
import { isDatabaseConfigured } from '../services/database.service.js';

const WINDOW_MIN = 15;

export const attemptKey = (kind: string, value: string) =>
  `${kind}:${createHash('sha256').update(String(value || '').trim().toLowerCase()).digest('hex').slice(0, 40)}`;

/**
 * Limits failed sign-ins (password guessing): per account and per IP address within 15 minutes.
 * Stored in the database, so it holds across server instances. Never blocks when the table is
 * missing or the database is unavailable.
 */
export class LoginLimiter {
  constructor(private readonly db: DatabaseService) {}

  async check(limits: { key: string; max: number }[]) {
    if (!isDatabaseConfigured() || !limits.length) return;
    try {
      const r = await this.db.query(
        `SELECT key, COUNT(*)::int AS n FROM login_attempts WHERE key = ANY($1) AND at > NOW() - ($2 || ' minutes')::interval GROUP BY key`,
        [limits.map((l) => l.key), String(WINDOW_MIN)],
      );
      for (const row of r.rows) {
        const l = limits.find((x) => x.key === row.key);
        if (l && row.n >= l.max) {
          throw new HttpException(
            { statusCode: 429, message: `Zu viele fehlgeschlagene Anmeldeversuche. Bitte in ${WINDOW_MIN} Minuten erneut versuchen.` },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }
    } catch (e) {
      if (e instanceof HttpException) throw e;
    }
  }

  async fail(keys: string[]) {
    if (!isDatabaseConfigured()) return;
    try {
      await this.db.query(`INSERT INTO login_attempts (key) SELECT unnest($1::text[])`, [keys]);
      if (Math.random() < 0.02) await this.db.query(`DELETE FROM login_attempts WHERE at < NOW() - INTERVAL '1 day'`);
    } catch {
      /* never block sign-in because of the limiter */
    }
  }

  async clear(key: string) {
    if (!isDatabaseConfigured()) return;
    await this.db.query(`DELETE FROM login_attempts WHERE key = $1`, [key]).catch(() => undefined);
  }
}

export const clientIp = (req: any) =>
  String(req?.headers?.['x-forwarded-for'] || req?.ip || '')
    .split(',')[0]
    .trim()
    .replace(/^::ffff:/, '') || 'unknown';
