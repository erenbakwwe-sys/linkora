import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsSystem } from '../../common/services/request-context.js';
import { PlatformService } from './platform.service.js';

export interface PartnerApplicationInput {
  company?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  agents?: number | string;
  message?: string;
  privacy?: boolean;
  /** hidden field; bots fill it in */
  website?: string;
}

/** Simple per-IP limit for the public form (per server instance). */
const recent = new Map<string, number[]>();
function rateLimited(ip: string, max = 5, windowMs = 3600_000) {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) return true;
  list.push(now);
  recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return false;
}

/** Call centers apply on the website ("Partner werden"); the platform accepts and invites them. */
@Injectable()
export class PartnerApplicationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly platform: PlatformService,
  ) {}

  async apply(input: PartnerApplicationInput, ip?: string | null) {
    if (input?.website) return { received: true }; // honeypot: pretend success
    const clientIp = String(ip || '').split(',')[0].trim().replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
    if (rateLimited(clientIp)) throw new BadRequestException('Zu viele Anfragen. Bitte später erneut versuchen.');
    const company = String(input?.company || '').trim().slice(0, 200);
    const contactName = String(input?.contactName || '').trim().slice(0, 120);
    const email = String(input?.email || '').trim().toLowerCase().slice(0, 255);
    const phone = String(input?.phone || '').trim().slice(0, 40) || null;
    const message = String(input?.message || '').trim().slice(0, 2000) || null;
    const agentsN = Math.round(Number(input?.agents));
    const agents = Number.isFinite(agentsN) && agentsN > 0 && agentsN < 10000 ? agentsN : null;
    if (company.length < 2) throw new BadRequestException('Bitte den Firmennamen angeben.');
    if (contactName.length < 2) throw new BadRequestException('Bitte einen Ansprechpartner angeben.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException('Bitte eine gültige E-Mail-Adresse angeben.');
    if (input?.privacy !== true) throw new BadRequestException('Bitte der Verarbeitung Ihrer Angaben zustimmen.');
    if (!isDatabaseConfigured()) throw new BadRequestException('Derzeit nicht möglich.');
    await runAsSystem(async () => {
      const open = await this.db.query(`SELECT 1 FROM partner_applications WHERE email = $1 AND status = 'NEU' LIMIT 1`, [email]);
      if (open.rows.length) return;
      await this.db.query(
        `INSERT INTO partner_applications (company, contact_name, email, phone, agents, message, client_ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [company, contactName, email, phone, agents, message, clientIp],
      );
    });
    return { received: true };
  }

  async list() {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsSystem(() =>
      this.db.query(
        `SELECT a.*, t.name AS tenant_name FROM partner_applications a LEFT JOIN tenants t ON t.id = a.tenant_id
          ORDER BY (a.status = 'NEU') DESC, a.created_at DESC LIMIT 300`,
      ),
    );
    return r.rows.map((a: any) => ({
      id: a.id,
      company: a.company,
      contactName: a.contact_name,
      email: a.email,
      phone: a.phone,
      agents: a.agents,
      message: a.message,
      status: a.status,
      tenantId: a.tenant_id,
      tenantName: a.tenant_name,
      createdAt: new Date(a.created_at).toISOString(),
      decidedAt: a.decided_at ? new Date(a.decided_at).toISOString() : null,
      decidedBy: a.decided_by,
    }));
  }

  private async load(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id || '')) throw new NotFoundException('Bewerbung nicht gefunden.');
    const r = await runAsSystem(() => this.db.query(`SELECT * FROM partner_applications WHERE id = $1`, [id]));
    if (!r.rows[0]) throw new NotFoundException('Bewerbung nicht gefunden.');
    if (r.rows[0].status !== 'NEU') throw new BadRequestException('Über diese Bewerbung wurde bereits entschieden.');
    return r.rows[0];
  }

  /** Creates the company with its invited administrator; returns the invitation link. */
  async accept(id: string, actor?: { id?: string; email?: string }) {
    const a = await this.load(id);
    const created = await this.platform.createCustomer({ name: a.company, adminName: a.contact_name, adminEmail: a.email }, actor?.id);
    await runAsSystem(() =>
      this.db.query(
        `UPDATE partner_applications SET status = 'ANGENOMMEN', tenant_id = $2, decided_at = NOW(), decided_by = $3 WHERE id = $1`,
        [id, created.tenantId, actor?.email || null],
      ),
    );
    return { ...created, company: a.company };
  }

  async reject(id: string, actor?: { email?: string }) {
    await this.load(id);
    await runAsSystem(() =>
      this.db.query(`UPDATE partner_applications SET status = 'ABGELEHNT', decided_at = NOW(), decided_by = $2 WHERE id = $1`, [
        id,
        actor?.email || null,
      ]),
    );
    return { rejected: true };
  }
}
