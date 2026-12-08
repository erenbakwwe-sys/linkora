import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DatabaseService, isDatabaseConfigured } from '../../common/services/database.service.js';
import { runAsTenant } from '../../common/services/request-context.js';
import { getPlatformTenantId } from '../../common/security/secrets.js';
import { SmsService } from '../../common/services/sms.service.js';
import { berlinDate, berlinLabel, berlinToUtc, isoWeekday } from '../../common/services/berlin-time.js';
import { HANSE_PROJECT_ID, HanseService } from './hanse.service.js';

const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface AdvisorInput {
  name?: string;
  phone?: string | null;
  postalPrefixes?: string | null;
  workStart?: number;
  workEnd?: number;
  workdays?: number[];
  slotMinutes?: number;
  isActive?: boolean;
}

const mapAdvisor = (a: any) => ({
  id: a.id,
  name: a.name,
  phone: a.phone,
  postalPrefixes: a.postal_prefixes || '',
  workStart: Number(a.work_start),
  workEnd: Number(a.work_end),
  workdays: String(a.workdays || '')
    .split(',')
    .map(Number)
    .filter((n) => n >= 1 && n <= 7),
  slotMinutes: Number(a.slot_minutes),
  isActive: !!a.is_active,
});

/** Whether an advisor covers a postal code (no prefixes = everywhere). */
export function coversPostalCode(prefixes: string, postalCode?: string | null): boolean {
  const list = String(prefixes || '')
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!list.length || !postalCode) return true;
  return list.some((p) => String(postalCode).startsWith(p));
}

/**
 * Appointment calendar for the free water analysis (platform company): advisors with working
 * hours, free slots, bookings without overlaps, SMS confirmation to the customer.
 */
@Injectable()
export class HanseCalendarService {
  constructor(
    private readonly db: DatabaseService,
    private readonly hanse: HanseService,
    @Optional() private readonly sms?: SmsService,
  ) {}

  private platform() {
    return getPlatformTenantId();
  }

  // ------------------------------------------------------------------ advisors

  async advisors(all = false) {
    if (!isDatabaseConfigured()) return [];
    const r = await runAsTenant(this.platform(), () =>
      this.db.query(`SELECT * FROM hanse_advisors WHERE tenant_id = $1 ${all ? '' : 'AND is_active'} ORDER BY name`, [this.platform()]),
    );
    return r.rows.map(mapAdvisor);
  }

