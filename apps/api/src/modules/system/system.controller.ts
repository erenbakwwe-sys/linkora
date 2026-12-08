import { Public } from '../../common/guards/public.decorator.js';
import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { normalizePhoneNumber } from '@linkora/shared';
import { CurrentTenant } from '../../common/guards/user.decorator.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { DatabaseService } from '../../common/services/database.service.js';
import { BootstrapService } from './bootstrap.service.js';

/** Removes anything that looks like a connection string or credentials from an error message. */
function sanitize(msg: unknown): string {
  return String(msg ?? '')
    .replace(/postgres(ql)?:\/\/[^\s'"]+/gi, 'postgres://***')
    .replace(/password[^\s,;]*/gi, 'password=***')
    .slice(0, 400);
}

/** Response time check without sign-in (no data): database round trip and server region. */
@ApiTags('System')
@Controller('system')
export class PingController {
  constructor(private readonly db: DatabaseService) {}

  @Public()
  @Get('ping')
  async ping() {
    const t0 = Date.now();
    let dbMs: number | null = null;
    try {
      await this.db.query('SELECT 1');
      const t1 = Date.now();
      await this.db.query('SELECT 1');
      dbMs = Date.now() - t1;
    } catch {
      dbMs = null;
    }
    return { ok: true, region: process.env.VERCEL_REGION || null, dbRoundTripMs: dbMs, totalMs: Date.now() - t0 };
  }

}

@ApiTags('System')
@Controller('system')
@UseGuards(RolesGuard)
@Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
export class SystemController {
  constructor(
    private readonly db: DatabaseService,
    private readonly bootstrap: BootstrapService,
  ) {}

  @Post('bootstrap')
  @ApiOperation({ summary: 'Legt die echten Stammdaten an (idempotent, keine Demo-Daten)' })
  runBootstrap() {
    return this.bootstrap.run();
  }

  /**
   * Re-normalizes lead phone numbers from the original input (e.g. partner numbers sent as
   * "4917…" that were stored as "+4949…"). Dry run by default; writes only with ?apply=true.
   */
  @Post('repair-phones')
  @ApiOperation({ summary: 'Telefonnummern neu normalisieren (Standard: nur Vorschau, ?apply=true schreibt)' })
  async repairPhones(@CurrentTenant() tenantId: string, @Query('apply') apply?: string) {
    const rows = await this.db.query(
      `SELECT id, first_name, last_name, phone_raw, phone_e164, line_type,
              extra_data->'partnerPayload'->>'telefon' AS partner_phone
       FROM leads WHERE tenant_id = $1`,
      [tenantId],
    );
    const changes: any[] = [];
    for (const r of rows.rows) {
      const source = r.partner_phone || r.phone_raw;
      const n = normalizePhoneNumber(String(source || ''), 'DE');
      if (n.isValid && n.e164 && n.e164 !== r.phone_e164) {
        changes.push({ id: r.id, name: `${r.first_name} ${r.last_name}`, input: source, from: r.phone_e164, to: n.e164, lineType: n.lineType });
      }
    }
    if (apply === 'true') {
      for (const c of changes) {
        await this.db.query(
          `UPDATE leads SET phone_e164 = $1, line_type = $2, updated_at = NOW() WHERE id = $3 AND tenant_id = $4`,
          [c.to, c.lineType, c.id, tenantId],
        );
      }
    }
    return { applied: apply === 'true', checked: rows.rows.length, changed: changes.length, changes };
  }

  @Get('health')
  @ApiOperation({ summary: 'Datenbank-Diagnose (nur Admins, ohne Zugangsdaten)' })
  async health() {
    const url = process.env.DATABASE_URL || '';
    let host = '';
    try {
      host = url ? new URL(url).hostname.replace(/^[^.]+/, (s) => s.slice(0, 6) + '…') : '';
    } catch {
      host = 'unparseable';
    }
    const result: Record<string, any> = {
      databaseUrlConfigured: Boolean(url),
      host,
      sslmodeInUrl: /sslmode=/.test(url),
      nodeEnv: process.env.NODE_ENV || null,
    };

    try {
      const r = await this.db.query('SELECT current_database() AS db, version() AS version');
      result.connected = true;
      result.database = r.rows[0]?.db;
      result.version = String(r.rows[0]?.version || '').split(' on ')[0];
    } catch (err: any) {
      result.connected = false;
      result.connectError = sanitize(err?.message || err);
      result.connectErrorCode = err?.code || null;
      return result;
    }

    try {
      const t = await this.db.query(
        `SELECT table_schema, table_name FROM information_schema.tables
         WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1,2`,
      );
      result.tables = t.rows.map((x: any) => `${x.table_schema}.${x.table_name}`);
    } catch (err: any) {
      result.tablesError = sanitize(err?.message);
    }

    for (const table of ['tenants', 'users', 'user_roles', 'roles', 'projects', 'leads', 'wallets', 'campaigns']) {
      try {
        const c = await this.db.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
        (result.counts ||= {})[table] = c.rows[0]?.n;
      } catch (err: any) {
        (result.countErrors ||= {})[table] = sanitize(err?.message);
      }
    }

    try {
      const cols = await this.db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='users' ORDER BY ordinal_position`,
      );
      result.usersColumns = cols.rows.map((x: any) => x.column_name);
    } catch {
      // ignore
    }
    return result;
  }
}