  private cleanAdvisor(input: AdvisorInput, partial: boolean) {
    const out: Record<string, any> = {};
    if (!partial || input.name !== undefined) {
      const name = String(input.name || '').trim();
      if (name.length < 2) throw new BadRequestException('Name des Beraters fehlt.');
      out.name = name.slice(0, 120);
    }
    if (input.phone !== undefined) out.phone = String(input.phone || '').trim().slice(0, 40) || null;
    if (input.postalPrefixes !== undefined) {
      out.postal_prefixes =
        String(input.postalPrefixes || '')
          .split(/[\s,;]+/)
          .filter((p) => /^\d{1,5}$/.test(p))
          .join(', ')
          .slice(0, 200) || null;
    }
    const hour = (v: any, d: number) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n >= 0 && n <= 24 ? n : d;
    };
    if (!partial || input.workStart !== undefined) out.work_start = hour(input.workStart, 9);
    if (!partial || input.workEnd !== undefined) out.work_end = hour(input.workEnd, 18);
    if (out.work_start !== undefined && out.work_end !== undefined && out.work_end <= out.work_start) {
      throw new BadRequestException('Arbeitsende muss nach dem Arbeitsbeginn liegen.');
    }
    if (!partial || input.workdays !== undefined) {
      const days = Array.from(new Set((input.workdays || [1, 2, 3, 4, 5]).map(Number).filter((n) => n >= 1 && n <= 7))).sort();
      if (!days.length) throw new BadRequestException('Mindestens ein Arbeitstag.');
      out.workdays = days.join(',');
    }
    if (!partial || input.slotMinutes !== undefined) {
      const m = Math.round(Number(input.slotMinutes ?? 60));
      if (![30, 45, 60, 90, 120].includes(m)) throw new BadRequestException('Termindauer: 30, 45, 60, 90 oder 120 Minuten.');
      out.slot_minutes = m;
    }
    if (input.isActive !== undefined) out.is_active = !!input.isActive;
    return out;
  }

  async createAdvisor(input: AdvisorInput) {
    const v = this.cleanAdvisor(input, false);
    const r = await runAsTenant(this.platform(), () =>
      this.db.query(
        `INSERT INTO hanse_advisors (tenant_id, name, phone, postal_prefixes, work_start, work_end, workdays, slot_minutes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [this.platform(), v.name, v.phone ?? null, v.postal_prefixes ?? null, v.work_start, v.work_end, v.workdays, v.slot_minutes],
      ),
    );
    return mapAdvisor(r.rows[0]);
  }

  async updateAdvisor(id: string, input: AdvisorInput) {
    if (!UUID.test(id || '')) throw new NotFoundException('Berater nicht gefunden.');
    const v = this.cleanAdvisor(input, true);
    const keys = Object.keys(v);
    if (!keys.length) throw new BadRequestException('Keine Änderungen.');
    const r = await runAsTenant(this.platform(), async () => {
      const cur = await this.db.query(`SELECT * FROM hanse_advisors WHERE id = $1 AND tenant_id = $2`, [id, this.platform()]);
      if (!cur.rows[0]) throw new NotFoundException('Berater nicht gefunden.');
      const ws = v.work_start ?? cur.rows[0].work_start;
      const we = v.work_end ?? cur.rows[0].work_end;
      if (we <= ws) throw new BadRequestException('Arbeitsende muss nach dem Arbeitsbeginn liegen.');
      const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(', ');
      return this.db.query(`UPDATE hanse_advisors SET ${sets} WHERE id = $1 AND tenant_id = $2 RETURNING *`, [
        id,
        this.platform(),
        ...keys.map((k) => v[k]),
      ]);
    });
    return mapAdvisor(r.rows[0]);
  }

  // ------------------------------------------------------------------ calendar

  /** Appointments of a period (default: 7 days from `from`). */
  async calendar(from?: string, days = 7) {
    const start = DATE.test(from || '') ? (from as string) : berlinDate(new Date());
    const n = Math.min(Math.max(Math.round(days) || 7, 1), 31);
    const fromUtc = berlinToUtc(start, 0);
    const toUtc = new Date(fromUtc.getTime() + n * 86400000 + 2 * 3600000);
    const [advisors, appts] = await Promise.all([
      this.advisors(true),
      runAsTenant(this.platform(), () =>
        this.db.query(
          `SELECT a.*, l.first_name, l.last_name, l.postal_code, l.city, l.phone_e164
             FROM hanse_appointments a JOIN leads l ON l.id = a.lead_id
            WHERE a.tenant_id = $1 AND a.starts_at >= $2 AND a.starts_at < $3
            ORDER BY a.starts_at`,
          [this.platform(), fromUtc.toISOString(), toUtc.toISOString()],
        ),
      ),
    ]);
    return {
      from: start,
      days: n,
      advisors,
      appointments: appts.rows.map((a: any) => this.mapAppointment(a)),
      smsConfigured: !!this.sms?.isConfigured(),
    };
  }

  private mapAppointment(a: any) {
    return {
      id: a.id,
      leadId: a.lead_id,
      advisorId: a.advisor_id,
      startsAt: new Date(a.starts_at).toISOString(),
      endsAt: new Date(a.ends_at).toISOString(),
      status: a.status,
      note: a.note,
      smsStatus: a.sms_status,
      smsError: a.sms_error,
      customer: a.first_name !== undefined ? [a.first_name, a.last_name].filter(Boolean).join(' ') : undefined,
      postalCode: a.postal_code,
      city: a.city,
    };
  }

  /** Free slots of every active advisor on a day; advisors outside the postal area come last. */
  async freeSlots(date: string, postalCode?: string) {
    if (!DATE.test(date || '')) throw new BadRequestException('Datum fehlt (JJJJ-MM-TT).');
    const advisors = await this.advisors(false);
    const wd = isoWeekday(date);
    const dayStart = berlinToUtc(date, 0);
    const dayEnd = new Date(dayStart.getTime() + 26 * 3600000);
    const busy = await runAsTenant(this.platform(), () =>
      this.db.query(
        `SELECT advisor_id, starts_at, ends_at FROM hanse_appointments
          WHERE tenant_id = $1 AND status IN ('BOOKED', 'DONE') AND starts_at < $3 AND ends_at > $2`,
        [this.platform(), dayStart.toISOString(), dayEnd.toISOString()],
      ),
    );
    const now = Date.now();
    const result = advisors
      .filter((a) => a.workdays.includes(wd))
      .map((a) => {
        const taken = busy.rows.filter((b: any) => b.advisor_id === a.id);
        const slots: string[] = [];
        for (let m = a.workStart * 60; m + a.slotMinutes <= a.workEnd * 60; m += a.slotMinutes) {
          const s = berlinToUtc(date, Math.floor(m / 60), m % 60);
          const e = new Date(s.getTime() + a.slotMinutes * 60000);
          if (s.getTime() < now + 30 * 60000) continue;
          const clash = taken.some((b: any) => new Date(b.starts_at) < e && new Date(b.ends_at) > s);
          if (!clash) slots.push(s.toISOString());
        }
        return { advisor: a, inArea: coversPostalCode(a.postalPrefixes, postalCode), slots };
      });
    result.sort((x, y) => Number(y.inArea) - Number(x.inArea) || x.advisor.name.localeCompare(y.advisor.name));
    return { date, postalCode: postalCode || null, advisors: result, smsConfigured: !!this.sms?.isConfigured() };
  }

  /** Books the water analysis for a lead of the platform company; optional SMS to the customer. */
  async book(
    leadId: string,
    input: { advisorId?: string; startsAt?: string; note?: string; sendSms?: boolean },
    actor?: { id?: string; email?: string },
  ) {
    if (!UUID.test(leadId || '') || !UUID.test(input?.advisorId || '')) throw new BadRequestException('Lead oder Berater fehlt.');
    const start = new Date(String(input?.startsAt || ''));
    if (Number.isNaN(start.getTime())) throw new BadRequestException('Terminzeit fehlt.');
    if (start.getTime() < Date.now() - 5 * 60000) throw new BadRequestException('Der Termin liegt in der Vergangenheit.');
    const platform = this.platform();
    const note = String(input?.note || '').trim().slice(0, 500) || null;

    const booked = await this.db.withTenant(platform, async (client) => {
      const lead = (
        await client.query(
          `SELECT id, project_id, status, first_name, last_name, phone_e164, phone_raw FROM leads WHERE id = $1 AND tenant_id = $2`,
          [leadId, platform],
        )
      ).rows[0];
      if (!lead) throw new NotFoundException('Lead nicht gefunden.');
      if (lead.project_id !== HANSE_PROJECT_ID) throw new BadRequestException('Kein Hanse-Wasserfilter-Lead.');
      // the advisor row is locked, so two bookings for the same advisor cannot overlap
      const advisor = (
        await client.query(`SELECT * FROM hanse_advisors WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [input.advisorId, platform])
      ).rows[0];
      if (!advisor || !advisor.is_active) throw new BadRequestException('Berater nicht verfügbar.');
      const end = new Date(start.getTime() + Number(advisor.slot_minutes) * 60000);
      const clash = await client.query(
        `SELECT 1 FROM hanse_appointments
          WHERE advisor_id = $1 AND status IN ('BOOKED', 'DONE') AND starts_at < $3 AND ends_at > $2 LIMIT 1`,
        [advisor.id, start.toISOString(), end.toISOString()],
      );
      if (clash.rows.length) throw new BadRequestException('Der Berater hat zu dieser Zeit bereits einen Termin.');
      // an earlier open appointment of this lead is replaced
      await client.query(
        `UPDATE hanse_appointments SET status = 'CANCELLED', updated_at = NOW() WHERE lead_id = $1 AND status = 'BOOKED'`,
        [leadId],
      );
      const row = (
        await client.query(
          `INSERT INTO hanse_appointments (tenant_id, lead_id, advisor_id, starts_at, ends_at, note, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [platform, leadId, advisor.id, start.toISOString(), end.toISOString(), note, actor?.id && UUID.test(actor.id) ? actor.id : null],
        )
      ).rows[0];
      await client.query(
        `UPDATE leads
            SET extra_data = jsonb_set(COALESCE(extra_data, '{}'::jsonb), '{hanse}',
                  COALESCE(extra_data->'hanse', '{}'::jsonb) || jsonb_build_object('appointment', $3::jsonb)
                  || CASE WHEN COALESCE(extra_data->'hanse'->>'stage', '') IN ('', 'ANALYSE_VEREINBART')
                          THEN jsonb_build_object('stage', 'ANALYSE_VEREINBART',
                                 'stages', COALESCE(extra_data->'hanse'->'stages', '[]'::jsonb) || jsonb_build_array($4::jsonb))
                          ELSE '{}'::jsonb END),
                updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2`,
        [
          leadId,
          platform,
          JSON.stringify({ id: row.id, startsAt: start.toISOString(), advisor: advisor.name }),
          JSON.stringify({ stage: 'ANALYSE_VEREINBART', at: new Date().toISOString(), by: actor?.email || null }),
        ],
      );
      await client.query(
        `INSERT INTO lead_events (lead_id, tenant_id, event_type, actor_type, payload) VALUES ($1, $2, 'HANSE_APPOINTMENT', 'USER', $3)`,
        [leadId, platform, JSON.stringify({ appointmentId: row.id, startsAt: start.toISOString(), advisor: advisor.name, by: actor?.email || null })],
      );
      return { row, lead, advisor };
    });

    let sms: { status: string; error?: string } = { status: 'NICHT_GESENDET' };
    if (input?.sendSms) {
      const phone = booked.lead.phone_e164 || booked.lead.phone_raw;
      const res = await (this.sms
        ? this.sms.send(phone, this.smsText(start))
        : Promise.resolve({ ok: false, skipped: true, error: 'SMS-Versand ist nicht eingerichtet.' }));
      sms = res.ok ? { status: 'GESENDET' } : { status: res.skipped ? 'NICHT_EINGERICHTET' : 'FEHLER', error: res.error };
      await runAsTenant(platform, () =>
        this.db.query(`UPDATE hanse_appointments SET sms_status = $2, sms_error = $3 WHERE id = $1`, [
          booked.row.id,
          sms.status,
          sms.error || null,
        ]),
      );
    }
    return { ...this.mapAppointment({ ...booked.row, sms_status: input?.sendSms ? sms.status : null }), advisor: booked.advisor.name, sms };
  }

  /** Text of the confirmation SMS (no personal data except the appointment time). */
  smsText(start: Date) {
    const contact = String(process.env.HANSE_SMS_CONTACT || '').trim();
    return (
      `Hanse Wasserfilter: Ihre kostenlose Wasseranalyse ist am ${berlinLabel(start)}.` +
      (contact ? ` Fragen oder Terminänderung: ${contact}` : '')
    ).slice(0, 300);
  }

  /** Result of an appointment. DONE starts the follow-up call for the filter offer. */
  async setStatus(id: string, status: string, opts: { followUpDays?: number; note?: string; actor?: { id?: string; email?: string } } = {}) {
    if (!UUID.test(id || '')) throw new NotFoundException('Termin nicht gefunden.');
    if (!['DONE', 'NO_SHOW', 'CANCELLED'].includes(status)) throw new BadRequestException('Unbekannter Status.');
    const platform = this.platform();
    const appt = (
      await runAsTenant(platform, () => this.db.query(`SELECT * FROM hanse_appointments WHERE id = $1 AND tenant_id = $2`, [id, platform]))
    ).rows[0];
    if (!appt) throw new NotFoundException('Termin nicht gefunden.');
    if (appt.status !== 'BOOKED') throw new BadRequestException('Der Termin ist bereits abgeschlossen.');
    await runAsTenant(platform, () =>
      this.db.query(`UPDATE hanse_appointments SET status = $2, updated_at = NOW() WHERE id = $1`, [id, status]),
    );
    let followUp: any = null;
    if (status === 'DONE') {
      followUp = await this.hanse.platformOutcome(appt.lead_id, 'ANALYSIS_DONE', {
        followUpDays: opts.followUpDays,
        note: opts.note,
        actor: opts.actor,
      });
    } else {
      await runAsTenant(platform, () =>
        this.db
          .query(`INSERT INTO lead_events (lead_id, tenant_id, event_type, actor_type, payload) VALUES ($1, $2, $3, 'USER', $4)`, [
            appt.lead_id,
            platform,
            status === 'NO_SHOW' ? 'HANSE_NO_SHOW' : 'HANSE_APPOINTMENT_CANCELLED',
            JSON.stringify({ appointmentId: id, by: opts.actor?.email || null }),
          ])
          .catch(() => undefined),
      );
    }
    return { id, status, followUpAt: followUp?.followUpAt || null };
  }

  /** Appointments of one lead (for the lead file). */
  async leadAppointments(leadId: string) {
    if (!UUID.test(leadId || '')) return [];
    const r = await runAsTenant(this.platform(), () =>
      this.db.query(
        `SELECT a.*, h.name AS advisor_name FROM hanse_appointments a JOIN hanse_advisors h ON h.id = a.advisor_id
          WHERE a.lead_id = $1 AND a.tenant_id = $2 ORDER BY a.starts_at DESC`,
        [leadId, this.platform()],
      ),
    );
    return r.rows.map((a: any) => ({ ...this.mapAppointment(a), advisor: a.advisor_name }));
  }
}
